import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AuthStatus, AuthTokens, AuthUserProfile, StoredProfileSnapshot, SyncStatus } from "@/types/auth";

interface AuthState {
  status: AuthStatus;
  syncStatus: SyncStatus;
  isOnline: boolean;
  clientId: string;
  relayUrl: string;
  user: AuthUserProfile | null;
  tokens: AuthTokens | null;
  profileSnapshot: StoredProfileSnapshot | null;
  lastError: string | null;
  lastSyncAt: number | null;

  setClientId: (clientId: string) => void;
  setRelayUrl: (relayUrl: string) => void;
  setStatus: (status: AuthStatus) => void;
  setSyncStatus: (status: SyncStatus) => void;
  setOnline: (isOnline: boolean) => void;
  setError: (error: string | null) => void;
  setSession: (user: AuthUserProfile, tokens: AuthTokens) => void;
  setProfileSnapshot: (profile: StoredProfileSnapshot | null) => void;
  setLastSyncAt: (ts: number) => void;
  signOut: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      status: "signed-out",
      syncStatus: "idle",
      isOnline: typeof navigator === "undefined" ? true : navigator.onLine,
      clientId: "",
      relayUrl: "",
      user: null,
      tokens: null,
      profileSnapshot: null,
      lastError: null,
      lastSyncAt: null,

      setClientId: (clientId) => set({ clientId }),
      setRelayUrl: (relayUrl) => set({ relayUrl }),
      setStatus: (status) => set({ status }),
      setSyncStatus: (syncStatus) => set({ syncStatus }),
      setOnline: (isOnline) => set({ isOnline }),
      setError: (lastError) => set({ lastError, status: lastError ? "error" : "signed-out" }),
      setSession: (user, tokens) =>
        set({
          user,
          tokens,
          status: "signed-in",
          lastError: null,
          profileSnapshot: {
            user,
            lastLoginAt: Date.now(),
          },
        }),
      setProfileSnapshot: (profileSnapshot) => set({ profileSnapshot }),
      setLastSyncAt: (lastSyncAt) => set({ lastSyncAt }),
      signOut: () =>
        set({
          status: "signed-out",
          syncStatus: "idle",
          user: null,
          tokens: null,
          lastError: null,
        }),
    }),
    { name: "auth-storage" },
  ),
);
