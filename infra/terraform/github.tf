# ---------------------------------------------------------------------------------------------
# GitHub Actions: the Deploy workflow signs in to Azure with OpenID Connect, so no Azure secret
# is stored in GitHub. It signs in as a managed identity (a university-managed Entra ID
# directory may not allow app registrations), trusted only for this repository's production
# environment, and may only change Stepwise's resource group.
# ---------------------------------------------------------------------------------------------

resource "azurerm_user_assigned_identity" "deploy" {
  name                = "id-${var.name}-github-deploy"
  resource_group_name = azurerm_resource_group.main.name
  location            = azurerm_resource_group.main.location
}

resource "azurerm_federated_identity_credential" "production" {
  name                = "github-production"
  resource_group_name = azurerm_resource_group.main.name
  parent_id           = azurerm_user_assigned_identity.deploy.id
  audience            = ["api://AzureADTokenExchange"]
  issuer              = "https://token.actions.githubusercontent.com"
  subject             = "repo:${var.github_repository}:environment:production"
}

resource "azurerm_role_assignment" "deploy" {
  scope                = azurerm_resource_group.main.id
  role_definition_name = "Contributor"
  principal_id         = azurerm_user_assigned_identity.deploy.principal_id
}
