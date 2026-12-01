import { defineConfig } from "tsup";

export default defineConfig({
  // worker-runtime is a plain module (no React) imported by each host app's worker file;
  // the "use client" directive is a no-op there.
  entry: ["src/index.ts", "src/worker-runtime.ts"],
  format: ["esm", "cjs"],
  dts: true,
  sourcemap: true,
  clean: true,
  target: "es2022",
  external: ["react", "react-dom", "lucide-react"],
  banner: { js: '"use client";' },
});
