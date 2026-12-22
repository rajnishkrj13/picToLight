# Run and administer Smart Warehouse OS

## Local Windows setup

Use Node.js 22 or later and PostgreSQL 16. Run `npm ci`, `npm run setup`, `npm run build` and `npm start`. The setup creates a separate development PostgreSQL cluster on loopback port 55641 using binaries under the standard Windows installation path. Set `PG_BIN` if those binaries are elsewhere. If using a separately managed database, copy the environment template, set `DATABASE_URL`, then run `npm run migrate`. Demo data is optional. Set `DEMO_PASSWORD` and run `npm run seed` in development. The UI uses port 4170 and the API reference is at `/docs-json`. Run `npm run dev` for local development.

## Local operational workspace

The operational workspace uses the `swos_operations` database and HTTP port 4178. The database is separate from the training workspace. It starts with a company and an administrator account. No training transactions or credentials are copied.

With the local PostgreSQL cluster running, use `node scripts/create-operations.cjs WAREHOUSE "Warehouse Operations"` to provision this workspace once. If the cluster listens on an alternate port, set `DATABASE_URL` to its current local connection before running the provisioning command. Use `npm run start:operations` to restart the application with `.local/operations.env`. Protect the initial administrator credentials in `.local/operations-access.txt`.

Set up branches, warehouses, bins, products and opening balances using actual warehouse data. Include `swos_operations` in the backup schedule. For network or internet access use the HTTPS deployment below.

## Platform administration

Use `/platform` to sign in as a Super Admin. Run `node --env-file=.local/operations.env scripts/provision-platform.cjs superadmin` once on a new local operational database after applying migrations. The script creates dedicated credentials in `.local/platform-access.txt`. On a hosted instance supply `PLATFORM_INITIAL_PASSWORD` through the secret store. Use `PLATFORM/login` as the authenticator enrollment key in `MFA_SECRETS`, with the operator's login replacing `login`.

Each new company workspace has its own code, administrator login, company record, and feature policy. The console displays workspace status, company and warehouse counts, user limits, and the audit trail of operator changes. It does not expose individual warehouse records. Workspace administrators continue to sign in at the main application URL with their workspace code.

Use Feature controls to enable modules and set the user, branch and warehouse limits. Blank limits are unlimited. Limits apply to new records. Set an expiry date or suspend a workspace to stop access without deleting its records. Confirm that active work is safely stopped before disabling a workflow. Unsent ERP jobs remain queued while ERP access is disabled. The editable database policy takes precedence over the environment's default workspace policy.

### Subscription plans

Open **Subscription plans** in the Super Admin console to edit Starter, Professional and Enterprise or create a plan. You can set included features, user and site limits, term length, trial duration, availability and an optional reference price in the currency's smallest unit. The console records prices for reference and has no payment processing or automatic charging.

Open **Subscription** beside a company workspace to assign a plan or start its trial. Assignment copies the selected features and limits to the workspace and starts a new term. Existing workspaces remain on their current settings until a plan is assigned. Subsequent template edits leave those features and limits in place. **Renew current plan** extends the subscription using the plan's current term from its active expiry date, or starts a new term if it has expired. Renewal preserves the workspace's feature settings and suspension status. Assignments and renewals appear in Platform activity.

## Compose deployment

Provision a TLS certificate and key at `deploy/secrets/tls/fullchain.pem` and `privkey.pem`. Create `deploy/secrets/backups` on durable protected storage. In a separate environment file, set strong URL-safe `POSTGRES_PASSWORD` and `REDIS_PASSWORD`, and set `PUBLIC_PORT` if needed. Run `docker compose --env-file .env.deploy up --build -d`. The migration container must succeed before the application starts. The application container uses secure cookies and is reached through Nginx TLS.

Create the first tenant by running `node scripts/provision.cjs CODE "Company name" login` inside the app container with `INITIAL_PASSWORD` injected from your secret store. Use a dedicated generated initial password. Add companies, branches, warehouses, bins, staff and grants from Organization and Users & access. A warehouse grant is required for non-admin users. Administrators have tenant-wide access.

|Setting|Use|
|---|---|
|DATABASE_URL|PostgreSQL connection string with database and schema|
|HOST, PORT, NODE_ENV|Listener, port and production cookie mode|
|PG_BIN, DEMO_PASSWORD|Local PostgreSQL binary directory and training password|
|POSTGRES_PASSWORD, REDIS_PASSWORD, PUBLIC_PORT, SWOS_VERSION|Compose credentials, TLS port and image tag|
|REDIS_URL|Optional Redis connection for BullMQ. The database outbox remains durable.|
|MQTT_URL, MQTT_USER, MQTT_PASSWORD|Broker transport and application credentials. Use MQTT over TLS.|
|ERP_PROFILES|Operator-defined JSON mapping profile names to tenant, driver, URL and bearer token|
|MFA_SECRETS|JSON mapping `TENANT/login` to pre-enrolled authenticator secrets|
|WORKSPACE_PLANS|JSON mapping workspace code to user, branch and warehouse limits, modules, status and expiry date|
|INITIAL_PASSWORD|One-time input to tenant provisioning|
|CHROME_CHANNEL, SWOS_TEST_URL|Installed browser channel and optional URL for the browser tests|

## Backup and recovery

The Compose backup job creates a custom-format dump daily. Copy verified dumps to encrypted off-site storage according to site retention policy. Monitor disk use and backup age. Protect the deployment configuration and secret-store recovery materials separately.

Restore into an empty isolated database using `pg_restore --exit-on-error --no-owner --dbname=<recovery-db> <dump>`. Use protected credential injection. Keep the connector and MQTT settings empty. Check the migration table and ledger reconciliation before cutting over. Verify outstanding reservations and reconcile external references before turning delivery back on. Restore the Redis queue only if needed. The persisted outbox can repopulate it.

Versioned migrations are forward-only. Build and test against a recent restored copy before an upgrade. Take a protected dump before deployment. For rollback after an incompatible schema change, restore the pre-upgrade database to a separate instance, verify consistency and route traffic back to the compatible application version. Reconcile transactions confirmed after the backup before resuming warehouse activity.

## Release checks

- Test tenant and warehouse isolation with site-specific roles.
- Test the opening stock, receipt, transfer, dispatch and material issue flows with real labels and devices.
- Check TLS, proxy behavior, session expiry, monitoring and retention.
- Test a full backup restore and check the ledger and open work.
- Validate installed SAP and Tally mappings with authorized sandbox records, including simulated and ambiguous failures.
- Bench-test the intended controller and run load tests against representative catalog sizes and traffic.
