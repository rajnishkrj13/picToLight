import { test, after, before } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import { createApp } from "../server/app";
import { db, passwordHash } from "../server/core";
import { randomUUID } from "node:crypto";
let app: any,
  api: any,
  other: any,
  employee: any,
  wh: any,
  wh2: any,
  person: any,
  tenantId: string;
const password = randomUUID();
const prefix = "/api/v1/";
const post = async (
  action: string,
  body: any,
  client = api,
  status = 201,
  key = randomUUID(),
) => {
  const res = await client
    .post(prefix + action)
    .set("Idempotency-Key", key)
    .send(body);
  assert.equal(res.status, status, action + ": " + JSON.stringify(res.body));
  return res.body;
};
const state = async (client = api) =>
  (await client.get(prefix + "state").expect(200)).body;
async function signIn(tenant: string, login = "admin") {
  const client = request.agent(app.getHttpServer());
  await post("auth/login", { tenant, login, password }, client, 200);
  return client;
}
const workspace = "T" + randomUUID().slice(0, 8).toUpperCase();
before(async () => {
  if (process.env.NODE_ENV === "production")
    throw Error("Tests require a development database");
  app = await createApp();
  for (const code of [workspace, workspace + "X"]) {
    const tenant = await db.tenant.create({
      data: {
        name: "Test",
        code,
        user_tenant: {
          create: {
            login: "admin",
            name: "Admin",
            role: "Admin",
            hash: await passwordHash(password),
          },
        },
      },
    });
    if (code === workspace) tenantId = tenant.id;
  }
  api = await signIn(workspace);
  other = await signIn(workspace + "X");
});
after(async () => {
  await app?.close();
  await db.$disconnect();
});
test("Foundation | login, tenant isolation, role, scope, audit, replay", async () => {
  await request(app.getHttpServer())
    .get(prefix + "state")
    .expect(401);
  const key = randomUUID();
  const data = { code: "AC", name: "Acme" };
  const company = await post("companies", data, api, 201, key);
  assert.equal((await post("companies", data, api, 201, key)).id, company.id);
  await post("companies", { ...data, code: "B" }, api, 409, key);
  assert.equal((await state(other)).companies.length, 0);
  await post("branches", { ...data, companyId: company.id }, other, 404);
  for (const code of ["A", "B"]) {
    const branch = await post("branches", {
      code,
      name: code,
      companyId: company.id,
    });
    const w = await post("warehouses", {
      code,
      name: code,
      branchId: branch.id,
    });
    if (code === "A") wh = w;
    else wh2 = w;
  }
  person = await post("users", {
    login: "sam",
    name: "Sam",
    password,
    role: "Employee",
    sites: [wh.id],
  });
  employee = await signIn(workspace, "sam");
  await post("companies", data, employee, 403);
  const view = await state(employee);
  assert.equal(view.warehouses.length, 1);
  assert.equal(view.branches.length, 1);
  assert.equal(view.audit.length, 0);
  assert(!JSON.stringify(await state()).includes(password));
  assert.equal(
    (await state()).audit.filter((a: any) => a.action === "companies").length,
    1,
  );
});
let bin: any, dest: any, local: any, item: any, category: any, drill: any;
test("Masters | codes, QR lookup, restrictions and atomic import", async () => {
  category = await post("categories", { name: "Hardware" });
  const product = { name: "M8 hex bolt", categoryId: category.id, unit: "pcs" };
  item = await post("products", product);
  assert(item.sku);
  await post("products", { ...product, sku: item.sku }, api, 400);
  await post(
    "import",
    {
      products: [
        { ...product, sku: "UNIQUE" },
        { ...product, sku: item.sku },
      ],
    },
    api,
    400,
  );
  assert.equal((await state()).products.length, 1);
  drill = await post("products", {
    ...product,
    name: "Drill",
    kind: "Reusable",
    tracking: "SERIAL",
  });
  const location = { warehouseId: wh.id, code: "A1", zone: "A", capacity: 500 };
  bin = await post("bins", location);
  local = await post("bins", { ...location, code: "A2" });
  dest = await post("bins", { ...location, warehouseId: wh2.id });
  for (const value of [bin.id, item.id, item.barcode])
    await employee.get(prefix + "scan/" + value).expect(200);
  await employee.get(prefix + "scan/" + dest.id).expect(404);
  await other.get(prefix + "scan/" + bin.id).expect(404);
});
let stock: any;
const findBalance = async (id: string) =>
  (await state()).balances.find((b: any) => b.id === id);
