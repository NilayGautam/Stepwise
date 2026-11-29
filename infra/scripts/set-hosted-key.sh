#!/usr/bin/env bash
# Replaces the hosted Anthropic API key that the production engine runs on, then restarts the
# engine and refreshes the worker job so it takes effect right away. The key is
# checked with Anthropic first, so a wrong paste changes nothing. Nothing is printed.
#
#   infra/scripts/set-hosted-key.sh              # paste the key at a hidden prompt
#   infra/scripts/set-hosted-key.sh --clipboard  # take the key from the clipboard
#
# Needs `az login` on the subscription. Also saves the key in the Keychain as
# stepwise-anthropic-api-key, for the next `terraform apply`.
set -euo pipefail

vault="${STEPWISE_KEY_VAULT:-}"
group="rg-stepwise"
app="ca-stepwise-engine"
job="caj-stepwise-worker"

if [ "${1:-}" = "--clipboard" ]; then
  key="$(pbpaste | tr -d '[:space:]')"
else
  printf 'New Anthropic API key (hidden): ' >&2
  read -rs key
  printf '\n' >&2
  key="$(printf '%s' "$key" | tr -d '[:space:]')"
fi
case "$key" in
  sk-ant-*) ;;
  *) echo "That doesn't look like an Anthropic API key (sk-ant-...). Nothing changed." >&2; exit 1 ;;
esac

# The key goes to curl on stdin, so it never shows up in the process list.
status="$(printf 'x-api-key: %s\n' "$key" | curl -s -o /dev/null -w '%{http_code}' \
  -H @- -H 'anthropic-version: 2023-06-01' https://api.anthropic.com/v1/models)"
if [ "$status" != "200" ]; then
  echo "Anthropic rejected the key (HTTP $status). Nothing changed." >&2
  exit 1
fi

if [ -z "$vault" ]; then
  vault="$(az keyvault list -g "$group" --query '[0].name' -o tsv)"
fi
# --file keeps the key off the command line.
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
printf '%s' "$key" > "$tmp"
az keyvault secret set --vault-name "$vault" -n anthropic-api-key --file "$tmp" --encoding utf-8 -o none
security add-generic-password -U -a "$USER" -s stepwise-anthropic-api-key -w "$key"

revision="$(az containerapp revision list -g "$group" -n "$app" --query '[?properties.active].name | [0]' -o tsv)"
az containerapp revision restart -g "$group" -n "$app" --revision "$revision" -o none
# The worker job caches Key Vault secrets for up to 30 minutes; setting the same reference
# again makes its next run read the new key.
secret="properties.configuration.secrets[?name=='anthropic-api-key'] | [0]"
url="$(az containerapp job show -g "$group" -n "$job" --query "$secret.keyVaultUrl" -o tsv)"
identity="$(az containerapp job show -g "$group" -n "$job" --query "$secret.identity" -o tsv)"
az containerapp job secret set -g "$group" -n "$job" \
  --secrets "anthropic-api-key=keyvaultref:$url,identityref:$identity" -o none
echo "Hosted key replaced and the engine restarted."
