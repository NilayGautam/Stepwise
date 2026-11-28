#!/usr/bin/env bash
# Sets the GitHub "production" environment and the Worker's secrets from Terraform outputs and
# the macOS Keychain. Nothing is printed. Run from the repository root after `terraform apply`:
#   infra/scripts/set-production-secrets.sh
# Keychain entries: cloudflare-api-token, stepwise-engine-shared-secret, resend-api-key.
set -euo pipefail

repo="${GITHUB_REPOSITORY:-NilayGautam/Stepwise}"
tf() { terraform -chdir=infra/terraform output -raw "$1"; }
keychain() { security find-generic-password -s "$1" -w; }

echo "GitHub: production environment"
gh api -X PUT "repos/$repo/environments/production" --silent
var() { printf '%s' "$2" | gh variable set "$1" --env production -R "$repo" >/dev/null; }
sec() { printf '%s' "$2" | gh secret set "$1" --env production -R "$repo"; }
var ENGINE_URL "$(tf engine_url)"
var AZURE_STORAGE_ACCOUNT "$(tf storage_account)"
var AZURE_BLOB_ENDPOINT "$(tf blob_endpoint)"
var AZURE_QUEUE_ENDPOINT "$(tf queue_endpoint)"
var KEK_ID "$(tf kek_id)"
var TURNSTILE_SITE_KEY "$(tf turnstile_site_key)"
var EMAIL_FROM "Stepwise <noreply@stepwise.nilaygautam.com>"
sec DATABASE_URL "$(tf database_url)"
sec AZURE_CLIENT_ID "$(tf github_deploy_client_id)"
sec AZURE_TENANT_ID "$(tf azure_tenant_id)"
sec AZURE_SUBSCRIPTION_ID "$(az account show --query id -o tsv)"
sec CLOUDFLARE_ACCOUNT_ID "$(sed -n 's/^cloudflare_account_id *= *"\(.*\)"/\1/p' infra/terraform/terraform.tfvars)"
sec CLOUDFLARE_API_TOKEN "$(keychain cloudflare-api-token)"

echo "Cloudflare: Worker secrets"
cd apps/web
put() { printf '%s' "$2" | pnpm exec wrangler secret put "$1" >/dev/null; }
put AZURE_STORAGE_KEY "$(tf storage_key)"
put TURNSTILE_SECRET_KEY "$(tf turnstile_secret_key)"
put KEK_PUBLIC_KEY_PEM "$(tf kek_public_key_pem)"
put ENGINE_SHARED_SECRET "$(keychain stepwise-engine-shared-secret)"
put RESEND_API_KEY "$(keychain resend-api-key)"
# Generated once: changing them signs everyone out (auth) or breaks scheduled jobs (cron).
if ! security find-generic-password -s stepwise-better-auth-secret >/dev/null 2>&1; then
  security add-generic-password -a "$USER" -s stepwise-better-auth-secret -w "$(openssl rand -base64 48)"
fi
if ! security find-generic-password -s stepwise-cron-secret >/dev/null 2>&1; then
  security add-generic-password -a "$USER" -s stepwise-cron-secret -w "$(openssl rand -base64 32)"
fi
put BETTER_AUTH_SECRET "$(keychain stepwise-better-auth-secret)"
put CRON_SECRET "$(keychain stepwise-cron-secret)"
echo "Done."
