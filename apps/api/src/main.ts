import { Logger } from "@nestjs/common";
import { createApp } from "./bootstrap";
import { loadConfig } from "./config";

async function main() {
  const config = loadConfig();
  const app = await createApp();
  await app.listen(config.PORT, "0.0.0.0");
  new Logger("API").log(`FORMA API listening on :${config.PORT}`);
}

void main();