const getDoc = async (id: string) =>
  (await state()).documents.find((d: any) => d.id === id);
const reconcile = async () =>
  assert.deepEqual(
    (await api.get(prefix + "reconcile").expect(200)).body.discrepancies,
    [],
  );
test("Inventory | serialized lot, stock race, release, branch transit, partial receipt, count", async () => {
  const open = { binId: bin.id, productId: item.id, quantity: 30 };
  await post("opening", open, employee, 403);
  await post("opening", { ...open, productId: drill.id }, api, 400);
  await post("opening", {
    ...open,
    productId: drill.id,
    serial: "D01",
    quantity: 1,
  });
  await post(
    "opening",
    {
      ...open,
      productId: drill.id,
      serial: "D01",
      quantity: 1,
      binId: local.id,
    },
    api,
    409,
  );
  stock = (await post("opening", open)).balanceId;
  await post(
    "adjust",
    { balanceId: stock, delta: -31, reason: "Shrink" },
    api,
    409,
  );
  const x = { balanceId: stock, targetId: dest.id, quantity: 20 };
  const docs = await Promise.all([post("transfers", x), post("transfers", x)]);
  const results = await Promise.all(
    docs.map(({ id }) =>
      api
        .post(prefix + "approve-transfer")
        .set("Idempotency-Key", randomUUID())
        .send({ id }),
    ),
  );
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const id = docs[results.findIndex((r) => r.status === 201)].id;
  assert.equal((await findBalance(stock)).reserved, 20);
  await post("cancel", { id });
  assert.equal((await findBalance(stock)).reserved, 0);
  const a = await post("transfers", { ...x, quantity: 10 });
  await post("approve-transfer", { id: a.id });
  await post("send-transfer", { id: a.id });
  assert.equal((await findBalance(stock)).physical, 20);
  await post("receive-transfer", { id: a.id, quantity: 4 });
  assert.equal(
    (await state()).balances.find((b: any) => b.status === "Transit").physical,
    6,
  );
  await post("receive-transfer", { id: a.id, quantity: 6 });
  assert.equal(
    (await state()).balances.find((b: any) => b.binId === dest.id).physical,
    10,
  );
  const count = await post("counts", {
    balanceId: stock,
    quantity: 20,
    reason: "Cycle check",
  });
  await post("confirm-count", { id: count.id });
  await reconcile();
});
let customer: any;
test("Inbound | gate entry, partial GRN, shortage, reject, staged and released stock", async () => {
  const supplier = await post("parties", {
    name: "Forge Works",
    kind: "Supplier",
  });
  customer = await post("parties", { name: "City Workshop", kind: "Customer" });
  const d = await post("purchases", {
    warehouseId: wh.id,
    partyId: supplier.id,
    lines: [{ productId: item.id, quantity: 14 }],
  });
  const id = d.id,
    lineId = d.line_document[0].id;
  await post("arrival", { id, vehicle: "MH 1234", invoice: "INV-1" });
  const receipt = { id, lineId, quantity: 6, binId: local.id };
  await post("receive", { ...receipt, finish: false });
  const grn = await post("receive", { ...receipt, finish: true });
  assert.equal(grn.variance, -2);
  assert.equal(
    (await findBalance(grn.movement.balanceId)).status,
    "Inspection",
  );
  await post("inspect", { id, lineId, accepted: 10, rejected: 2 });
  await post(
    "putaway",
    { id, lineId, quantity: 11, binId: local.id },
    api,
    400,
  );
  await post("putaway", { id, lineId, quantity: 10, binId: local.id });
  assert.equal((await getDoc(id)).status, "Completed");
  assert.equal(
    (await state()).balances.find((b: any) => b.status === "Rejected").physical,
    2,
  );
  await reconcile();
});
test("Outbound | FEFO, scan, pack, dispatch, quarantine returns and restock", async () => {
  const p = await post("products", {
    name: "Resin",
    categoryId: category.id,
    unit: "kg",
    tracking: "BATCH",
    policy: "FEFO",
  });
  const input = { binId: local.id, productId: p.id, quantity: 10 };
  await post("opening", { ...input, batch: "L1", expiry: "2099-08-01" });
  const b = await post("opening", {
    ...input,
    batch: "L2",
    expiry: "2099-02-01",
  });
  const { id, line_document } = await post("sales", {
    warehouseId: wh.id,
    partyId: customer.id,
    lines: [{ productId: p.id, quantity: 3 }],
  });
  const a = line_document[0].allocation_line[0];
  assert.equal(a.balanceId, b.balanceId);
  await post("dispatch", { id, tracking: "T1" }, api, 409);
  const pick = {
    id,
    allocationId: a.id,
    bin: local.id,
    product: b.balanceId,
    quantity: 3,
  };
  await post("pick", { ...pick, product: p.id }, api, 400);
  await post("pick", pick);
  await post("pack", { id, carton: "C1", quantity: 3 });
  assert.equal((await findBalance(a.balanceId)).physical, 10);
  await post("dispatch", { id, tracking: "T1" });
  assert.equal((await findBalance(a.balanceId)).physical, 7);
  const r = await post("return", {
    id,
    allocationId: a.id,
    product: b.balanceId,
    quantity: 1,
    binId: local.id,
  });
  assert.equal((await findBalance(a.balanceId)).physical, 7);
  await post("inspect-return", {
    id,
    movementId: r.id,
    condition: "Good",
    binId: local.id,
  });
  assert.equal((await findBalance(a.balanceId)).physical, 8);
  await reconcile();
});
import { expire } from "../server/materials";
async function reserveForSam(n = 5, p = item, approved = n) {
  const req = {
    employeeId: person.id,
    warehouseId: wh.id,
    note: "Assembly",
    due: "2099-01-01",
    lines: [{ productId: p.id, quantity: n }],
  };
  const d = await post("requests", req, employee);
  const data = {
    id: d.id,
    lines: [
      {
        lineId: d.line_document[0].id,
        quantity: approved,
        ...(p === item && { balanceId: stock }),
      },
    ],
  };
  await post("approve", data, employee, 403);
  await post("approve", data);
  const doc = await getDoc(d.id);
  return {
    id: d.id,
    allocationId: doc.line_document[0].allocation_line[0].id,
    quantity: approved,
  };
}
test("Material | 20 bolts, approve 5, QR, partial, retry, release, expiry", async () => {
  const input = await reserveForSam();
  const before = await findBalance(stock);
  assert.equal(before.physical, 20);
  assert.equal(before.reserved, 5);
  await post("issue", { ...input, method: "Manual" }, employee, 403);
  const qr = { ...input, method: "QR", product: item.barcode, bin: bin.id };
  await post("issue", { ...qr, bin: local.id }, employee, 400);
  await post("issue", { ...qr, quantity: 6 }, employee, 400);
  const key = randomUUID();
  const r = await post("issue", qr, employee, 201, key);
  assert.equal(
    (await post("issue", qr, employee, 201, key)).movement.id,
    r.movement.id,
  );
  assert.equal((await findBalance(stock)).physical, 15);
  assert.equal((await findBalance(stock)).reserved, 0);
  const partial = await reserveForSam(6, item, 4);
  await post("issue", { ...partial, method: "Manual", quantity: 2 });
  assert.equal((await getDoc(partial.id)).status, "Partial");
  await post("cancel", { id: partial.id }, employee);
  assert.equal((await findBalance(stock)).reserved, 0);
  const late = await reserveForSam();
  await db.document.update({
    where: { id: late.id },
    data: { expires: new Date(0) },
  });
  await post("issue", { ...late, method: "Manual" }, api, 409);
  await expire();
  assert.equal((await findBalance(stock)).reserved, 0);
  await reconcile();
});
test("Reusable drill | custody through inspection", async () => {
  const data = await reserveForSam(1, drill);
  const r = await post("issue", { ...data, method: "Manual" });
  const custody = async () =>
    (await getDoc(data.id)).line_document[0].allocation_line[0]
      .custody_allocation[0];
  assert.equal((await custody()).condition, "Issued");
  const ret = await post(
    "return",
    { ...data, product: r.movement.balanceId, binId: bin.id },
    employee,
  );
  assert.equal((await custody()).returnedAt, null);
  await post("inspect-return", {
    id: data.id,
    movementId: ret.id,
    binId: bin.id,
    condition: "Damaged",
  });
  assert.equal((await custody()).condition, "Damaged");
  assert.equal((await findBalance(r.movement.balanceId)).physical, 0);
  await reconcile();
});
import { lightTick, onPacket } from "../server/lights";
import { createServer } from "node:net";
import { connectAsync } from "mqtt";
import { once } from "node:events";
test("Light | offline, failed ack, MQTT round trip, replay and mismatched evidence", async () => {
  const secret = randomUUID();
  const dev = await post("devices", { binId: bin.id, secret, name: "Tray" });
  const req = await reserveForSam(2);
  await post("light", req, employee, 409);
  const initial = (await findBalance(stock)).physical;
  await onPacket(dev.id, { kind: "heartbeat", secret, firmware: "v1" });
  await post("light", { ...req, quantity: 10000 }, employee, 400);
  const first = await post("light", req, employee);
  const lit = { kind: "lit", secret, commandId: first.id };
  await onPacket(dev.id, lit);
  const lamp = (await state(employee)).lights.find(
    (r: any) => r.id === first.id,
  );
  assert(lamp.litAt);
  assert.equal(lamp.state, "Pending");
  await onPacket(dev.id, lit);
  assert.equal(
    (await state(employee)).lights.find((r: any) => r.id === first.id).litAt,
    lamp.litAt,
  );
  await post(
    "short-pick",
    { id: req.id, allocationId: req.allocationId, reason: "Tray short" },
    employee,
    409,
  );
  const spare = await post("products", {
    categoryId: category.id,
    name: "Spare nut",
    unit: "pcs",
  });
  await post("opening", { binId: local.id, productId: spare.id, quantity: 1 });
  const otherDevice = await post("devices", {
    binId: local.id,
    secret,
    name: "Tray 2",
  });
  await onPacket(otherDevice.id, { kind: "heartbeat", secret, firmware: "v1" });
  const next = await reserveForSam(1, spare);
  const secondSession = await signIn(workspace, "sam");
  await post("light", next, secondSession, 409);
  const failed = {
    kind: "ack",
    secret,
    quantity: 2,
    commandId: first.id,
    binId: bin.id,
    productId: item.id,
    ok: false,
  };
  await onPacket(dev.id, failed);
  await assert.rejects(onPacket(dev.id, { ...failed, ok: true }));
  assert.equal((await findBalance(stock)).physical, initial);
  const second = await post("light", req, employee);
  await assert.rejects(
    onPacket(dev.id, {
      ...failed,
      commandId: second.id,
      ok: true,
      quantity: 3,
    }),
  );
  const broker = require("aedes")(),
    server = createServer(broker.handle);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "mqtt://127.0.0.1:" + (server.address() as any).port;
  const receiver = await connectAsync(url),
    sender = await connectAsync(url);
  try {
    await receiver.subscribeAsync("swos/" + dev.id + "/command");
    await sender.subscribeAsync("swos/" + dev.id + "/event");
    const command = once(receiver, "message");
    await lightTick((topic, data) => sender.publish(topic, data));
    const [, body] = await command;
    const { sku, ttl, ...payload } = JSON.parse(body.toString());
    const event = once(sender, "message");
    await receiver.publishAsync(
      "swos/" + dev.id + "/event",
      JSON.stringify({ ...payload, kind: "ack", secret, ok: true }),
    );
    const ack = JSON.parse((await event)[1].toString());
    await onPacket(dev.id, ack);
    await onPacket(dev.id, ack);
    assert.equal((await findBalance(stock)).physical, initial - 2);
    await post("light", next, secondSession);
    await post("cancel", { id: next.id }, secondSession);
    await reconcile();
  } finally {
    await receiver.endAsync();
    await sender.endAsync();
    server.close();
    broker.close();
  }
});
import { createServer as http } from "node:http";
import { deliver, checkReceipt, tallyEnvelope } from "../server/erp";
test("ERP | downtime, identical retries, receiver references and reconciliation", async () => {
  const records = new Map();
  let error = true;
  const server = http((req, res) => {
    const id = req.headers["idempotency-key"];
    if (req.method === "POST") {
      if (!records.has(id)) records.set(id, "R" + records.size);
      if (error) {
        res.writeHead(503).end();
        return;
      }
    }
    res.end(JSON.stringify({ id, reference: records.get(id) }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    process.env.ERP_PROFILES = JSON.stringify({
      test: {
        driver: "REST",
        tenant: workspace,
        url: "http://127.0.0.1:" + (server.address() as any).port,
        token: "test",
      },
    });
    const body = { profile: "test", name: "ERP", mapping: { company: "AC" } };
    await post("connections", body, other, 400);
    await post("connections", body);
    await post("products", {
      categoryId: category.id,
      name: "Wire",
      unit: "m",
    });
    await post("adjust", { balanceId: stock, delta: 1, reason: "Recount" });
    const deliveries = (await state()).deliveries;
    assert.equal(deliveries.length, 2);
    for (const d of deliveries) await deliver(d.id);
    assert.equal((await state()).deliveries[0].state, "Retry");
    error = false;
    for (const { id } of deliveries) {
      await post("retry", { id });
      await Promise.all([deliver(id), deliver(id)]);
      assert(await checkReceipt(id));
      await post("retry", { id }, api, 409);
    }
    assert.equal(records.size, 2);
    assert(tallyEnvelope({ name: "a&b" }, "A<B").includes("A&lt;B"));
    await reconcile();
  } finally {
    server.close();
  }
});
import { TOTP, Secret } from "otpauth";
test("Corrections, subscription limits, second factor and replay rejection", async () => {
  const m = await post("adjust", {
    balanceId: stock,
    delta: 2,
    reason: "Overstatement",
  });
  const reversal = { movementId: m.id, reason: "Incorrect count" };
  await post("reverse", reversal);
  await post("reverse", reversal, api, 409);
  await reconcile();
  process.env.WORKSPACE_PLANS = JSON.stringify({
    [workspace]: { warehouses: 2, modules: ["catalog"] },
  });
  await post(
    "warehouses",
    { branchId: wh.branchId, name: "Third", code: "C" },
    api,
    403,
  );
  await post(
    "adjust",
    { balanceId: stock, delta: 1, reason: "Check entitlement" },
    api,
    403,
  );
  delete process.env.WORKSPACE_PLANS;
  const secret = new Secret();
  process.env.MFA_SECRETS = JSON.stringify({
    [workspace + "/admin"]: secret.base32,
  });
  const login = { tenant: workspace, login: "admin", password };
  await post("auth/login", login, api, 401);
  const otp = new TOTP({ secret }).generate();
  await post("auth/login", { ...login, otp }, api, 200);
  await post("auth/login", { ...login, otp }, api, 409);
  delete process.env.MFA_SECRETS;
});
test("Parallel scans and multi-scope reads stay consistent", async () => {
  const scans = await Promise.all(
    Array.from({ length: 40 }, () => employee.get(prefix + "scan/" + item.id)),
  );
  assert(scans.every((v) => v.status === 200 && v.body.record.id === item.id));
  const user = await post("users", {
    login: "limited",
    name: "Inventory user",
    password,
    role: "Inventory",
    sites: [wh.id],
  });
  const limited = await signIn(workspace, "limited");
  await post(
    "opening",
    { binId: dest.id, productId: item.id, quantity: 1 },
    limited,
    403,
  );
  await post(
    "transfers",
    { balanceId: stock, targetId: dest.id, quantity: 1 },
    limited,
    403,
  );
  await post("access", {
    userId: user.id,
    role: "Auditor",
    sites: [wh.id],
    active: true,
  });
  await limited.get(prefix + "state").expect(401);
  await reconcile();
});

test("Platform | cross-workspace boundary, workspace provisioning, feature enforcement and revocation", async () => {
  const platform = request.agent(app.getHttpServer());
  const login = "owner-" + randomUUID();
  await db.platformOperator.create({
    data: { login, hash: await passwordHash(password) },
  });
  await api.get(prefix + "platform/workspaces").expect(401);
  await post("platform/login", { login: "admin", password }, platform, 401);
  await post("platform/login", { login, password }, platform, 200);
  await platform.get(prefix + "state").expect(401);
  const code = workspace + "P";
  const tenant = await post(
    "platform/workspaces",
    {
      code,
      name: "Platform acceptance company",
      adminLogin: "admin",
      adminPassword: password,
      policy: { status: "active", modules: ["catalog"], warehouses: 1 },
    },
    platform,
  );
  const tenantAdmin = await signIn(code);
  const view = await state(tenantAdmin);
  assert.equal(view.companies.length, 1);
  assert.equal(view.products.length, 0);
  const category = await post(
    "categories",
    { name: "Demo category" },
    tenantAdmin,
  );
  await post(
    "products",
    { name: "PKG", unit: "pcs", categoryId: category.id },
    tenantAdmin,
  );
  await post(
    "opening",
    { binId: randomUUID(), productId: randomUUID(), quantity: 1 },
    tenantAdmin,
    403,
  );
  const b = await post(
    "branches",
    { code: "HQ", name: "HQ", companyId: view.companies[0].id },
    tenantAdmin,
  );
  await post(
    "warehouses",
    { code: "W1", name: "W1", branchId: b.id },
    tenantAdmin,
  );
  await post(
    "warehouses",
    { code: "W2", name: "W2", branchId: b.id },
    tenantAdmin,
    403,
  );
  const list = await platform.get(prefix + "platform/workspaces").expect(200);
  assert(list.body.workspaces.some((row: any) => row.code === workspace));
  assert(list.body.workspaces.some((row: any) => row.code === code));
  assert(!JSON.stringify(list.body).includes(password));
  await post(
    "platform/workspaces/" + tenant.id + "/policy",
    { status: "suspended" },
    platform,
  );
  await tenantAdmin.get(prefix + "state").expect(401);
  await post(
    "auth/login",
    { tenant: code, login: "admin", password },
    tenantAdmin,
    403,
  );
  await post(
    "platform/workspaces/" + tenant.id + "/policy",
    { status: "active", modules: ["inventory"] },
    platform,
  );
  const restored = await signIn(code);
  await post("categories", { name: "Blocked" }, restored, 403);
  assert.equal((await state()).tenant.code, workspace);
  await post("platform/logout", {}, platform, 200);
  await platform.get(prefix + "platform/workspaces").expect(401);
});

test("Subscriptions | configure a plan, assign a trial, renew and reject a duplicate renewal", async () => {
  const platform = request.agent(app.getHttpServer());
  const login = "subscriptions-" + randomUUID();
  await db.platformOperator.create({
    data: { login, hash: await passwordHash(password) },
  });
  await post("platform/login", { login, password }, platform, 200);
  const seeded = await platform.get(prefix + "platform/workspaces").expect(200);
  assert(
    seeded.body.subscriptionPlans.some((row: any) => row.code === "STARTER"),
  );
  await post("platform/subscription-plans", {}, api, 401);
  const subscription = await post(
    "platform/subscription-plans",
    {
      code: "PLAN-" + randomUUID().slice(0, 8),
      name: "Test subscription",
      durationDays: 30,
      trialDays: 7,
      available: true,
      entitlements: { modules: ["catalog"], users: 2, warehouses: 1 },
      price: { currency: "USD", minorUnits: 2900 },
    },
    platform,
  );
  const tenant = await post(
    "platform/workspaces",
    {
      code: workspace + "S",
      name: "Subscription acceptance workspace",
      adminLogin: "admin",
      adminPassword: password,
      policy: { status: "active" },
    },
    platform,
  );
  const path = "platform/workspaces/" + tenant.id + "/subscription";
  const assigned = await post(
    path,
    {
      action: "assign",
      planId: subscription.id,
      trial: true,
      expectedExpiry: null,
    },
    platform,
  );
  assert.equal(assigned.policy.status, "trial");
  assert.equal(assigned.policy.users, 2);
  const subscriptionAdmin = await signIn(tenant.code);
  assert.equal((await state(subscriptionAdmin)).tenant.plan.warehouses, 1);
  await post(
    "platform/subscription-plans/" + subscription.id,
    {
      name: "Updated plan",
      durationDays: 45,
      trialDays: 7,
      available: true,
      entitlements: { modules: ["inventory"], users: 8 },
    },
    platform,
  );
  assert.equal((await state(subscriptionAdmin)).tenant.plan.users, 2);
  const renewal = { action: "renew", expectedExpiry: assigned.policy.expires };
  const renewed = await post(path, renewal, platform);
  assert.equal(renewed.policy.status, "active");
  assert.equal(renewed.policy.users, 2);
  assert.equal(
    Date.parse(renewed.policy.expires) - Date.parse(assigned.policy.expires),
    45 * 86400000,
  );
  await post(path, renewal, platform, 409);
  await post(
    "platform/workspaces/" + tenant.id + "/policy",
    {
      ...renewed.policy,
      status: "suspended",
    },
    platform,
  );
  const suspended = await post(
    path,
    { action: "renew", expectedExpiry: renewed.policy.expires },
    platform,
  );
  assert.equal(suspended.policy.status, "suspended");
  await subscriptionAdmin.get(prefix + "state").expect(401);
});
