#!/usr/bin/env bash
# Sets the GitHub "production" environment and the Worker's secrets from Terraform outputs and
# the macOS Keychain. Nothing is printed. Run from the repository root after `terraform apply`:
#   infra/scripts/set-production-secrets.sh
# Keychain entries: cloudflare-api-token, stepwise-engine-shared-secret, resend-api-key.
set -euo pipefail

repo="${GITHUB_REPOSITORY:-NilayGautam/Stepwise}"
root="$(cd "$(dirname "$0")/../.." && pwd)"
# A failed lookup inside "$(...)" doesn't stop the script under set -e, so every value is read
# through need(), which stops on a failure or an empty value before anything is sent.
need() {
  local value
  value="$("$@")" || { echo "Could not read a value ($1 ${2:-})." >&2; exit 1; }
  [ -n "$value" ] || { echo "Empty value ($1 ${2:-})." >&2; exit 1; }
  printf '%s' "$value"
}
tf() { need terraform -chdir="$root/infra/terraform" output -raw "$1"; }
keychain() { need security find-generic-password -s "$1" -w; }
# Never send an empty value, whatever happened upstream.
filled() { [ -n "$2" ] || { echo "Refusing to set $1 to an empty value." >&2; exit 1; }; }

echo "GitHub: production environment"
gh api -X PUT "repos/$repo/environments/production" --silent
var() { filled "$@"; printf '%s' "$2" | gh variable set "$1" --env production -R "$repo" >/dev/null; }
sec() { filled "$@"; printf '%s' "$2" | gh secret set "$1" --env production -R "$repo"; }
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
sec AZURE_SUBSCRIPTION_ID "$(need az account show --query id -o tsv)"
sec CLOUDFLARE_ACCOUNT_ID "$(need sed -n 's/^cloudflare_account_id *= *"\(.*\)"/\1/p' "$root/infra/terraform/terraform.tfvars")"
sec CLOUDFLARE_API_TOKEN "$(keychain cloudflare-api-token)"

echo "Cloudflare: Worker secrets"
# Read everything first, so a failed lookup stops the script before any secret is replaced.
storage_key="$(tf storage_key)"
turnstile_secret="$(tf turnstile_secret_key)"
kek_public="$(tf kek_public_key_pem)"
engine_secret="$(keychain stepwise-engine-shared-secret)"
resend_key="$(keychain resend-api-key)"
# Generated once: changing them signs everyone out (auth) or breaks scheduled jobs (cron).
if ! security find-generic-password -s stepwise-better-auth-secret >/dev/null 2>&1; then
  security add-generic-password -a "$USER" -s stepwise-better-auth-secret -w "$(openssl rand -base64 48)"
fi
if ! security find-generic-password -s stepwise-cron-secret >/dev/null 2>&1; then
  security add-generic-password -a "$USER" -s stepwise-cron-secret -w "$(openssl rand -base64 32)"
fi
auth_secret="$(keychain stepwise-better-auth-secret)"
cron_secret="$(keychain stepwise-cron-secret)"

put() { filled "$@"; printf '%s' "$2" | (cd "$root/apps/web" && pnpm exec wrangler secret put "$1" >/dev/null); }
put AZURE_STORAGE_KEY "$storage_key"
put TURNSTILE_SECRET_KEY "$turnstile_secret"
put KEK_PUBLIC_KEY_PEM "$kek_public"
put ENGINE_SHARED_SECRET "$engine_secret"
put RESEND_API_KEY "$resend_key"
put BETTER_AUTH_SECRET "$auth_secret"
put CRON_SECRET "$cron_secret"
echo "Done."
