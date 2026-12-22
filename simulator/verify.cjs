const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");

const warehouse = "http://127.0.0.1:4180/api/v1/";
const panel = "http://127.0.0.1:4181";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(read, predicate, label, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await sleep(350);
  }
  throw Error("Timed out waiting for " + label);
}
async function json(response, status) {
  const data = await response.json();
  assert.equal(
    response.status,
    status,
    data.message || data.error || response.url,
  );
  return data;
}

async function verify() {
  const config = JSON.parse(readFileSync(".local/picklab.json", "utf8"));
  const response = await fetch(warehouse + "auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      tenant: "PICKLAB",
      login: "picker",
      password: config.pickerPassword,
    }),
  });
  await json(response, 200);
  const cookie = response.headers.get("set-cookie").split(";", 1)[0];
  const state = () =>
    fetch(warehouse + "state", { headers: { cookie } }).then((r) =>
      json(r, 200),
    );
  const post = (route, body, status = 201) =>
    fetch(warehouse + route, {
      method: "POST",
      headers: {
        cookie,
        "Content-Type": "application/json",
        "Idempotency-Key": randomUUID(),
      },
      body: JSON.stringify(body),
    }).then((r) => json(r, status));
  const panelState = () => fetch(panel + "/state").then((r) => json(r, 200));
  const press = (action, status = 200) =>
    fetch(panel + "/action/" + action, {
      method: "POST",
      headers: { origin: panel, "Content-Type": "application/json" },
      body: "{}",
    }).then((r) => json(r, status));
  const count = (data) =>
    data.balances.find(
      (item) =>
        item.productId === config.productId && item.status === "Available",
    ).physical;
  const start = await state();
  const before = count(start);
  assert.equal(start.tenant.code, "PICKLAB");
  const newPick = async (note) => {
    const document = await post("requests", {
      employeeId: start.user.id,
      warehouseId: config.warehouseId,
      lines: [{ productId: config.productId, quantity: 1 }],
      note: "Simulator verification · " + note,
    });
    const allocation = document.line_document[0].allocation_line[0];
    const task = await post("light", {
      id: document.id,
      allocationId: allocation.id,
      quantity: 1,
    });
    const device = await waitFor(
      panelState,
      (value) => value.active?.commandId === task.id,
      "the lamp",
    );
    assert.equal(device.active.quantity, 1);
    return { task, document, allocation };
  };
  const whenState = (task, wanted, timeout) =>
    waitFor(
      state,
      (data) =>
        data.lights.some(
          (light) => light.id === task.id && light.state === wanted,
        ),
      "warehouse state " + wanted,
      timeout,
    );
  try {
    assert.equal((await panelState()).online, true);
    const stopped = await newPick("stop light");
    await post("stop-light", {
      id: stopped.document.id,
      allocationId: stopped.allocation.id,
    });
    assert.equal(count(await whenState(stopped.task, "Cancelled")), before);
    await waitFor(
      panelState,
      (data) =>
        !data.active &&
        data.events.some(
          (event) => event.message === "Warehouse cleared the lamp",
        ),
      "stop command to clear the lamp",
    );
    await post("cancel", { id: stopped.document.id });
    console.log(
      "Stopping an active pick cleared the lamp without deducting stock.",
    );

    const failed = await newPick("failure");
    await press("fail");
    assert.equal(count(await whenState(failed.task, "Failed")), before);
    await waitFor(panelState, (data) => !data.active, "clear after failure");
    await post("cancel", { id: failed.document.id });
    console.log("Failed pick cleared with no deduction.");

    const picked = await newPick("successful confirmation");
    await press("confirm");
    let confirmed = await whenState(picked.task, "Confirmed");
    assert.equal(count(confirmed), before - 1);
    assert.equal(
      confirmed.documents.find((doc) => doc.id === picked.document.id)
        .line_document[0].allocation_line[0].issued,
      1,
    );
    await waitFor(
      panelState,
      (data) => !data.active,
      "clear after confirmation",
    );
    await press("replay");
    await sleep(600);
    assert.equal(count(await state()), before - 1);
    console.log(
      "Confirmed issue reduced stock by one. Duplicate acknowledgement did not deduct again.",
    );

    const disconnected = await newPick("disconnect and timeout");
    assert.equal((await press("disconnect")).online, false);
    await press("confirm", 409);
    assert.equal(count(await state()), before - 1);
    if (process.argv.includes("--timeout")) {
      const expired = await whenState(disconnected.task, "Expired", 70000);
      assert.equal(count(expired), before - 1);
      await post(
        "light",
        {
          id: disconnected.document.id,
          allocationId: disconnected.allocation.id,
          quantity: 1,
        },
        409,
      );
      console.log(
        "Command expired while offline without changing stock. A new light command was refused.",
      );
    }
    await post("cancel", { id: disconnected.document.id });
    await press("connect");
    await waitFor(panelState, (data) => data.online, "reconnect");
    console.log("Virtual controller reconnected.");
  } finally {
    await post("auth/logout", {}, 200);
  }
}

verify().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
