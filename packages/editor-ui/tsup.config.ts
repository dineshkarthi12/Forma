import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: ["src/index.ts"],
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
    target: "es2022",
    external: ["react", "react-dom", "lucide-react"],
    banner: { js: '"use client";' },
  },
  {
    // Plain module (no React) imported by each host app's tiny worker file.
    entry: ["src/worker-runtime.ts"],
    format: ["esm", "cjs"],
    dts: true,
    sourcemap: true,
    target: "es2022",
  },
]);
