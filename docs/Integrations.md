# Pick-to-Light and ERP integration

## Virtual Pick-to-Light test bench

With the local PostgreSQL cluster running and the warehouse app built, run `npm run start:simulator`. The launcher starts the test warehouse on [port 4180](http://127.0.0.1:4180/) and the separate simulator on [port 4181](http://127.0.0.1:4181/). It uses the isolated `swos_picklab` database, a separate browser session cookie, and a loopback MQTT broker with separate device and warehouse credentials. Initial user credentials are saved in `.local/picklab-access.txt`.

1. Sign in to the test warehouse as `picker` in workspace `PICKLAB`.
2. Open a reserved request under **My picks**, open the simulator from the request, and select **Light bin**. Confirm the quantity. The request stays open and shows when the controller reports that the lamp is on.
3. Select **Confirm pick** on the simulator. Both views show completion after the warehouse commits the stock issue. Select **Report pick failure** to exercise the recovery flow.
4. A failed attempt keeps the reservation. Retry the light, collect by scan, or cancel the request to release stock. A storekeeper can also open **Materials → Pick exceptions** and review the request for counter issue.
5. Use **Resend last acknowledgement** to check idempotency. To simulate a timeout, leave the lamp unconfirmed. To simulate a disconnect, turn off the controller and wait for the heartbeat and command expiry.

The three initial test requests are for five M8 bolts each. To repeat the exercise, create a new material request for up to 10 units. The lab auto-approves these requests while stock is available. Run `node simulator/verify.cjs --timeout` for automated confirmation, replay, failure and timeout checks, or `node simulator/verify-browser.cjs` to check the guided flow in Chrome. Each check creates its own request and issues one test unit. Keep the simulator isolated from real devices and operational MQTT brokers.

## Pick-to-Light setup

Register a controller against a bin under Pick-to-Light. Record its identifier and a randomly generated event secret. Use the controller ID as its broker username and provision a separate broker password. Install the certificates, password database and ACL shown in `deploy/broker.acl.example` under `deploy/secrets/mqtt`. Enable Compose profile `hardware`. Set the application broker URL, username and password. Controllers subscribe to their own command and clear topics and publish to their own event topic.

The sample ESP32 Arduino sketch uses PubSubClient, ArduinoJson 7 and TM1637Display. Copy `config.example.h` to `config.h` and supply the controller and broker configuration. GPIO 25 drives the indicator through a suitable output circuit. An active-low push button uses GPIO 27 and ground. The display uses GPIO 18 for clock and GPIO 19 for data. Verify the module's logic levels with the board documentation before wiring. Match the firmware's four-digit display range to the physical picking process. Bench-test the exact board, display and broker configuration before rollout.

Sign in as the requester with an approved allocation. Use **Light bin** to send up to 9,999 units to the four-digit tray. After setting the lamp and display, the ESP32 reports the lamp-on event. The controller arms once per command and reports a debounced confirmation. The backend validates the live session, task, bin, item and quantity using the normal material issue transaction. **Stop light** clears the tray and leaves the reservation available for retry or scan collection. On failure or timeout, review the tray contents and retry. Reconcile the physical count before an override when collection is uncertain.

On the physical bench, verify that the app shows the lamp-on status, the tray displays the commanded quantity, one press issues the stock once, and stopping clears both the lamp and display. Test loss of connection and command timeout and check that neither deducts stock.

## ERP profiles

Provision a profile on the server and enter its name and external company in the UI. Each approved integration has a tenant-bound HTTPS endpoint. The generic REST receiver must persist the event ID with the posting in one transaction, return the original acknowledgement on retry, and expose lookup by event ID. A successful response has an `id` equal to the event ID and a `reference` assigned by the receiving system. The outbox retries ambiguous outcomes with the same ID. Use Sync history to review or compare the resulting document reference.

TallyPrime 6.1 uses the XML bridge profile. The adapter sends an escaped envelope to an installation-specific TDL bridge. Implement and validate the site-specific `SWOS Events` handler and durable reference lookup before accepting events. Map stock items, UOMs, godowns, parties, cost centres and voucher rules with the Tally administrator. Test in a sandbox company before enabling accounting postings. Tally's standard XML transport and envelope are described in [TallyHelp's XML integration guide](https://help.tallysolutions.com/xml-integration/).

SAP middleware receives the immutable event ID with the external company code and event payload. Map plant, storage location, material, movement type and document references. For Business One, verify the installed Service Layer and OData metadata. For S/4HANA, select the authorized environment-specific API or middleware workflow. Deduplicate the event on the receiving side and return its stable document reference. [SAP Business One Service Layer reference](https://help.sap.com/doc/056f69366b5345a386bb8149f1700c19/10.0/en-US/Service%20Layer%20API%20Reference.html).

Use the same REST profile contract for other systems through middleware. Vendor-native imports, postings and ERP-side reconciliation require an installation-specific implementation and acceptance tests.
