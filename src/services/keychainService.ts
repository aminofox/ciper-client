import { invoke } from "@tauri-apps/api/core";

// Keys are namespaced to avoid collisions in the OS keychain.
// Format: "env_{envId}__{varKey}"  or  "env_globals__{varKey}"

function makeKey(envId: string, varKey: string): string {
  return `env_${envId}__${varKey}`;
}

export async function getSecretVar(envId: string, varKey: string): Promise<string | null> {
  try {
    return await invoke<string | null>("keychain_get", { account: makeKey(envId, varKey) });
  } catch {
    return null;
  }
}

export async function setSecretVar(envId: string, varKey: string, value: string): Promise<void> {
  try {
    await invoke("keychain_set", { account: makeKey(envId, varKey), secret: value });
  } catch {
    // Non-critical: secret still lives in memory/localStorage
  }
}

export async function deleteSecretVar(envId: string, varKey: string): Promise<void> {
  try {
    await invoke("keychain_delete", { account: makeKey(envId, varKey) });
  } catch {
    // Ignore
  }
}
