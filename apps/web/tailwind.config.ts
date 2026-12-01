import { tailwindPreset } from "@forma/design-system";
import type { Config } from "tailwindcss";

export default {
  presets: [tailwindPreset as Partial<Config>],
  content: ["./src/**/*.{ts,tsx}", "../../packages/ui/dist/**/*.js", "../../packages/editor-ui/dist/**/*.js"],
} satisfies Config;
