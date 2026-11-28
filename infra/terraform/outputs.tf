output "hyperdrive_id" {
  description = "Put in apps/web/wrangler.jsonc (hyperdrive[0].id)."
  value       = cloudflare_hyperdrive_config.main.id
}

output "engine_url" {
  description = "Worker variable ENGINE_URL."
  value       = "https://${azurerm_container_app.engine.ingress[0].fqdn}"
}

output "storage_account" {
  value = azurerm_storage_account.main.name
}

output "storage_key" {
  description = "Worker secret AZURE_STORAGE_KEY."
  value       = azurerm_storage_account.main.primary_access_key
  sensitive   = true
}

output "blob_endpoint" {
  value = azurerm_storage_account.main.primary_blob_endpoint
}

output "queue_endpoint" {
  value = azurerm_storage_account.main.primary_queue_endpoint
}

output "kek_id" {
  value = local.kek_id
}

output "kek_public_key_pem" {
  description = "Worker variable KEK_PUBLIC_KEY_PEM (public, not secret)."
  value       = azurerm_key_vault_key.kek.public_key_pem
}

output "turnstile_site_key" {
  value = cloudflare_turnstile_widget.main.sitekey
}

output "turnstile_secret_key" {
  value     = cloudflare_turnstile_widget.main.secret
  sensitive = true
}

output "database_url" {
  description = "For running migrations from CI."
  value       = "postgres://${azurerm_postgresql_flexible_server.main.administrator_login}:${random_password.db.result}@${azurerm_postgresql_flexible_server.main.fqdn}:5432/${azurerm_postgresql_flexible_server_database.main.name}?sslmode=require"
  sensitive   = true
}

output "github_deploy_client_id" {
  value       = azurerm_user_assigned_identity.deploy.client_id
  description = "AZURE_CLIENT_ID for the GitHub production environment."
}

output "azure_tenant_id" {
  value = data.azurerm_client_config.current.tenant_id
}
