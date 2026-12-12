# Azure infrastructure

This Terraform root defines Sluice's Azure foundation and optional hosted provider resources. It is safe to validate without an Azure account and staged for a real deployment. Follow [DEPLOYMENT.md](DEPLOYMENT.md) for the account, cost, remote-state, OIDC delivery, hosted acceptance, rollback, and teardown gates.

## What it creates

- One resource group and monthly cost budget with 50%, forecasted 80%, and actual 100% notifications.
- Basic Azure Container Registry with the administrator account disabled.
- A workload-profiles Azure Container Apps environment connected to Log Analytics.
- Separate API, worker, and dashboard Container Apps and user-assigned managed identities.
- Private-networked PostgreSQL Flexible Server and the `sluice` database.
- Standard locally redundant Blob Storage with a private `assets` container.
- Standard Service Bus with a `media-runs` queue, duplicate detection, bounded delivery attempts, dead-lettering, and an operator email alert when the dead-letter count rises above zero.
- RBAC-enabled Key Vault with a versioned RSA wrapping key, Log Analytics, and workspace-based Application Insights.
- Least-privilege ACR, Blob, Service Bus, Key Vault secret, and API-only Key Vault cryptography role assignments.
- Optional real Content Safety with a subnet-only network rule, ACS Email with an Azure-managed sender domain, provider diagnostics, and moderation/email failure alerts.

The Container App definitions are present for plan-time review and include the L-08G application configuration and Managed Identity KEDA rule. When enabled, the API has a fixed minimum of one replica because it owns outbox, webhook, and durable recovery timers; the dashboard can scale to zero; and the private worker wakes when the Service Bus run queue contains work.

## What it does not complete

No resource, live provider call, sender delivery, or hosted golden path has been verified in an Azure subscription. Hosted providers are disabled by default; enabling application revisions requires real providers and a configured sender. The configuration never selects simulated email or governance for hosted applications. Provider keys are populated in Key Vault out of band and exposed only to the corresponding API or worker identity through secret references. Manual GitHub workflows prepare immutable release images and a protected saved-plan apply, but their first hosted execution remains pending.

This configuration is not permanently free. PostgreSQL Flexible Server, Standard Service Bus, the always-on API replica, registry storage, telemetry ingestion, and network traffic can consume Azure credit. Budget notifications report spend but do not stop resources automatically.

## Local validation

Terraform 1.16.2 and AzureRM 5.4.0 are pinned. Validation and mock plans require no Azure credentials:

```powershell
terraform -chdir=infra/terraform init -backend=false
terraform -chdir=infra/terraform fmt -check -recursive
terraform -chdir=infra/terraform validate
terraform -chdir=infra/terraform test
```

The mock tests prove the important plan invariants without creating cloud resources or spending money.

## Real deployment sequence

Do not run `terraform apply` until an Azure subscription, supported region, quotas, prices, and the remote state backend have been reviewed.

1. Create a dedicated Azure Storage container for remote Terraform state and copy `backend.hcl.example` to an ignored `backend.hcl`.
2. Copy `terraform.tfvars.example` to the ignored `terraform.tfvars` and replace non-sensitive identifiers, dates, contact addresses, and names.
3. Set the PostgreSQL password only in the process environment:

   ```powershell
   $env:TF_VAR_postgres_administrator_password = '<generate-a-long-random-password>'
   ```

4. Authenticate with Azure CLI and initialize the remote backend:

   ```powershell
   az login
   az account set --subscription '<subscription-id>'
   terraform -chdir=infra/terraform init -backend-config=backend.hcl
   terraform -chdir=infra/terraform plan -out=foundation.tfplan
   ```

5. Review and apply the first plan with `deploy_container_apps = false` and `enable_hosted_providers = false`. This creates the platform foundation but no application revisions. The protected OIDC workflow in [DEPLOYMENT.md](DEPLOYMENT.md) is the delivery path; the commands here explain local operator inspection.
6. Publish the API, worker, and dashboard images to the created ACR. Resolve each image digest and replace the example image references with `registry/repository@sha256:digest` values.
7. Populate these Key Vault secrets out of band so their plaintext does not enter source control or Terraform configuration:

   - `postgres-admin-password`
   - `storage-connection-string`
   - `jwt-signing-secret`
   - `auth-audit-pepper`
   - `proxy-token` (random, shared by the API and dashboard; the dashboard identity may read only this secret)
   - `communication-email-access-key` (after provisioning ACS Email)
   - `content-safety-api-key` (after provisioning Content Safety)

8. Confirm the saved plan contains the Service Bus environment contract, sender/receiver role assignments, dead-letter alert, Managed Identity worker scale rule, webhook wrapping key, and API-only `Key Vault Crypto User` assignment.
9. Provision hosted providers with `enable_hosted_providers = true` and apps still disabled. Populate their Key Vault keys, set the verified `email_sender_address`, and configure invited registration addresses. Set `deploy_container_apps = true`, create a new saved plan, review it, and apply it. Never apply an old plan after changing images or secrets.

For a database that has served an older Sluice revision, first deploy the compatibility revision with `SLUICE_WEBHOOK_ENCRYPTION_MIGRATION_MODE=dual-write`. It encrypts existing and new webhook secrets while retaining the old column so an old API revision can drain safely. After every API instance runs the compatible code and the backfill is verified, deploy a reviewed revision with `protected`; startup decrypts and compares each migrated envelope before removing its compatibility plaintext, and refuses traffic if verification fails or any unencrypted row remains. After that cutover, rollback must use a revision that understands encrypted secrets; the older plaintext-only revision is no longer compatible. A new controlled-demo database starts directly in `protected` mode, which is what this Terraform root configures.

The PostgreSQL password and provider-computed service keys are retained in Terraform state. Use the encrypted remote backend, restrict access to it, and never apply this root with local state. Binary plans and full JSON plans are also sensitive; the delivery workflow stores them only in a private Azure container rather than GitHub artifacts.

## State and secret safety

- `terraform.tfvars`, backend configuration, state, plan files, and `.terraform` directories are ignored.
- Checked-in examples contain no usable credential.
- Container Apps reference Key Vault secret URLs through managed identities; Terraform does not read the secret values.
- Terraform creates only the non-exportable webhook wrapping key and its RBAC policy. In protected mode, per-endpoint data keys and signing secrets exist only as authenticated ciphertext in PostgreSQL. The explicitly temporary dual-write rollout mode retains compatibility plaintext until the protected cutover.
- Outputs contain identifiers and endpoints only. The Application Insights connection string is marked sensitive.
- Image variables require digest references and the app resources require the registry created by this root.
- Blob and Key Vault endpoints remain public for the controlled demo, but the Blob container is private, Key Vault requires RBAC, ACR administration is disabled, and Service Bus shared-key authentication is disabled. The application still uses a Key Vault-backed Storage connection string until token-based Blob access is implemented.
