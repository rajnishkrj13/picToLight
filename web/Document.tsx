import { useUI, find, Popup, Row, Status, Label, stamp } from "./shared";
import { useEffect } from "react";
import { Printer, ScanLine } from "lucide-react";
import { PickProgress, pickFailure } from "./PickProgress";
const routeOrder = new Intl.Collator(undefined, { numeric: true });
const binAddress = (bin: Row) =>
  [bin.zone, bin.aisle, bin.rack, bin.shelf, bin.position, bin.code].join("/");

export function Document({ popup }: { popup: Popup }) {
  const { s, can, show, refresh } = useUI();
  const d = find(s.documents, popup.item?.id),
    { status, type, id } = d;
  const checkController =
    type === "Material" && ["Reserved", "Partial"].includes(status);
  useEffect(() => {
    if (!checkController) return;
    const timer = window.setInterval(() => {
      void refresh();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [checkController, refresh]);
  if (!id) return <p className="body">No longer available</p>;
  const sale = type === "Sale",
    purchase = type === "Purchase",
    request = type === "Material",
    transfer = ["Transfer", "Replenishment"].includes(type);
  const store = can("Storekeeper", "Manager"),
    inventory = can("Inventory", "Manager"),
    pick = can("Dispatch", "Manager", "Storekeeper");
  const receiver = can("Purchase", "Manager", "Storekeeper");
  const hardwareEnabled =
    !s.tenant.plan?.modules || s.tenant.plan.modules.includes("hardware");
  const canCollect =
    checkController && can("Employee", "Storekeeper", "Manager");
  const stops = canCollect
    ? (d.line_document as Row[]).flatMap((line) =>
        (line.allocation_line as Row[]).map((allocation) => {
          const lot = find(s.balances, allocation.balanceId);
          return {
            allocation,
            lot,
            bin: find(s.bins, lot.binId),
            product: find(s.products, line.productId),
          };
        }),
      )
    : [];
  const deferred = popup.deferredPicks ?? [];
  const remaining = stops
    .filter(({ allocation }) => allocation.reserved > 0)
    .sort(
      (a, b) =>
        routeOrder.compare(binAddress(a.bin), binAddress(b.bin)) ||
        routeOrder.compare(a.product.sku, b.product.sku) ||
        routeOrder.compare(a.allocation.id, b.allocation.id),
    );
  const route = [
    ...remaining.filter(({ allocation }) => !deferred.includes(allocation.id)),
    ...deferred.flatMap((id) =>
      remaining.filter(({ allocation }) => allocation.id === id),
    ),
  ];
  const latestPick = (allocationId: string) =>
    s.lights.find((r) => r.allocationId === allocationId);
  const current =
    stops.length > 1
      ? (route.find(
          ({ allocation }) => latestPick(allocation.id)?.state === "Pending",
        ) ??
        route.find(
          ({ allocation }) => allocation.id === popup.pickAllocationId,
        ) ??
        route[0])
      : undefined;
  const currentPick = current && latestPick(current.allocation.id);
  const btn = (
    text: string,
    action: string,
    extra: Row = {},
    primary = false,
    returnTo?: Popup,
  ) => (
    <button
      className={primary ? "primary" : "secondary"}
      onClick={() =>
        show({
          kind: "form",
          action,
          title: text,
          data: { id, ...extra },
          returnTo,
        })
      }
    >
      {text}
    </button>
  );
  const collection = (a: Row, bin: Row) => {
    const latest = latestPick(a.id);
    const active = latest?.state === "Pending";
    const device = hardwareEnabled && s.devices.find((r) => r.binId === bin.id);
    const online =
      device &&
      device.lastSeen &&
      Date.now() - Date.parse(device.lastSeen) < 45000;
    const canLight = online && d.employeeId === s.user.id;
    const args = { allocationId: a.id, quantity: a.reserved };
    const returnTo = current ? popup : undefined;
    return (
      <>
        {device && (a.reserved > 0 || latest) && (
          <PickProgress
            pick={latest}
            device={device}
            outstanding={a.reserved}
            issued={a.issued}
            simulatorUrl={s.simulatorUrl || undefined}
          />
        )}
        {canCollect && a.reserved > 0 && (
          <div className="tools">
            {active ? (
              btn(
                "Stop light",
                "stop-light",
                { allocationId: a.id },
                true,
                returnTo,
              )
            ) : (
              <>
                {canLight &&
                  btn(
                    pickFailure(latest) ? "Retry light" : "Light bin",
                    "light",
                    { ...args, quantity: Math.min(a.reserved, 9999) },
                    true,
                    returnTo,
                  )}
                {btn(
                  "Scan & issue",
                  "issue",
                  { ...args, method: "QR" },
                  !canLight,
                  returnTo,
                )}
                {store &&
                  btn(
                    "Counter issue",
                    "issue",
                    { ...args, method: "Manual" },
                    false,
                    returnTo,
                  )}
                {current &&
                  btn(
                    "Report shortage",
                    "short-pick",
                    { allocationId: a.id },
                    false,
                    returnTo,
                  )}
              </>
            )}
          </div>
        )}
      </>
    );
  };
  return (
    <div className="body">
      <div className="dochead">
        <div>
          <b>
            {type} · {find(s.warehouses, d.warehouseId).name}
          </b>
          <p>
            {stamp(d.createdAt)} {d.reference}
          </p>
        </div>
        <Status value={status} />
      </div>
      {(d.partyId || d.employeeId) && (
        <b>
          {find(s.parties, d.partyId).name || find(s.users, d.employeeId).name}
        </b>
      )}
      {d.note && <div>{d.note}</div>}
      {d.due && <p>Due {d.due}</p>}
      {d.meta.vehicle && (
        <p>
          Vehicle {d.meta.vehicle} · Invoice {d.meta.invoice}
        </p>
      )}
      {d.meta.carton && (
        <p>
          Carton {d.meta.carton} {d.meta.tracking}
        </p>
      )}
      {d.expires &&
        ["Reserved", "Partial", "Picked", "Packed"].includes(status) && (
          <p>Reservation expires {stamp(d.expires)}</p>
        )}
      {current && (
        <section className="docline guided-pick" aria-label="Guided picking">
          <div className="dochead">
            <h3>Guided picking</h3>
            <small role="status">
              {stops.length - remaining.length} of {stops.length} stops resolved
            </small>
          </div>
          <div className="guided-bin">
            <small>Current bin</small>
            <h3>{current.bin.code}</h3>
            <small>
              {[
                current.bin.zone,
                current.bin.aisle,
                current.bin.rack,
                current.bin.shelf,
                current.bin.position,
              ]
                .filter(Boolean)
                .join(" / ")}
            </small>
          </div>
          <p>
            <b>
              {current.allocation.reserved} {current.product.unit} ·{" "}
              {current.product.name}
            </b>
            {" · "}
            {[current.product.sku, current.lot.batch, current.lot.serial]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {collection(current.allocation, current.bin)}
          {remaining.length > 1 && currentPick?.state !== "Pending" && (
            <button
              className="secondary"
              onClick={() =>
                show({
                  ...popup,
                  pickAllocationId: undefined,
                  deferredPicks: [
                    ...deferred.filter((id) => id !== current.allocation.id),
                    current.allocation.id,
                  ],
                })
              }
            >
              Skip for now
            </button>
          )}
          {remaining.length > 1 && (
            <details>
              <summary>Remaining route ({remaining.length})</summary>
              <ol>
                {route.map(({ allocation, bin, product }) => (
                  <li
                    key={allocation.id}
                    aria-current={
                      allocation.id === current.allocation.id
                        ? "step"
                        : undefined
                    }
                  >
                    {bin.code} · {product.name} · {allocation.reserved}{" "}
                    {product.unit}
                    {deferred.includes(allocation.id) && " · Deferred"}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      )}
      {d.line_document.map((l: Row) => {
        const p = find(s.products, l.productId),
          lineId = l.id;
        const b = find(s.balances, l.sourceId);
        return (
          <div key={l.id} className="docline">
            <b>
              {p.name} · {l.requested} {p.unit}
            </b>
            <small>
              {p.sku} {l.batch} {l.serial}
            </small>
            {purchase && (
              <p>
                Received {l.received} · Accepted {l.accepted} · Rejected{" "}
                {l.rejected} · Stored {l.processed}
                {l.received > 0 && l.requested !== l.received
                  ? " · Variance " + (l.received - l.requested)
                  : ""}
              </p>
            )}
            {transfer && (
              <p>
                {find(s.bins, b.binId).code} →{" "}
                {find(s.warehouses, d.destinationId).name} /{" "}
                {find(s.bins, l.targetId).code} · Received {l.received}
              </p>
            )}
            {type === "Count" && (
              <p>
                Expected {l.baseline} · Variance {l.requested - l.baseline}
              </p>
            )}
            {(request || sale) && (
              <p>
                Approved {l.approved} · {request ? "Issued" : "Dispatched"}{" "}
                {l.processed} · Returned {l.returned}
              </p>
            )}
            {purchase && (
              <div className="tools">
                {receiver &&
                  ["Arrived", "Receiving"].includes(status) &&
                  l.received < l.requested &&
                  btn(
                    "Record GRN",
                    "receive",
                    { lineId, quantity: l.requested - l.received },
                    true,
                  )}
                {(store || inventory) &&
                  status === "Inspection" &&
                  l.received > l.accepted + l.rejected &&
                  btn(
                    "Inspect goods",
                    "inspect",
                    { lineId, accepted: l.received },
                    true,
                  )}
                {(store || inventory) &&
                  status === "Putaway" &&
                  l.accepted > l.processed &&
                  btn(
                    "Put away",
                    "putaway",
                    { lineId, quantity: l.accepted - l.processed },
                    true,
                  )}
              </div>
            )}
            {l.allocation_line.map((a: Row) => {
              const lot = find(s.balances, a.balanceId),
                bin = find(s.bins, lot.binId);
              const args = { allocationId: a.id, quantity: a.reserved };
              const custody = a.custody_allocation[0];
              const released = a.allocated - a.reserved - a.issued;
              return (
                <div className="allocation" key={a.id}>
                  <div className="cell">
                    <button
                      title="Show stock label"
                      className="link"
                      onClick={() =>
                        show({ kind: "label", title: "Stock label", item: lot })
                      }
                    >
                      <ScanLine />
                      {bin.code} {lot.batch} {lot.serial}
                    </button>
                    <span>
                      {a.allocated} allocated · {a.reserved} held
                      {released > 0 && ` · ${released} released`}
                    </span>
                  </div>
                  {custody && (
                    <p>
                      Custody · {custody.condition} · Due {custody.due}
                    </p>
                  )}
                  {request && !current && collection(a, bin)}
                  <div className="tools">
                    {sale &&
                      status === "Reserved" &&
                      pick &&
                      (d.meta.picks?.includes(a.id) ? (
                        <Status value="Picked" />
                      ) : (
                        btn("Verify pick", "pick", args, true)
                      ))}
                    {a.issued > a.returned &&
                      !transfer &&
                      (request
                        ? can("Employee", "Manager", "Storekeeper")
                        : can("Manager", "Storekeeper", "Dispatch")) &&
                      btn("Receive return", "return", {
                        ...args,
                        quantity: a.issued - a.returned,
                      })}
                    {(inventory || store) &&
                      s.movements
                        .filter(
                          (r) =>
                            r.action === "Return" &&
                            r.allocationId === a.id &&
                            !s.inspected.includes(r.id),
                        )
                        .map((r) => (
                          <span key={r.id}>
                            {btn(
                              "Inspect return · " + r.delta,
                              "inspect-return",
                              { movementId: r.id },
                            )}
                          </span>
                        ))}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
      <div className="tools">
        {purchase &&
          receiver &&
          status === "Ordered" &&
          btn("Register arrival", "arrival", {}, true)}
        {sale &&
          pick &&
          status === "Picked" &&
          btn("Verify packing", "pack", {}, true)}
        {sale &&
          can("Dispatch", "Manager") &&
          status === "Packed" &&
          btn("Confirm dispatch", "dispatch", {}, true)}
        {transfer &&
          inventory &&
          status === "Pending" &&
          btn("Approve transfer", "approve-transfer", {}, true)}
        {transfer &&
          (inventory || store) &&
          status === "Reserved" &&
          btn("Dispatch transfer", "send-transfer", {}, true)}
        {transfer &&
          (inventory || store) &&
          status === "In transit" &&
          btn(
            "Receive transfer",
            "receive-transfer",
            {
              quantity:
                d.line_document[0].approved - d.line_document[0].received,
            },
            true,
          )}
        {type === "Count" &&
          inventory &&
          status === "Pending" &&
          btn("Approve count", "confirm-count", {}, true)}
        {request && store && ["Pending", "Review"].includes(status) && (
          <>
            {(status === "Pending" || can("Manager")) &&
              btn("Approve & allocate", "approve", {}, true)}
            {btn("Reject", "reject")}
          </>
        )}
        {[
          "Pending",
          "Review",
          "Partial",
          "Reserved",
          "Picked",
          "Packed",
          "Ordered",
          "Arrived",
        ].includes(status) &&
          (request
            ? can("Storekeeper", "Manager", "Employee")
            : purchase
              ? can("Purchase", "Manager")
              : sale
                ? can("Dispatch", "Manager")
                : type === "Count"
                  ? inventory
                  : inventory || store) &&
          btn(
            request ? "Cancel request and release stock" : "Cancel document",
            "cancel",
          )}
        <button className="secondary" onClick={() => window.print()}>
          <Printer />
          Print
        </button>
      </div>
      <div className="printonly">
        <Label r={d} />
      </div>
    </div>
  );
}
