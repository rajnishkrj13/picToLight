const { connectAsync } = require("mqtt");

class VirtualController {
  constructor(config) {
    this.config = config;
    this.events = [];
    this.seen = new Map();
    this.online = false;
    this.active = null;
    this.lastAck = null;
    this.lastPick = null;
  }

  log(message, detail = "") {
    this.events.unshift({ time: new Date().toISOString(), message, detail });
    this.events = this.events.slice(0, 60);
  }

  state() {
    return {
      online: this.online,
      active: this.active,
      lastPick: this.lastPick,
      canReplay: Boolean(this.lastAck),
      events: this.events,
      deviceId: this.config.id,
    };
  }

  async open() {
    if (this.client) return;
    const { url, id, brokerPassword } = this.config;
    const client = await connectAsync(url, {
      username: id,
      password: brokerPassword,
      reconnectPeriod: 0,
      connectTimeout: 3000,
    });
    this.client = client;
    client.on("error", () => this.log("MQTT connection error"));
    client.on("close", () => {
      if (this.client !== client) return;
      this.client = null;
      this.resetConnection();
      this.log("Controller disconnected");
    });
    client.on("message", (topic, message) =>
      this.receive(topic, message.toString("utf8")),
    );
    try {
      await client.subscribeAsync(
        [`swos/${id}/command`, `swos/${id}/clear`, `swos/${id}/outcome`],
        {
          qos: 1,
        },
      );
      this.online = true;
      this.log("Controller connected");
      await this.heartbeat();
      this.timer = setInterval(() => {
        this.heartbeat().catch(() => this.log("Heartbeat delivery failed"));
      }, 10000);
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  resetConnection() {
    clearInterval(this.timer);
    clearTimeout(this.deadline);
    this.active = null;
    this.online = false;
  }

  async close() {
    const client = this.client;
    this.client = null;
    this.resetConnection();
    if (client) {
      await client.endAsync(true);
      this.log("Controller disconnected");
    }
  }

  async heartbeat() {
    return this.publish({
      kind: "heartbeat",
      firmware: "SWOS Virtual Controller 1.0",
    });
  }

  async publish(packet) {
    if (!this.client?.connected || !this.online)
      throw Error("Controller is offline");
    const { id, eventSecret } = this.config;
    await this.client.publishAsync(
      `swos/${id}/event`,
      JSON.stringify({ ...packet, secret: eventSecret }),
      { qos: 1 },
    );
  }

  receive(topic, raw) {
    if (topic === `swos/${this.config.id}/outcome`) {
      try {
        const outcome = JSON.parse(raw);
        if (
          this.lastPick?.commandId !== outcome.id ||
          this.lastPick.state === outcome.state ||
          !["Confirmed", "Failed", "Expired", "Cancelled"].includes(
            outcome.state,
          )
        )
          return;
        this.lastPick = {
          ...this.lastPick,
          state: outcome.state,
          error: outcome.error || "",
        };
        this.seen.set(outcome.id, Date.now());
        if (this.active?.commandId === outcome.id) {
          this.active = null;
          clearTimeout(this.deadline);
        }
        this.log(
          outcome.state === "Confirmed"
            ? "Stock updated by warehouse"
            : "Warehouse marked pick " + outcome.state.toLowerCase(),
          this.lastPick.sku,
        );
      } catch {
        this.log("Invalid outcome ignored");
      }
      return;
    }
    if (topic === `swos/${this.config.id}/clear`) {
      if (this.active?.commandId !== raw) return;
      this.seen.set(raw, Date.now());
      this.log("Warehouse cleared the lamp", this.active.sku);
      this.active = null;
      clearTimeout(this.deadline);
      return;
    }
    try {
      const data = JSON.parse(raw);
      if (
        typeof data.commandId !== "string" ||
        typeof data.sku !== "string" ||
        !Number.isInteger(data.quantity) ||
        data.quantity < 1 ||
        data.quantity > 9999 ||
        !Number.isFinite(data.ttl) ||
        data.ttl <= 0 ||
        data.ttl > 60000 ||
        typeof data.binId !== "string" ||
        typeof data.productId !== "string"
      )
        return;
      for (const [key, when] of this.seen)
        if (Date.now() - when > 120000) this.seen.delete(key);
      if (this.seen.has(data.commandId) || this.active) return;
      this.active = { ...data, expiresAt: Date.now() + data.ttl, sent: false };
      this.lastPick = {
        commandId: data.commandId,
        sku: data.sku,
        quantity: data.quantity,
        state: "Lit",
      };
      this.log("Lamp on", data.sku + " · Qty " + data.quantity);
      this.publish({ kind: "lit", commandId: data.commandId }).catch(() =>
        this.log("Lamp signal could not be sent"),
      );
      this.deadline = setTimeout(() => {
        if (this.active?.commandId !== data.commandId) return;
        this.seen.set(data.commandId, Date.now());
        this.active = null;
        this.lastPick = { ...this.lastPick, state: "Waiting for outcome" };
        this.log("Lamp timed out", "No warehouse clear signal");
      }, data.ttl);
    } catch {
      this.log("Invalid command ignored");
    }
  }

  async press(ok) {
    if (
      !this.online ||
      !this.active ||
      this.active.sent ||
      this.active.expiresAt <= Date.now()
    ) {
      throw Error("There is no active pick awaiting a button press");
    }
    const pick = this.active;
    const { commandId, binId, productId, quantity } = pick;
    const packet = { kind: "ack", commandId, binId, productId, quantity, ok };
    pick.sent = true;
    try {
      await this.publish(packet);
      this.lastAck = packet;
      if (this.lastPick?.state === "Lit")
        this.lastPick = { ...this.lastPick, state: "Waiting for outcome" };
      this.log(ok ? "Confirm button pressed" : "Failure reported", pick.sku);
    } catch (error) {
      pick.sent = false;
      throw error;
    }
  }

  async replay() {
    if (!this.lastAck) throw Error("No previous acknowledgement to resend");
    await this.publish(this.lastAck);
    this.log(
      "Previous acknowledgement resent",
      "Check that stock was deducted only once",
    );
  }
}

module.exports = { VirtualController };
