import { Check, ExternalLink, Lightbulb, TriangleAlert } from "lucide-react";
import { Row, stamp } from "./shared";

export const pickFailure = (pick?: Row) =>
  Boolean(pick && ["Failed", "Expired", "Cancelled"].includes(pick.state));

export function PickProgress({
  pick,
  device,
  outstanding,
  issued,
  simulatorUrl,
}: {
  pick?: Row;
  device: Row;
  outstanding: number;
  issued: number;
  simulatorUrl?: string;
}) {
  const completed = pick?.state === "Confirmed";
  const lit = Boolean(pick?.litAt);
  const failed = pickFailure(pick);
  const pending = pick?.state === "Pending";
  const online =
    device.lastSeen && Date.now() - Date.parse(device.lastSeen) < 45000;
  const status = completed
    ? "Stock updated"
    : failed
      ? (
          {
            Failed: "Pick failed",
            Expired: "Pick timed out",
            Cancelled: "Light cancelled",
          } as Record<string, string>
        )[pick!.state]
      : pending
        ? lit
          ? "Lamp on · waiting for confirmation"
          : "Waiting for the controller"
        : "Ready to light";
  const stages = ["Reserved", "Lamp on", "Confirmed", "Stock updated"];
  const done = [
    outstanding > 0 || issued > 0,
    lit || completed,
    completed,
    completed,
  ];
  return (
    <section className="pick-progress" aria-label="Pick-to-Light progress">
      <div className="dochead">
        <strong>
          {failed ? <TriangleAlert size={16} /> : <Lightbulb size={16} />}{" "}
          {status}
        </strong>
        {simulatorUrl && (
          <a
            className="secondary simulator-link"
            href={simulatorUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open simulator <ExternalLink size={14} />
          </a>
        )}
      </div>
      <ol className="pick-stages">
        {stages.map((stage, index) => (
          <li key={stage} data-done={done[index]}>
            <span>{done[index] ? <Check size={13} /> : index + 1}</span>
            {stage}
          </li>
        ))}
      </ol>
      <p role="status">
        {completed
          ? `${pick.quantity} issued by Pick-to-Light.${outstanding ? ` ${outstanding} still reserved.` : ""}`
          : failed
            ? `${pick!.error || status}. No stock was issued by this attempt.`
            : pending
              ? `Collect ${pick.quantity}. Confirm on the controller before ${stamp(pick.expires)}.`
              : online
                ? "Start the light to send the reserved quantity to the controller."
                : "The controller is offline. Reconnect it or use scan collection or an authorized counter issue."}
      </p>
      {failed && outstanding > 0 && (
        <p>
          The reservation is still held. Retry when the controller is ready,
          collect by scan, or cancel the request to release it.
        </p>
      )}
    </section>
  );
}
