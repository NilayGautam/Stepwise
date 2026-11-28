# ---------------------------------------------------------------------------------------------
# GitHub Actions: the Deploy workflow signs in to Azure with OpenID Connect, so no Azure secret
# is stored in GitHub. It may only roll out new engine images in Stepwise's resource group.
# ---------------------------------------------------------------------------------------------

resource "azuread_application" "deploy" {
  display_name = "${var.name}-github-deploy"
}

resource "azuread_service_principal" "deploy" {
  client_id = azuread_application.deploy.client_id
}

resource "azuread_application_federated_identity_credential" "production" {
  application_id = azuread_application.deploy.id
  display_name   = "github-production"
  description    = "Deploy workflow jobs in the production environment."
  audiences      = ["api://AzureADTokenExchange"]
  issuer         = "https://token.actions.githubusercontent.com"
  subject        = "repo:${var.github_repository}:environment:production"
}

resource "azurerm_role_assignment" "deploy" {
  scope                = azurerm_resource_group.main.id
  role_definition_name = "Contributor"
  principal_id         = azuread_service_principal.deploy.object_id
}
