const aedes = require("aedes");
const { createServer: tcp } = require("node:net");
const { createServer: http } = require("node:http");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { VirtualController } = require("./device.cjs");

async function startBench(device) {
  const broker = aedes();
  const warehousePassword = randomBytes(24).toString("hex");
  const brokerPassword = randomBytes(24).toString("hex");
  broker.authenticate = (client, username, password, done) => {
    const valid =
      (username === "warehouse" &&
        password?.toString() === warehousePassword) ||
      (username === device.id && password?.toString() === brokerPassword);
    if (valid) client.user = username;
    done(null, valid);
  };
  broker.authorizeSubscribe = (client, sub, done) => {
    const permitted =
      client.user === "warehouse"
        ? sub.topic === "swos/+/event"
        : [
            `swos/${device.id}/command`,
            `swos/${device.id}/clear`,
            `swos/${device.id}/outcome`,
          ].includes(sub.topic);
    done(null, permitted ? sub : null);
  };
  broker.authorizePublish = (client, packet, done) => {
    const permitted =
      client.user === "warehouse"
        ? [
            `swos/${device.id}/command`,
            `swos/${device.id}/clear`,
            `swos/${device.id}/outcome`,
          ].includes(packet.topic)
        : client.user === device.id &&
          packet.topic === `swos/${device.id}/event`;
    done(permitted && !packet.retain ? null : Error("Not allowed"));
  };
  const brokerServer = tcp(broker.handle).listen(0, "127.0.0.1");
  await once(brokerServer, "listening");
  const url = "mqtt://127.0.0.1:" + brokerServer.address().port;
  const controller = new VirtualController({ ...device, url, brokerPassword });
  return {
    controller,
    url,
    warehousePassword,
    async close() {
      await controller.close();
      await new Promise((resolve) => broker.close(resolve));
      brokerServer.close();
    },
  };
}

async function startPanel(controller, port = 4181) {
  const assets = new Map([
    ["/", ["panel.html", "text/html; charset=utf-8"]],
    ["/panel.css", ["panel.css", "text/css; charset=utf-8"]],
    ["/panel.js", ["panel.js", "text/javascript; charset=utf-8"]],
  ]);
  const actions = {
    connect: () => controller.open(),
    disconnect: () => controller.close(),
    confirm: () => controller.press(true),
    fail: () => controller.press(false),
    replay: () => controller.replay(),
  };
  let busy = false;
  const panel = http(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    const send = (data, status = 200) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(data));
    };
    const host = request.headers.host;
    if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host))
      return send({ error: "Local access only" }, 403);
    if (request.method === "GET" && assets.has(request.url)) {
      const [name, type] = assets.get(request.url);
      response.setHeader("Content-Type", type);
      response.end(readFileSync(path.join(__dirname, name)));
      return;
    }
    if (request.method === "GET" && request.url === "/state")
      return send(controller.state());
    if (request.method === "POST" && request.url?.startsWith("/action/")) {
      if (
        request.headers.origin !== "http://" + host ||
        request.headers["content-type"] !== "application/json"
      ) {
        return send({ error: "Use the local simulator panel" }, 403);
      }
      const name = request.url.slice("/action/".length);
      if (!Object.hasOwn(actions, name))
        return send({ error: "Unknown action" }, 404);
      if (busy)
        return send({ error: "Another controller action is running" }, 409);
      busy = true;
      try {
        await actions[name]();
        return send(controller.state());
      } catch (error) {
        return send({ error: error.message }, 409);
      } finally {
        busy = false;
      }
    }
    send({ error: "Not found" }, 404);
  });
  panel.listen(port, "127.0.0.1");
  await once(panel, "listening");
  return panel;
}

module.exports = { startBench, startPanel };
