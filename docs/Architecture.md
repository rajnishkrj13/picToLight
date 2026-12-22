# Smart Warehouse OS | System design

## Scope and trust boundaries

A single modular NestJS service owns warehouse execution for hosted and on-premise deployments. React is an authenticated client. Scanner input, order imports, button acknowledgements and manual entries are untrusted. All must reach the same command handlers. A tenant owns one or more companies with shared internal SKUs. A company has branches and each branch manages warehouses. Users belong to one tenant. Company administration and warehouse access are explicit scopes. No implicit cross-tenant superuser.

```mermaid
flowchart LR
  UI[React PWA / handheld] --> API[HTTPS REST v1]
  API --> Identity[Session + role + warehouse policy]
  Identity --> Master[Organisation / catalog / labels]
  Identity --> In[Purchase / GRN / QC / putaway]
  Identity --> Out[Orders / picking / packing / dispatch]
  Identity --> Staff[Requisitions / approvals / custody]
  Identity --> Control[Transfer / counts / replenishment]
  In & Out & Staff & Control --> Stock[Inventory transaction service]
  Stock --> Master
  Device[ESP32] <--> Broker[MQTT broker]
  Broker <--> Gateway[Device gateway]
  Gateway --> Identity
  Gateway --> Staff
  Stock --> DB[(PostgreSQL ledger / balances)]
  Master --> DB
  DB --> Jobs[Outbox / BullMQ / Redis]
  Jobs --> Connectors[REST / Tally XML / SAP adapter]
  Connectors --> ERP[ERP / middleware]
  DB --> Read[Projections / reports / audit]
  Read --> API
  Jobs --> Notify[Alerts / WebSocket refresh]
  Notify --> UI
```

The database is authoritative. Redis is disposable. A queue failure must leave pending work durable. The same commands run in standalone mode with connector delivery disabled. ERP owns financial postings and statutory records. Warehouse execution owns physical state, SKU, labels, picking and reservations. Shared order and party data require stable source IDs and explicit mapping. Never treat an unapproved request as an accounting event.

## Logical ER diagram

```mermaid
erDiagram
  Tenant ||--o{ Company : contains
  Company ||--o{ Branch : contains
  Branch ||--o{ Warehouse : manages
  Warehouse ||--o{ Bin : addresses
  Tenant ||--o{ User : authenticates
  User ||--o{ Session : owns
  User ||--o{ Grant : holds
  Warehouse ||--o{ Grant : scopes
  User ||--o{ Audit : acts
  Tenant ||--o{ Category : classifies
  Category ||--o{ Product : groups
  Product ||--o{ Balance : quantifies
  Bin ||--o{ Balance : stores
  Warehouse ||--o{ Document : originates
  User ||--o{ Document : requests
  Party ||--o{ Document : supplies
  Document ||--|{ Line : specifies
  Product ||--o{ Line : orders
  Line ||--o{ Allocation : reserves
  Balance ||--o{ Allocation : commits
  Document ||--o{ Event : transitions
  Line ||--o{ Movement : posts
  Balance ||--o{ Movement : explains
  Allocation ||--o{ Custody : lends
  Bin ||--o| Device : lights
  Allocation ||--o{ Command : directs
  Device ||--o{ Command : executes
  Session ||--o{ Command : authorizes
  Audit ||--o{ Delivery : publishes
  Connection ||--o{ Delivery : targets
```

Physical design uses typed workflow documents and lines shared by purchase, sales, transfer, count, replenishment and material work. Event history preserves intermediate stages and approvals. Bin address components encode zone, aisle, rack, shelf, bin and position. Employee identity is a user with department and warehouse permissions. A stock identity includes tenant, bin, product, lot, serial, expiry and status. Products carry the base unit. Quantities are integral base units in the first release. A serialized unit moves as one. Use a smaller base unit for fractional purchases. Codes are business keys within scope. Stable opaque IDs identify QR records. Physical constraints live in versioned migrations.

