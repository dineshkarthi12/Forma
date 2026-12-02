// Renders the app icon (build/icon.png, 1024²) from the brand mark in @forma/design-system.
// electron-builder derives .ico / .icns from it. Run: node scripts/make-icon.mjs
import { brand } from "@forma/design-system";
import sharp from "sharp";
import { fileURLToPath } from "node:url";

const m = brand.mark;
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="u" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${m.gradientFrom}"/><stop offset="100%" stop-color="${m.gradientTo}"/></linearGradient>
    <linearGradient id="l" x1="1" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${m.gradientFrom}"/><stop offset="100%" stop-color="#087F75"/></linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="#F7F9F8" stroke="#E2E8E6" stroke-width="8"/>
  <g transform="translate(192 192) scale(10)">
    <path d="${m.upper}" fill="url(#u)"/><path d="${m.lower}" fill="url(#l)"/>
  </g>
</svg>`;
await sharp(Buffer.from(svg)).png().toFile(fileURLToPath(new URL("../build/icon.png", import.meta.url)));
console.log("build/icon.png");
