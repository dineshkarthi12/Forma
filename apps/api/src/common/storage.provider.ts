import { storageFromEnv, type StorageAdapter } from "@forma/storage";

export const STORAGE = Symbol("STORAGE");

export const storageProvider = {
  provide: STORAGE,
  useFactory: (): StorageAdapter => storageFromEnv(process.env),
};
