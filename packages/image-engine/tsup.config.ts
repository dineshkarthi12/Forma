import { defineConfig } from "tsup";

export default defineConfig([
  { entry: ["src/index.ts"], format: ["esm", "cjs"], dts: true, sourcemap: true, clean: true, target: "es2022" },
  // HarfBuzz shaping: ESM only (harfbuzzjs uses top-level await + WebAssembly); kept out of the core bundle.
  { entry: ["src/shaping.ts"], format: ["esm"], dts: true, sourcemap: true, target: "es2022", external: ["harfbuzzjs", "@forma/image-engine"] },
]);
