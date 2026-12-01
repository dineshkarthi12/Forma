import type { FormaDesktopApi } from "../../preload/index";

declare global {
  interface Window {
    forma: FormaDesktopApi;
  }
}
export {};
