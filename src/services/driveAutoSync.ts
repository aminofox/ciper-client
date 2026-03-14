/**
 * Drive auto-sync orchestrator for Phase 4.
 *
 * Strategy:
 * - On launch / sign-in: pull from Drive (server wins when updatedAt is newer)
 * - On local store changes: debounce 3 s → push to Drive
 * - "Sync Now": pull then push immediately
 * - Offline: defer sync; push automatically when coming back online
 */

import { useCollectionsStore } from "@/store/collectionsStore";
import { useEnvironmentStore } from "@/store/environmentStore";
import { useAuthStore } from "@/store/authStore";
import {
  syncCollectionsToDrive,
  syncEnvironmentsToDrive,
  pullCollectionsFromDrive,
  pullEnvironmentsFromDrive,
} from "./driveSync";
import { refreshTokenIfNeeded } from "./googleAuth";
import { getSecretVar, setSecretVar } from "./keychainService";
import type { Environment } from "@/types/environment";

let debounceTimer: number | null = null;
let unsubscribeCollections: (() => void) | null = null;
let unsubscribeEnvironments: (() => void) | null = null;

// ────────────────────────────────────────────────────────────────────────────

async function getValidToken(): Promise<string | null> {
  const auth = useAuthStore.getState();
  if (!auth.isOnline || auth.status !== "signed-in" || !auth.tokens) return null;
  try {
    const tokens = await refreshTokenIfNeeded(auth.tokens, auth.clientId);
    if (tokens !== auth.tokens) {
      // Token was refreshed — update stored session (preserve user)
      useAuthStore.getState().setSession(auth.user!, tokens);
    }
    return tokens.accessToken;
  } catch {
    return null;
  }
}

// ── Push local state → Drive ─────────────────────────────────────────────────

async function pushToDrive(token: string): Promise<void> {
  const collections = useCollectionsStore.getState().collections;
  const { environments, globals } = useEnvironmentStore.getState();

  await syncCollectionsToDrive(token, collections);
  await syncEnvironmentsToDrive(token, environments, globals);

  // Persist secret variable values in OS keychain so they survive re-import
  for (const env of environments) {
    for (const v of env.variables) {
      if (v.secret && v.value) {
        await setSecretVar(env.id, v.key, v.value);
      }
    }
  }
  for (const v of globals.variables) {
    if (v.secret && v.value) {
      await setSecretVar("globals", v.key, v.value);
    }
  }
}

// ── Pull Drive → local stores ────────────────────────────────────────────────

async function pullFromDrive(token: string): Promise<void> {
  const [remoteCollections, { environments: remoteEnvs, globals: remoteGlobals }] =
    await Promise.all([
      pullCollectionsFromDrive(token),
      pullEnvironmentsFromDrive(token),
    ]);

  // Merge collections: server wins when its updatedAt is more recent
  const collectionsStore = useCollectionsStore.getState();
  for (const remote of remoteCollections) {
    const local = collectionsStore.collections.find((c) => c.id === remote.id);
    if (!local || remote.updatedAt > local.updatedAt) {
      collectionsStore.syncCollectionFromDrive(remote);
    }
  }

  // Merge environments: restore secrets from keychain before applying
  const envStore = useEnvironmentStore.getState();
  for (const remoteEnv of remoteEnvs) {
    const localEnv = envStore.environments.find((e) => e.id === remoteEnv.id);
    if (!localEnv || remoteEnv.updatedAt > localEnv.updatedAt) {
      const restored: Environment = {
        ...remoteEnv,
        variables: await Promise.all(
          remoteEnv.variables.map(async (v) => {
            if (v.secret) {
              const secretValue = await getSecretVar(remoteEnv.id, v.key);
              return { ...v, value: secretValue ?? "" };
            }
            return v;
          }),
        ),
      };
      envStore.syncEnvironmentFromDrive(restored);
    }
  }

  // Merge globals
  if (remoteGlobals && remoteGlobals.updatedAt > envStore.globals.updatedAt) {
    const restoredGlobals = {
      ...remoteGlobals,
      variables: await Promise.all(
        remoteGlobals.variables.map(async (v) => {
          if (v.secret) {
            const secretValue = await getSecretVar("globals", v.key);
            return { ...v, value: secretValue ?? "" };
          }
          return v;
        }),
      ),
    };
    envStore.syncGlobalsFromDrive(restoredGlobals);
  }
}

// ── Public API ───────────────────────────────────────────────────────────────

/** Push local → Drive immediately. Updates syncStatus. */
export async function syncNow(): Promise<void> {
  const auth = useAuthStore.getState();
  if (!auth.isOnline || auth.status !== "signed-in") {
    useAuthStore.getState().setSyncStatus("deferred");
    return;
  }

  useAuthStore.getState().setSyncStatus("syncing");
  try {
    const token = await getValidToken();
    if (!token) throw new Error("No valid access token.");
    await pushToDrive(token);
    useAuthStore.getState().setSyncStatus("synced");
    useAuthStore.getState().setLastSyncAt(Date.now());
  } catch (error) {
    console.error("[Drive] Push failed:", error);
    useAuthStore.getState().setSyncStatus("error");
  }
}

/** Pull Drive → local (server wins on conflict) then push local → Drive. */
export async function fullSync(): Promise<void> {
  const auth = useAuthStore.getState();
  if (!auth.isOnline || auth.status !== "signed-in") {
    useAuthStore.getState().setSyncStatus("deferred");
    return;
  }

  useAuthStore.getState().setSyncStatus("syncing");
  try {
    const token = await getValidToken();
    if (!token) throw new Error("No valid access token.");
    await pullFromDrive(token);
    await pushToDrive(token);
    useAuthStore.getState().setSyncStatus("synced");
    useAuthStore.getState().setLastSyncAt(Date.now());
  } catch (error) {
    console.error("[Drive] Full sync failed:", error);
    useAuthStore.getState().setSyncStatus("error");
  }
}

/** Pull-only: used on app launch to hydrate local store from Drive. */
export async function pullAndMerge(): Promise<void> {
  const auth = useAuthStore.getState();
  if (!auth.isOnline || auth.status !== "signed-in") return;

  useAuthStore.getState().setSyncStatus("syncing");
  try {
    const token = await getValidToken();
    if (!token) return;
    await pullFromDrive(token);
    useAuthStore.getState().setSyncStatus("synced");
    useAuthStore.getState().setLastSyncAt(Date.now());
  } catch (error) {
    console.error("[Drive] Pull failed:", error);
    // Don't block the app — just reset to idle
    useAuthStore.getState().setSyncStatus("idle");
  }
}

/** Start watching store changes and auto-push with a 3 s debounce. */
export function initAutoSync(): void {
  unsubscribeCollections?.();
  unsubscribeEnvironments?.();

  const schedule = () => {
    if (debounceTimer !== null) clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      const auth = useAuthStore.getState();
      if (auth.status === "signed-in" && auth.isOnline) {
        syncNow().catch(console.error);
      }
    }, 3000);
  };

  unsubscribeCollections = useCollectionsStore.subscribe(schedule);
  unsubscribeEnvironments = useEnvironmentStore.subscribe(schedule);
}

/** Stop watching and cancel any pending debounced sync. */
export function stopAutoSync(): void {
  unsubscribeCollections?.();
  unsubscribeEnvironments?.();
  unsubscribeCollections = null;
  unsubscribeEnvironments = null;
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
}
