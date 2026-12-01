import { writeFileSync } from "node:fs";
import { cssStylesheet } from "../dist/index.js";
writeFileSync(new URL("../dist/tokens.css", import.meta.url), cssStylesheet());
console.log("emitted dist/tokens.css");
