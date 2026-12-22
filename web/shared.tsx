import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  X,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  Box,
  ScanLine,
  Printer,
  ChevronDown,
  Camera,
  LoaderCircle,
  Check,
} from "lucide-react";
import QRCode from "qrcode";
import JsBarcode from "jsbarcode";
export type Row = Record<string, any>;
export type State = Record<string, Row[]> & {
  user: Row;
  tenant: Row;
  simulatorUrl?: string | null;
};
export type Popup = {
  kind: string;
  title: string;
  item?: Row;
  action?: string;
  data?: Row;
  deferredPicks?: string[];
  pickAllocationId?: string;
  returnTo?: Popup;
};
export type UI = {
  s: State;
  scope: string;
  page: string;
  go: (page: string, filter?: string) => void;
  show: (p?: Popup) => void;
  form: (action: string, title: string, data?: Row) => void;
  can: (...roles: string[]) => boolean;
  toast: (v: string) => void;
  search: string;
  refresh: () => Promise<any>;
};
export const Context = createContext<UI>(null!);
export const useUI = () => useContext(Context);
export const num = (n: number) => n.toLocaleString("en-US");
export const stamp = (d: string) =>
  new Date(d).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const today = () => new Date().toISOString().slice(0, 10);
export const find = (rows: Row[], id?: string) =>
  rows.find((x) => x.id === id) || {};
export const sum = (rows: Row[], fn: (r: Row) => number) =>
  rows.reduce((a, r) => a + fn(r), 0);
export const available = (r: Row) =>
  r.status === "Available" && (!r.expiry || r.expiry >= today())
    ? r.physical - r.reserved
    : 0;
