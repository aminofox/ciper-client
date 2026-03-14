export interface AuthUserProfile {
  id: string;
  email: string;
  name: string;
  picture?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  scope: string;
  tokenType: string;
}

export type AuthStatus = "signed-out" | "connecting" | "signed-in" | "error";
export type SyncStatus = "idle" | "syncing" | "synced" | "deferred" | "error";

export interface StoredProfileSnapshot {
  user: AuthUserProfile;
  lastLoginAt: number;
  lastSyncAt?: number;
}
