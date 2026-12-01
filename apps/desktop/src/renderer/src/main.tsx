import { ToastProvider } from "@forma/ui";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<ToastProvider><App /></ToastProvider>);