## Transaction contract

* Authenticate, resolve tenant from session, enforce module role and warehouse scopes on both sides of transfers. Restrict employees to their own requests. Bind mutation key to actor, route and payload. Retry identical submissions with the same key. Reject conflicting reuse.
* Acquire the tenant's transaction lock before loading mutable state. Check eligibility inside the transaction. Write journal deltas, balance projection, workflow revisions, approvals, audit and delivery intents atomically. Independent tenants execute concurrently. Lock granularity can narrow to sorted balance keys after contention profiling.
* Physical stock is the sum of physical deltas excluding transit. Free quantity is usable, unexpired stock less active reservations. QC, rejected, damaged, staged and transit stock cannot be allocated. Reservations are ledger deltas too. Neither balance may become negative and reserved cannot exceed physical. No editing completed entries. Correct discrepancies with traceable compensating postings.
* Preserve requested, approved, allocated, outstanding reserved, issued and returned amounts. Allocation orders eligible balances by expiry then age for FEFO or receipt age for FIFO. Release holds on cancellation, timeout or short close. Pick and pack keep holds active. Dispatch or confirmed issue removes both held and physical units exactly once. Returns enter inspection. Transfers move to transit on dispatch, then into a receiving bin on confirmation.
* Hardware requires a live session, assigned employee, current allocation, device mapping, correct quantity and unexpired one-use command. Timeout, disconnect, duplicate, invalid scan or failed acknowledgement cannot deduct stock. Fall back to an authorized operator after cancellation.
* Reconcile movement sums to persisted balances and open allocations. Accounting valuation is independent of allocation. Planned valuation layers store original cost, depleted quantity and currency per receipt, with tenant policy for FIFO or moving average. Do not infer monetary values from physical units.

## Phase gates

|Phase|Dependencies and release evidence|
|---|---|
|1 Foundation|Migration, login, tenant and warehouse denial, organization, roles, audit and idempotency tests (K)|
|2 Masters|1, unique SKU, import validation, bin rules, opaque lookup and printable labels (C)|
|3 Inventory|2, opening, reserve/release, transfers, counts, races and reconciliation (A, B)|
|4 Inbound|3, partial GRN, discrepancies, QC, directed putaway, replenishment (H)|
|5 Outbound|3–4, multi-line holds, verify, pack, dispatch, inspect returns (I)|
|6 Employee|3–5, approvals, manual and QR collection, partials, issue ledger, custody (D, E, G)|
|7 Hardware|6, broker authentication, duplicate/late confirmation, physical LED/display/button and recovery (F, L)|
|8 ERP|3–7, durable intents, mapped adapter, failure/retry/reconcile against authorized sandbox (J)|
|9 Readiness|1–8, dashboards, alerts, offline boundaries, licensing, load, restore and deployment drills|

## Enterprise rollout design

Branch and warehouse policy belongs in repository predicates and foreign keys. Plan entitlements and configurable role permission sets should intersect user access before execution. Keep quotas and tenant expiry in versioned plan assignments. Add MFA at session creation and protect enrollment changes. Terminate TLS at the edge, encrypt volume and backups, use short-lived service credentials and separate database migration rights. Partition analytics by tenant. Move reporting to read replicas as data volume grows. Capture request ID, actor, outcome and correlation across job attempts without passwords or session secrets. Alert on reconciliation drift, lagging deliveries, down devices, repeated denials and backup age.

Cache the app shell separately from private data. Offline scans may be staged locally as untrusted drafts. Re-authenticate and revalidate stock version on reconnect. Require live confirmation for approvals, count adjustment, issue, receipt and dispatch. Deploy workers beside the monolith first. Extract hardware and connector processes behind the same versioned outbox contracts if throughput requires it. Restore into an isolated environment, disable outbound traffic, reconcile references with external systems and ledger before enabling workers.

This document describes the target and release gates. See the project README for the verified subset and remaining work.
