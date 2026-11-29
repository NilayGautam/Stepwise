# Infrastructure

Cloudflare runs the edge and the web app; Azure runs data and document processing (spec/Tech.md, Architecture).
Everything is created by Terraform in `terraform/`, except the Worker itself, which `wrangler` deploys.

## One-time setup

1. **Terraform state.** Create a storage account and container for state by hand (an Azure for Students subscription may only use swedencentral, denmarkeast, francecentral, belgiumcentral, and norwayeast; Stepwise uses francecentral), then:

   ```sh
   cd infra/terraform
   terraform init \
     -backend-config="resource_group_name=<state rg>" \
     -backend-config="storage_account_name=<state account>" \
     -backend-config="container_name=tfstate" \
     -backend-config="key=stepwise.tfstate"
   ```

2. **Variables.** Create `terraform.tfvars` (never committed):

   ```hcl
   azure_subscription_id = "..."
   cloudflare_api_token  = "..."   # Workers, Hyperdrive, Turnstile, DNS edit on nilaygautam.com
   cloudflare_account_id = "..."
   cloudflare_zone_id    = "..."   # nilaygautam.com
   engine_image          = "ghcr.io/<owner>/<repo>/stepwise-engine:<sha>"
   anthropic_api_key     = "..."   # Stepwise's own key for the free allowance
   engine_shared_secret  = "..."   # openssl rand -base64 48
   ```

3. **Apply.** `terraform apply`.
   The first apply needs an engine image to exist; build and push one by running the Deploy workflow's engine job, or `docker build services/engine` and push it to GHCR.

4. **Wire the outputs into the Worker.**
   - Put `terraform output -raw hyperdrive_id` into `apps/web/wrangler.jsonc` (`hyperdrive[0].id`) and commit it (it is not a secret).
   - Set Worker secrets once:

     ```sh
     cd apps/web
     terraform -chdir=../../infra/terraform output -raw storage_key | wrangler secret put AZURE_STORAGE_KEY
     terraform -chdir=../../infra/terraform output -raw turnstile_secret_key | wrangler secret put TURNSTILE_SECRET_KEY
     terraform -chdir=../../infra/terraform output -raw kek_public_key_pem | wrangler secret put KEK_PUBLIC_KEY_PEM
     echo "<engine_shared_secret>" | wrangler secret put ENGINE_SHARED_SECRET
     openssl rand -base64 48 | wrangler secret put BETTER_AUTH_SECRET
     openssl rand -base64 32 | wrangler secret put CRON_SECRET
     echo "<resend api key>" | wrangler secret put RESEND_API_KEY
     # Optional Google sign-in:
     echo "..." | wrangler secret put GOOGLE_CLIENT_ID
     echo "..." | wrangler secret put GOOGLE_CLIENT_SECRET
     ```

   - In the GitHub repository, set the `production` environment's variables (`ENGINE_URL`, `AZURE_STORAGE_ACCOUNT`, `AZURE_BLOB_ENDPOINT`, `AZURE_QUEUE_ENDPOINT`, `KEK_ID`, `TURNSTILE_SITE_KEY`) from `terraform output`, and secrets (`DATABASE_URL`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, and for the OIDC login `AZURE_CLIENT_ID` from `terraform output -raw github_deploy_client_id`, `AZURE_TENANT_ID` from `terraform output -raw azure_tenant_id`, and `AZURE_SUBSCRIPTION_ID`).
     Terraform creates the deploy identity (`github.tf`): a managed identity with a federated credential that trusts only this repository's `production` environment, Contributor on the Stepwise resource group alone. (A managed identity, not an app registration, because a university-managed directory may not allow app registrations.)

   - Or run `infra/scripts/set-production-secrets.sh`, which does all of this from the Terraform outputs and the macOS Keychain without printing anything.

5. **Email.** Verify a sending domain in Resend (for example `mail.nilaygautam.com`) and set the Worker variable `EMAIL_FROM`.

## Deploying

Run the **Deploy** workflow. It builds and pushes the engine image, rolls it out to the Container App and the Container Apps Job, migrates the database, then builds and deploys the Worker to `stepwise.nilaygautam.com`.

## Changing the hosted Anthropic key

Run `infra/scripts/set-hosted-key.sh` in your own terminal and paste the key at the hidden prompt (or copy it first and pass `--clipboard`).
It checks the key with Anthropic, stores it in Key Vault, restarts the engine, and refreshes the worker job, so the next lab uses it.
A rejected key changes nothing.
Terraform only sets the first key and ignores the value after that, so a later `terraform apply` never puts an old key back.

## Costs

See spec/Tech.md, Cost estimate. The hosted-AI kill switch is `HOSTED_MONTHLY_BUDGET_USD` (Worker variable).
