data "azurerm_client_config" "current" {}

resource "azurerm_resource_group" "main" {
  name     = "rg-${var.name}"
  location = var.location
}

resource "random_string" "suffix" {
  length  = 6
  upper   = false
  special = false
}

locals {
  app_url = "https://${var.app_hostname}"
  suffix  = random_string.suffix.result
  kek_id  = "kv-1"
}

# ---------------------------------------------------------------------------------------------
# Storage: manuals, images, renders (Blob) and ingest jobs (Queue)
# ---------------------------------------------------------------------------------------------

resource "azurerm_storage_account" "main" {
  name                            = "st${var.name}${local.suffix}"
  resource_group_name             = azurerm_resource_group.main.name
  location                        = azurerm_resource_group.main.location
  account_tier                    = "Standard"
  account_replication_type        = "LRS"
  account_kind                    = "StorageV2"
  min_tls_version                 = "TLS1_2"
  https_traffic_only_enabled      = true
  allow_nested_items_to_be_public = false
  # The web app on Cloudflare Workers signs short-lived SAS URLs with the account key.
  shared_access_key_enabled = true

  blob_properties {
    # Browsers upload manuals and images straight to Blob Storage with SAS URLs.
    cors_rule {
      allowed_origins    = [local.app_url]
      allowed_methods    = ["GET", "PUT", "HEAD", "OPTIONS"]
      allowed_headers    = ["*"]
      exposed_headers    = ["*"]
      max_age_in_seconds = 3600
    }
    delete_retention_policy {
      days = 7
    }
  }
}

resource "azurerm_storage_container" "main" {
  name                  = "stepwise"
  storage_account_id    = azurerm_storage_account.main.id
  container_access_type = "private"
}

resource "azurerm_storage_queue" "ingest" {
  name                 = "ingest-jobs"
  storage_account_name = azurerm_storage_account.main.name
}

# ---------------------------------------------------------------------------------------------
# Postgres, reached from Cloudflare Workers through Hyperdrive
# ---------------------------------------------------------------------------------------------

resource "random_password" "db" {
  length  = 40
  special = false
}

resource "azurerm_postgresql_flexible_server" "main" {
  name                          = "psql-${var.name}-${local.suffix}"
  resource_group_name           = azurerm_resource_group.main.name
  location                      = var.db_location
  version                       = "17"
  sku_name                      = "B_Standard_B1ms"
  storage_mb                    = 32768
  backup_retention_days         = 7
  administrator_login           = "stepwise"
  administrator_password        = random_password.db.result
  public_network_access_enabled = true
  # No zone: Azure picks one where the burstable size has capacity (zone 1 had none).
  lifecycle {
    ignore_changes = [zone]
  }
}

resource "azurerm_postgresql_flexible_server_database" "main" {
  name      = "stepwise"
  server_id = azurerm_postgresql_flexible_server.main.id
  charset   = "UTF8"
  collation = "en_US.utf8"
}

resource "azurerm_postgresql_flexible_server_configuration" "require_tls" {
  name      = "require_secure_transport"
  server_id = azurerm_postgresql_flexible_server.main.id
  value     = "on"
}

resource "azurerm_postgresql_flexible_server_firewall_rule" "cloudflare" {
  for_each         = toset(var.db_allowed_ipv4_ranges)
  name             = "cloudflare-${replace(replace(each.value, ".", "-"), "/", "_")}"
  server_id        = azurerm_postgresql_flexible_server.main.id
  start_ip_address = cidrhost(each.value, 0)
  end_ip_address   = cidrhost(each.value, -1)
}

# ---------------------------------------------------------------------------------------------
# Key Vault: the key-encryption key for student API keys, and engine secrets
# ---------------------------------------------------------------------------------------------

resource "azurerm_key_vault" "main" {
  name                       = "kv-${var.name}-${local.suffix}"
  resource_group_name        = azurerm_resource_group.main.name
  location                   = azurerm_resource_group.main.location
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  rbac_authorization_enabled = true
  purge_protection_enabled   = true
  soft_delete_retention_days = 30
}

