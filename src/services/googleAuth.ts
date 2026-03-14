import { invoke } from "@tauri-apps/api/core";
import { open as openExternal } from "@tauri-apps/plugin-shell";
import type { AuthTokens, AuthUserProfile } from "@/types/auth";

interface OAuthServerInfo {
  redirectUri: string;
}

interface OAuthCallbackPayload {
  code?: string;
  state?: string;
  error?: string;
}

function randomString(length: number): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

function toBase64Url(buffer: ArrayBuffer): string {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

async function sha256base64Url(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return toBase64Url(digest);
}

async function waitForOAuthCallback(expectedState: string): Promise<OAuthCallbackPayload> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 180_000) {
    const payload = await invoke<OAuthCallbackPayload | null>("poll_oauth_callback");
    if (payload) {
      if (payload.state && payload.state !== expectedState) {
        throw new Error("OAuth state mismatch.");
      }
      if (payload.error) {
        throw new Error(payload.error);
      }
      return payload;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("Timed out waiting for Google sign-in response.");
}

async function exchangeCodeForTokens(input: {
  clientId: string;
  code: string;
  verifier: string;
  redirectUri: string;
}): Promise<AuthTokens> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: input.clientId,
      code: input.code,
      code_verifier: input.verifier,
      grant_type: "authorization_code",
      redirect_uri: input.redirectUri,
    }),
  });

  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error_description || data.error || "Token exchange failed.");
  }

  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + Number(data.expires_in ?? 3600) * 1000,
    scope: data.scope ?? "",
    tokenType: data.token_type ?? "Bearer",
  };
}

async function fetchUserProfile(accessToken: string): Promise<AuthUserProfile> {
  const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error_description || "Unable to load Google profile.");
  }
  return {
    id: data.sub,
    email: data.email,
    name: data.name,
    picture: data.picture,
  };
}

export async function signInWithGoogle(clientId: string): Promise<{
  user: AuthUserProfile;
  tokens: AuthTokens;
}> {
  if (!clientId.trim()) {
    throw new Error("Google OAuth client ID is required.");
  }

  const verifier = randomString(96);
  const challenge = await sha256base64Url(verifier);
  const state = randomString(40);
  const { redirectUri } = await invoke<OAuthServerInfo>("start_oauth_callback_server");

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: [
      "openid",
      "email",
      "profile",
      "https://www.googleapis.com/auth/drive.appdata",
    ].join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  });

  await openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
  const callback = await waitForOAuthCallback(state);
  if (!callback.code) {
    throw new Error("Google did not return an authorization code.");
  }

  const tokens = await exchangeCodeForTokens({
    clientId,
    code: callback.code,
    verifier,
    redirectUri,
  });
  const user = await fetchUserProfile(tokens.accessToken);
  return { user, tokens };
}

// ── Token refresh ────────────────────────────────────────────────────────────

export async function refreshAccessToken(clientId: string, refreshToken: string): Promise<AuthTokens> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await response.json();
  if (!response.ok || data.error) {
    throw new Error(data.error_description || data.error || "Token refresh failed.");
  }
  return {
    accessToken: data.access_token,
    // Google may or may not rotate the refresh token; keep the old one if not rotated
    refreshToken: data.refresh_token ?? refreshToken,
    expiresAt: Date.now() + Number(data.expires_in ?? 3600) * 1000,
    scope: data.scope ?? "",
    tokenType: data.token_type ?? "Bearer",
  };
}

/** Returns existing tokens if still valid; refreshes 5 minutes before expiry. */
export async function refreshTokenIfNeeded(tokens: AuthTokens, clientId: string): Promise<AuthTokens> {
  if (!tokens.refreshToken) return tokens;
  if (tokens.expiresAt - Date.now() > 5 * 60 * 1000) return tokens;
  return refreshAccessToken(clientId, tokens.refreshToken);
}
