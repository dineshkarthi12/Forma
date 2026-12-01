#!/usr/bin/env node
// Scaffolds a library package with the workspace conventions:
// tsup (ESM+CJS+d.ts), vitest, strict TypeScript.
// Usage: node scripts/new-package.mjs <name> "<description>" [dep1,dep2] [--dom]
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const [name, description = "", depsArg = "", ...flags] = process.argv.slice(2);
if (!name) throw new Error("package name required");
const dir = join("packages", name);
if (existsSync(join(dir, "package.json"))) throw new Error(`${dir} exists`);
mkdirSync(join(dir, "src"), { recursive: true });
const deps = Object.fromEntries(
  depsArg.split(",").filter(Boolean).map((d) => [d, d.startsWith("@forma/") ? "workspace:*" : "*"]),
);
const pkg = {
  name: `@forma/${name}`,
  version: "0.1.0",
  private: true,
  description,
  type: "module",
  main: "./dist/index.cjs",
  module: "./dist/index.js",
  types: "./dist/index.d.ts",
  exports: {
    ".": {
      import: { types: "./dist/index.d.ts", default: "./dist/index.js" },
      require: { types: "./dist/index.d.cts", default: "./dist/index.cjs" },
    },
  },
  files: ["dist"],
  scripts: {
    build: "tsup",
    dev: "tsup --watch",
    typecheck: "tsc --noEmit",
    test: "vitest run --passWithNoTests",
  },
  dependencies: deps,
};
writeFileSync(join(dir, "package.json"), JSON.stringify(pkg, null, 2) + "\n");
const lib = flags.includes("--dom") ? ["ES2022", "DOM", "DOM.Iterable"] : ["ES2022"];
writeFileSync(
  join(dir, "tsconfig.json"),
  JSON.stringify(
    { extends: "../../tsconfig.base.json", compilerOptions: { lib, jsx: "react-jsx", types: ["node"] }, include: ["src"] },
    null,
    2,
  ) + "\n",
);
writeFileSync(
  join(dir, "tsup.config.ts"),
  `import { defineConfig } from "tsup";\n\nexport default defineConfig({\n  entry: ["src/index.ts"],\n  format: ["esm", "cjs"],\n  dts: true,\n  sourcemap: true,\n  clean: true,\n  target: "es2022",\n});\n`,
);
console.log(`created ${dir}`);