resource "azurerm_role_assignment" "deployer_kv_admin" {
  scope                = azurerm_key_vault.main.id
  role_definition_name = "Key Vault Administrator"
  principal_id         = data.azurerm_client_config.current.object_id
}

# The private half never leaves Key Vault: the engine asks Key Vault to unwrap data keys.
resource "azurerm_key_vault_key" "kek" {
  name         = "student-api-keys"
  key_vault_id = azurerm_key_vault.main.id
  key_type     = "RSA"
  key_size     = 3072
  key_opts     = ["wrapKey", "unwrapKey"]
  depends_on   = [azurerm_role_assignment.deployer_kv_admin]
}

resource "azurerm_key_vault_secret" "anthropic" {
  name         = "anthropic-api-key"
  value        = var.anthropic_api_key
  key_vault_id = azurerm_key_vault.main.id
  depends_on   = [azurerm_role_assignment.deployer_kv_admin]
  # Terraform sets the first key; after that infra/scripts/set-hosted-key.sh rotates it.
  lifecycle {
    ignore_changes = [value]
  }
}

resource "azurerm_key_vault_secret" "shared" {
  name         = "engine-shared-secret"
  value        = var.engine_shared_secret
  key_vault_id = azurerm_key_vault.main.id
  depends_on   = [azurerm_role_assignment.deployer_kv_admin]
}

# ---------------------------------------------------------------------------------------------
# Engine identity: least privilege on storage and Key Vault
# ---------------------------------------------------------------------------------------------

resource "azurerm_user_assigned_identity" "engine" {
  name                = "id-${var.name}-engine"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
}

resource "azurerm_role_assignment" "engine" {
  for_each = {
    blob    = { scope = azurerm_storage_account.main.id, role = "Storage Blob Data Contributor" }
    queue   = { scope = azurerm_storage_account.main.id, role = "Storage Queue Data Contributor" }
    crypto  = { scope = azurerm_key_vault.main.id, role = "Key Vault Crypto User" }
    secrets = { scope = azurerm_key_vault.main.id, role = "Key Vault Secrets User" }
  }
  scope                = each.value.scope
  role_definition_name = each.value.role
  principal_id         = azurerm_user_assigned_identity.engine.principal_id
}

# ---------------------------------------------------------------------------------------------
# Container Apps: the engine API (render, key checks, estimates) and the ingest worker job
# ---------------------------------------------------------------------------------------------

resource "azurerm_log_analytics_workspace" "main" {
  name                = "log-${var.name}"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
  sku                 = "PerGB2018"
  retention_in_days   = 30
}

# Created through azapi to set the environment mode: without it, new environments are
# "Express", which supports neither jobs nor Key Vault secret references.
resource "azapi_resource" "environment" {
  type      = "Microsoft.App/managedEnvironments@2026-07-01"
  name      = "cae-${var.name}"
  parent_id = azurerm_resource_group.main.id
  location  = azurerm_resource_group.main.location
  body = {
    properties = {
      environmentMode  = "WorkloadProfiles"
      workloadProfiles = [{ name = "Consumption", workloadProfileType = "Consumption" }]
      appLogsConfiguration = {
        destination = "log-analytics"
        logAnalyticsConfiguration = {
          customerId = azurerm_log_analytics_workspace.main.workspace_id
          sharedKey  = azurerm_log_analytics_workspace.main.primary_shared_key
        }
      }
    }
  }
  response_export_values = ["properties.defaultDomain"]
}

