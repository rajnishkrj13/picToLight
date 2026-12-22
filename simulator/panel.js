const connection = document.querySelector("#connection");
const device = document.querySelector("#device");
const quantity = document.querySelector("#quantity");
const sku = document.querySelector("#sku");
const pickStatus = document.querySelector("#pickstatus");
const events = document.querySelector("#events");
const timeline = [...document.querySelectorAll(".timeline li")];
const errorMessage = document.querySelector("#error");
const buttons = Object.fromEntries(
  [...document.querySelectorAll("[data-action]")].map((button) => [
    button.dataset.action,
    button,
  ]),
);
let current;
let pending = false;
const time = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

function error(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = !message;
}

function render(state) {
  current = state;
  const pick = state.active;
  const lastPick = state.lastPick;
  const remaining = pick
    ? Math.max(0, Math.ceil((pick.expiresAt - Date.now()) / 1000))
    : 0;
  const lit = state.online && pick && remaining > 0;
  const canPress = Boolean(lit && !pick.sent);
  connection.textContent = state.online
    ? "Controller online"
    : "Controller offline";
  connection.dataset.online = state.online;
  device.dataset.lit = Boolean(lit);
  quantity.textContent = lit ? String(pick.quantity).padStart(4, "0") : "----";
  sku.textContent = lit ? pick.sku : "Waiting for a pick command";
  pickStatus.textContent = !state.online
    ? "MQTT disconnected"
    : !lit
      ? lastPick?.state === "Confirmed"
        ? `Stock updated · ${lastPick.quantity} issued · ${lastPick.sku}`
        : lastPick?.state === "Waiting for outcome"
          ? "Waiting for warehouse outcome"
          : lastPick && lastPick.state !== "Lit"
            ? `Pick ${lastPick.state.toLowerCase()} · no stock issued`
            : "Waiting for a pick command"
      : (pick.sent
          ? "Waiting for the warehouse to clear the lamp"
          : "Ready for confirmation") +
        " · " +
        remaining +
        "s";
  for (const [index, complete] of [
    Boolean(lastPick),
    Boolean(lastPick),
    lastPick?.state === "Confirmed",
    lastPick?.state === "Confirmed",
  ].entries()) {
    timeline[index].dataset.done = complete;
  }
  buttons.confirm.disabled = buttons.fail.disabled = pending || !canPress;
  buttons.connect.disabled = pending || state.online;
  buttons.disconnect.disabled = pending || !state.online;
  buttons.replay.disabled = pending || !state.online || !state.canReplay;
  if (events.dataset.last === state.events[0]?.time) return;
  events.dataset.last = state.events[0]?.time || "";
  events.replaceChildren(
    ...state.events.map((event) => {
      const row = document.createElement("li");
      for (const [tag, value] of [
        ["time", time.format(new Date(event.time))],
        ["strong", event.message],
        ["span", event.detail],
      ]) {
        const valueElement = document.createElement(tag);
        valueElement.textContent = value;
        row.appendChild(valueElement);
      }
      return row;
    }),
  );
}

async function refresh() {
  if (pending) return;
  try {
    const response = await fetch("/state");
    if (!response.ok) throw Error("Could not reach the simulator");
    const state = await response.json();
    if (!pending) render(state);
  } catch {
    error("The simulator server is unavailable.");
  }
}

for (const [action, button] of Object.entries(buttons)) {
  button.addEventListener("click", async () => {
    if (pending) return;
    pending = true;
    error("");
    if (current) render(current);
    try {
      const result = await fetch("/action/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const resultData = await result.json();
      if (!result.ok) throw Error(resultData.error);
      pending = false;
      render(resultData);
    } catch (failure) {
      error(failure.message);
    } finally {
      pending = false;
      if (current) render(current);
      refresh();
    }
  });
}

refresh();
setInterval(refresh, 1000);
