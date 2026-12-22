import { createApp } from "./app";
import { startDeliveries } from "./erp";
import { startLights } from "./lights";
import { expire } from "./materials";
async function main() {
  startLights();
  startDeliveries();
  setInterval(
    () => expire().catch(() => console.warn("Expiry poll failed")),
    30000,
  ).unref();
  const app = await createApp();
  await app.listen(
    Number(process.env.PORT || 4170),
    process.env.HOST || "127.0.0.1",
  );
  console.log("Smart Warehouse OS listening on", await app.getUrl());
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
