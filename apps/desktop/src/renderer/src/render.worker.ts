import { installRenderWorker, type WorkerScope } from "@forma/editor-ui/worker-runtime";

installRenderWorker(self as unknown as WorkerScope);
