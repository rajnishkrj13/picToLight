# Acceptance coverage

|Scenario|Current coverage|
|---|---|
|A Standalone inventory|Opening, receipts, bin moves, confirmed issues and ledger reconciliation are exercised across the inventory, inbound and materials tests.|
|B Multi-branch transfers|Concurrent reservation, cancellation, dispatch to transit and partial receipt pass against PostgreSQL.|
|C QR|Authorized product, bin and barcode lookup pass. Browser renders the label and print layout. Physical printers and camera capture require site tests.|
|D Employee request|API covers 20 to 15 after issue, holds, partial issue, replay and expiry.|
|E Employee QR issue|API validates both scans, ownership and quantities. The Chrome end-to-end test passed approval, employee sign-in, both scans, issue of exactly five and the material ledger check on a fresh database.|
|F Pick-to-Light|MQTT round trip and confirmed stock deduction tested locally. Physical controller and display require bench validation.|
|G Reusable custody|Serialized drill issue, return inspection and custody condition pass.|
|H Inbound|Partial GRN, shortage, inspection rejection and putaway pass.|
|I Outbound|FEFO, required lot scan, pack, dispatch and return inspection pass.|
|J ERP|Generic REST retry, deduplication and reference reconciliation pass against a local receiver. Vendor bridge profiles require an authorized sandbox.|
|K Tenant security|Tenant and warehouse restrictions, session revocation, role enforcement and TOTP replay pass.|
|L Device failure|Offline command refusal and failed, mismatched and repeated acknowledgements pass locally.|

## Full local verification

|Check|Result|
|---|---|
|Backend and API|13 test groups passed on a fresh disposable PostgreSQL database. Coverage includes receiving, shipping, stock checks and transfers, QR issue, tool custody, tenant isolation, TOTP, Super Admin, subscriptions and the generic ERP retry flow.|
|Browser|4 Chrome tests passed. Coverage includes dashboard and mobile navigation, product CSV and Excel import and export, QR lookup, label PDF, company creation, trial and renewal, and end-to-end material issue.|
|Pick-to-Light simulator|Confirmed stock issue, failed pick without deduction, duplicate acknowledgement without a second deduction, offline refusal, timeout and reconnect passed. The guided browser check also verified live lamp status, the exception queue, retry, and stock status on both screens.|
|Database|All four migrations applied to an empty database. Backup and restore completed with zero ledger discrepancies.|
|Deployment files|Server and web type checks passed. Compose and CI YAML parsed, and the backup shell script passed syntax validation.|

The first browser run revealed two assertions that matched multiple elements. They now check the specific subscription audit row and the open issue dialog. The full rerun passed. The tests used a disposable acceptance database and the isolated simulator workspace.

## Scope remaining before enterprise rollout

The first implemented scope uses integral base units, tenant-wide catalog, scoped fixed roles and tenant-level stock transaction serialization. Shared document and line tables represent workflows. Specialized vendor connectors, inbound ERP feeds, statutory posting profiles, monetary valuation, custom roles, advanced wave picking, full offline task synchronization, external notification providers and entitlement billing remain open. Reports and printing cover the implemented records through CSV, Excel and browser print. Large-site qualification, production TLS deployment, physical printer and controller certification and external ERP acceptance are separate verification gates.

See the architecture phase gates for the broader scope. Production certification requires the site verification gates listed above.
