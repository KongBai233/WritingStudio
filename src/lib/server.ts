import { resolve } from "node:path";
import { createWorkspaceStore } from "./storage";

export function getWorkspaceRoot() {
  if (process.env.WRITING_VAULT_ROOT) {
    return resolve(process.env.WRITING_VAULT_ROOT);
  }
  return resolve(process.cwd(), "vault");
}

export function getWorkspaceStore() {
  return createWorkspaceStore(getWorkspaceRoot());
}
