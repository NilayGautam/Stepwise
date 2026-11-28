# Postgres connection pooling for the Worker, over TLS.
resource "cloudflare_hyperdrive_config" "main" {
  account_id = var.cloudflare_account_id
  name       = "${var.name}-db"
  origin = {
    scheme   = "postgres"
    host     = azurerm_postgresql_flexible_server.main.fqdn
    port     = 5432
    database = azurerm_postgresql_flexible_server_database.main.name
    user     = azurerm_postgresql_flexible_server.main.administrator_login
    password = random_password.db.result
  }
  # Every query is per-user and must be fresh.
  caching = {
    disabled = true
  }
  # Cloudflare checks the connection when the config is created, so the firewall must already
  # let its addresses in.
  depends_on = [azurerm_postgresql_flexible_server_firewall_rule.cloudflare]
}

resource "cloudflare_turnstile_widget" "main" {
  account_id = var.cloudflare_account_id
  name       = "Stepwise"
  domains    = [var.app_hostname]
  mode       = "managed"
}
