import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";
import { resolve } from "node:path";

export default defineConfig({
  main: {
    // Workspace packages are bundled into main; only Electron/Node built-ins stay external.
    plugins: [externalizeDepsPlugin({ exclude: ["@forma/video-engine", "@forma/project-core", "@forma/image-engine", "@forma/color-engine", "@forma/shared", "zod"] })],
    build: { rollupOptions: { input: resolve(__dirname, "src/main/index.ts") } },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: resolve(__dirname, "src/preload/index.ts"), output: { format: "cjs", entryFileNames: "[name].cjs" } } },
  },
  renderer: {
    root: resolve(__dirname, "src/renderer"),
    plugins: [react()],
    worker: { format: "es" },
    // libraw-wasm locates its worker and .wasm via import.meta.url; pre-bundling would break that.
    optimizeDeps: { exclude: ["libraw-wasm"] },
    build: { rollupOptions: { input: resolve(__dirname, "src/renderer/index.html") } },
  },
});