export const statusDone = [
  "Completed",
  "Rejected",
  "Dispatched",
  "Expired",
  "Cancelled",
];
export const scoped = (s: State, scope: string) => {
  const bins = s.bins.filter((r) => !scope || r.warehouseId === scope);
  const balances = s.balances.filter((r) => !scope || find(bins, r.binId).id);
  const movements = s.movements.filter(
    (r) => !scope || find(balances, r.balanceId).id,
  );
  const docs = s.documents.filter(
    (r) => !scope || scope === r.warehouseId || scope === r.destinationId,
  );
  const stock: Row[] = s.products.map((p) => ({
    ...p,
    free: sum(
      balances.filter((r) => r.productId === p.id),
      available,
    ),
  }));
  const low = stock.filter((p) => p.free < p.minimum);
  return { bins, balances, movements, docs, stock, low };
};
export async function api(
  url: string,
  body?: unknown,
  key = crypto.randomUUID(),
) {
  const res = await fetch(
    "/api/v1/" + url,
    body
      ? {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": key,
          },
          body: JSON.stringify(body),
        }
      : {},
  );
  const value = await res
    .json()
    .catch(() => ({ message: "Server unavailable" }));
  if (!res.ok)
    throw Object.assign(new Error(value.message), { status: res.status });
  return value;
}
export function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" />
      Smart Warehouse<span>OS</span>
    </div>
  );
}
export function Loading() {
  return (
    <div className="empty">
      <LoaderCircle className="animate-spin" />
      Loading workspace…
    </div>
  );
}
export function Status({ value }: { value: string }) {
  const tone = [
    "Completed",
    "Dispatched",
    "Delivered",
    "Good",
    "Available",
    "Active",
    "Online",
    "Confirmed",
  ].includes(value)
    ? "green"
    : [
          "Pending",
          "Inspection",
          "Putaway",
          "Partial",
          "Arrived",
          "Review",
          "Retry",
          "Low stock",
          "Returns",
        ].includes(value)
      ? "orange"
      : [
            "Rejected",
            "Cancelled",
            "Damaged",
            "Failed",
            "Expired",
            "Offline",
            "Out of stock",
          ].includes(value)
        ? "red"
        : "blue";
  return (
    <span className={"badge " + tone}>
      <i />
      {value}
    </span>
  );
}
export function Menu({
  label,
  children,
  className = "",
}: {
  label: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  const [open, set] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) set(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);
  return (
    <div
      ref={ref}
      className="menu"
      onKeyDown={(e) => {
        if (e.key === "Escape") set(false);
      }}
    >
      <button
        className={className}
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        {label}
        <ChevronDown size={15} />
      </button>
      {open && (
        <div className="dropdown" onClick={() => set(false)}>
          {children}
        </div>
      )}
    </div>
  );
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="veil" />
        <Dialog.Content
          aria-describedby={undefined}
          className={"modal " + (wide ? "wide" : "")}
        >
          <div className="modalhead">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label="Close" className="icon">
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function ScanInput({
  value,
  onChange,
  placeholder = "Scan or enter code",
  auto = false,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  auto?: boolean;
}) {
  const [camera, start] = useState(false),
    video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!camera) return;
    let stopped = false,
      close: () => void = () => {};
    import("@zxing/browser")
      .then(async ({ BrowserMultiFormatReader }) => {
        if (!video.current || stopped) return;
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromVideoDevice(
          undefined,
          video.current,
          (result, err, ctrl) => {
            if (result && !stopped) {
              onChange(result.getText());
              ctrl.stop();
              start(false);
            }
          },
        );
        close = () => controls.stop();
        if (stopped) close();
      })
      .catch(() => {
        setError(
          "Camera unavailable. Check browser permissions or use a handheld scanner.",
        );
        start(false);
      });
    return () => {
      stopped = true;
      close();
    };
  }, [camera]);
  return (
    <div>
      <div className="scanrow">
        <input
          autoFocus={auto}
          required
          placeholder={placeholder}
          value={value || ""}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="secondary"
          title="Use camera"
          onClick={() => {
            setError("");
            start(!camera);
          }}
        >
          {camera ? <X /> : <Camera />}
        </button>
      </div>
      {camera && <video className="camera" ref={video} muted playsInline />}
      {error && <small className="error">{error}</small>}
    </div>
  );
}
type Draft = { owner: string; value: string; when: number };
function drafts(): Draft[] {
  return JSON.parse(sessionStorage.getItem("scan-drafts") || "[]");
}
export function Scan() {
  const { s, show } = useUI();
  const [queued, update] = useState(() =>
    drafts().filter((d) => d.owner === s.user.id),
  );
  const [value, set] = useState(""),
    [error, fail] = useState("");
  function save(items: Draft[]) {
    sessionStorage.setItem(
      "scan-drafts",
      JSON.stringify([
        ...drafts().filter((d) => d.owner !== s.user.id),
        ...items,
      ]),
    );
    update(items);
  }
  async function lookup(code: string) {
    try {
      const { type, record } = await api("scan/" + encodeURIComponent(code));
      save(queued.filter((v) => v.value !== code));
      show(
        type === "Document"
          ? { kind: "doc", title: record.number, item: record }
          : { kind: "label", title: type + " label", item: record },
      );
    } catch (e: any) {
      if (!navigator.onLine || e instanceof TypeError) {
        if (!queued.some((v) => v.value === code) && queued.length < 100)
          save([
            ...queued,
            { owner: s.user.id, value: code, when: Date.now() },
          ]);
        fail(
          "Offline. Up to 100 lookups are saved in this tab for retry. Stock is unchanged.",
        );
      } else fail(e.message);
    }
  }
  useEffect(() => {
    const retry = () => {
      if (queued.length) lookup(queued[0].value);
    };
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [queued]);
  return (
    <form
      className="body"
      onSubmit={(e) => {
        e.preventDefault();
        lookup(value.trim());
      }}
    >
      <label>
        Product, bin, lot or document
        <ScanInput auto value={value} onChange={set} />
      </label>
      {error && <div className="error">{error}</div>}
      <button className="primary">
        <ScanLine />
        Look up code
      </button>
      {queued.length > 0 && (
        <>
          <b>Pending lookups</b>
          {queued.map((v) => (
            <div className="dochead" key={v.when}>
              <button
                className="link"
                type="button"
                onClick={() => lookup(v.value)}
              >
                {v.value.slice(0, 36)}
              </button>
              <button
                type="button"
                aria-label="Discard lookup"
                className="icon"
                onClick={() => save(queued.filter((q) => q !== v))}
              >
                <X />
              </button>
            </div>
          ))}
        </>
      )}
    </form>
  );
}
export function Label({ r }: { r: Row }) {
  const { s } = useUI();
  const [qr, set] = useState("");
  const bar = useRef<SVGSVGElement>(null);
  const p = r.productId ? find(s.products, r.productId) : r;
  useEffect(() => {
    QRCode.toDataURL(r.id, { margin: 1, width: 240 }).then(set);
    if (bar.current && r.barcode)
      JsBarcode(bar.current, r.barcode, {
        height: 42,
        fontSize: 14,
        margin: 4,
      });
  }, [r.id]);
  return (
    <div className="printlabel">
      <div>
        <strong>{p.name || r.code || r.number}</strong>
        <p>
          {r.zone
            ? [
                find(s.warehouses, r.warehouseId).name,
                "Zone " + r.zone,
                r.rack && "Rack " + r.rack,
                r.shelf && "Shelf " + r.shelf,
                r.position,
              ]
                .filter(Boolean)
                .join(" · ")
            : [p.sku, p.unit, r.batch, r.serial, r.expiry]
                .filter(Boolean)
                .join(" · ")}
        </p>
        {r.barcode && <svg ref={bar} />}
      </div>
      {qr && <img src={qr} alt="QR" />}
    </div>
  );
}
export function Labels({ rows }: { rows: Row[] }) {
  return (
    <div className="body">
      <div className="sheet">
        {rows.map((r) => (
          <Label key={r.id} r={r} />
        ))}
      </div>
      <button className="primary" onClick={() => window.print()}>
        <Printer />
        Print or save PDF
      </button>
    </div>
  );
}
export function Movement({ r }: { r: Row }) {
  const { s, show } = useUI(),
    b = find(s.balances, r.balanceId),
    p = find(s.products, b.productId),
    bin = find(s.bins, b.binId);
  const inbound = r.delta > 0;
  const Icon = r.delta
    ? inbound
      ? ArrowDownLeft
      : ArrowUpRight
    : ArrowLeftRight;
  return (
    <tr onClick={() => show({ kind: "label", item: b, title: "Stock label" })}>
      <td>
        <div className="cell">
          <span
            className={
              "tile " + (r.delta ? (inbound ? "green" : "blue") : "purple")
            }
          >
            <Icon />
          </span>
          {r.action}
        </div>
      </td>
      <td>
        <b>{p.name}</b>
        <small>{p.sku}</small>
      </td>
      <td>{bin.code}</td>
      <td className={r.delta > 0 ? "positive" : ""}>
        <b>
          {r.delta > 0 ? "+" : ""}
          {num(r.delta || r.hold)}
        </b>{" "}
        {r.delta ? p.unit : "held"}
      </td>
      <td>{find(s.users, r.actorId).name || "Operator"}</td>
      <td>{stamp(r.createdAt)}</td>
    </tr>
  );
}