locals {
  engine_env = {
    STEPWISE_BLOB_ACCOUNT_URL  = azurerm_storage_account.main.primary_blob_endpoint
    STEPWISE_QUEUE_ACCOUNT_URL = azurerm_storage_account.main.primary_queue_endpoint
    STEPWISE_WEBHOOK_URL       = "${local.app_url}/api/engine/events"
    STEPWISE_KEY_VAULT_KEY_ID  = azurerm_key_vault_key.kek.versionless_id
    STEPWISE_KEK_ID            = local.kek_id
    AZURE_CLIENT_ID            = azurerm_user_assigned_identity.engine.client_id
  }
  engine_secrets = {
    "anthropic-api-key"    = azurerm_key_vault_secret.anthropic.versionless_id
    "engine-shared-secret" = azurerm_key_vault_secret.shared.versionless_id
  }
  engine_secret_env = {
    ANTHROPIC_API_KEY      = "anthropic-api-key"
    STEPWISE_SHARED_SECRET = "engine-shared-secret"
  }
}

resource "azurerm_container_app" "engine" {
  name                         = "ca-${var.name}-engine"
  resource_group_name          = azurerm_resource_group.main.name
  container_app_environment_id = azapi_resource.environment.id
  workload_profile_name        = "Consumption"
  revision_mode                = "Single"
  depends_on                   = [azurerm_role_assignment.engine]

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.engine.id]
  }

  dynamic "secret" {
    for_each = local.engine_secrets
    content {
      name                = secret.key
      key_vault_secret_id = secret.value
      identity            = azurerm_user_assigned_identity.engine.id
    }
  }

  ingress {
    external_enabled = true
    target_port      = 8080
    transport        = "auto"
    traffic_weight {
      latest_revision = true
      percentage      = 100
    }
  }

  template {
    min_replicas = 0
    max_replicas = 3

    container {
      name    = "engine"
      image   = var.engine_image
      cpu     = 1
      memory  = "2Gi"
      command = ["stepwise-engine", "serve", "--host", "0.0.0.0", "--port", "8080"]

      dynamic "env" {
        for_each = local.engine_env
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = local.engine_secret_env
        content {
          name        = env.key
          secret_name = env.value
        }
      }

      liveness_probe {
        transport = "HTTP"
        port      = 8080
        path      = "/healthz"
      }
    }
  }
}

resource "azurerm_container_app_job" "worker" {
  name                         = "caj-${var.name}-worker"
  resource_group_name          = azurerm_resource_group.main.name
  location                     = azurerm_resource_group.main.location
  container_app_environment_id = azapi_resource.environment.id
  workload_profile_name        = "Consumption"
  replica_timeout_in_seconds   = 1800
  replica_retry_limit          = 1
  depends_on                   = [azurerm_role_assignment.engine]

  identity {
    type         = "UserAssigned"
    identity_ids = [azurerm_user_assigned_identity.engine.id]
  }

  dynamic "secret" {
    for_each = local.engine_secrets
    content {
      name                = secret.key
      key_vault_secret_id = secret.value
      identity            = azurerm_user_assigned_identity.engine.id
    }
  }

  secret {
    name  = "queue-scaler-connection"
    value = azurerm_storage_account.main.primary_connection_string
  }

  # One job execution per queued manual; scales to zero when the queue is empty.
  event_trigger_config {
    parallelism              = 1
    replica_completion_count = 1
    scale {
      min_executions              = 0
      max_executions              = 10
      polling_interval_in_seconds = 10
      rules {
        name             = "ingest-queue"
        custom_rule_type = "azure-queue"
        metadata = {
          accountName = azurerm_storage_account.main.name
          queueName   = azurerm_storage_queue.ingest.name
          queueLength = "1"
        }
        # The scaler only reads queue length. This provider version can't use the managed
        # identity for scale rules, so it reads a secret connection string; the engine itself
        # uses the managed identity.
        authentication {
          secret_name       = "queue-scaler-connection"
          trigger_parameter = "connection"
        }
      }
    }
  }

  template {
    container {
      name    = "worker"
      image   = var.engine_image
      cpu     = 1
      memory  = "2Gi"
      command = ["stepwise-engine", "worker", "--once"]

      dynamic "env" {
        for_each = local.engine_env
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = local.engine_secret_env
        content {
          name        = env.key
          secret_name = env.value
        }
      }
    }
  }
}
