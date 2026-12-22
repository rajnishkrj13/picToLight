# Warehouse workflows

Choose a warehouse from the header. The dashboard, work queues and reports follow the current selection. Use Search or Ctrl+K to find a product, bin or document. Inventory and Stock ledger show on-hand, reserved, available and in-transit amounts. Export visible records using the table toolbar. Select a product, bin or stock position to print its QR label. A keyboard scanner can type into any scan field. Camera access requires browser permission and a secure context.

## Receiving and shipping

Add suppliers and customers under Organization. In Inbound create a purchase order, register arrival and receive against its lines. Record actual quantities and capture batch, serial and expiry when relevant. Close receiving to record a shortage. Inspect received material, then put accepted material away. Only eligible stock appears as available. In Outbound create a sales order to reserve eligible stock. Verify the bin and product or tracked lot QR on every pick. Confirm the packed quantity, then dispatch with a tracking reference.

## Materials and transfers

Open Material requests and enter items, quantities and purpose. An authorized reviewer approves and reserves stock. An employee can scan the assigned bin and product for collection, or a storekeeper can confirm at the counter. An active controller can guide the requester to the bin. Confirm the actual quantity. Partial collection leaves the remaining reservation open unless the request is closed. Returned goods stay under inspection until accepted. The ledger shows approved, issued, returned and custody details.

In **My picks**, requests with multiple allocations show one current stop. The route sorts by zone, aisle, rack, shelf, position and bin code. Select **Light bin** when a mapped controller is online, then confirm the displayed quantity on the tray. **Scan & issue** also works for each stop. Confirming the full amount advances the route. Use **Skip for now** to move the stop to the end of the open route while keeping its reservation. If some units are missing, issue the quantity you collected, then select **Report shortage** and enter a reason. The shortage releases that stop's remaining reservation and records the reason in the stock journal. Stop an active light before switching methods or reporting a shortage.

To transfer stock, select the source position and receiving bin. Approve to reserve, dispatch to record transit, and receive at the destination. For a count, enter the actual stock and reason. An authorized approver verifies that the baseline still matches current stock. The Stock ledger offers reversal for opening and adjustment postings where the resulting balance remains valid.

Offline lookups can be staged in the active tab and retried when connected. Inventory and workflow mutations require a server response.
