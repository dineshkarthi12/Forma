import { tailwindPreset } from "@forma/design-system";
import type { Config } from "tailwindcss";

export default {
  presets: [tailwindPreset as Partial<Config>],
  content: ["./src/renderer/**/*.{ts,tsx,html}", "../../packages/ui/dist/**/*.js", "../../packages/editor-ui/dist/**/*.js"],
} satisfies Config;
