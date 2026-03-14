import { useState } from "react";
import { LogIn, LogOut, Cloud, CloudOff, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { signInWithGoogle } from "@/services/googleAuth";
import { loadProfileFromDrive, syncProfileToDrive } from "@/services/driveSync";
import { fullSync } from "@/services/driveAutoSync";
import { useAuthStore } from "@/store/authStore";

function formatRelativeTime(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

export function AccountControls() {
  const [editing, setEditing] = useState(false);

  const {
    status,
    syncStatus,
    isOnline,
    clientId,
    relayUrl,
    user,
    tokens,
    lastError,
    lastSyncAt,
    setClientId,
    setRelayUrl,
    setStatus,
    setSyncStatus,
    setSession,
    setProfileSnapshot,
    setError,
    signOut,
  } = useAuthStore();

  async function handleSignIn() {
    setStatus("connecting");
    setError(null);
    try {
      const { user: nextUser, tokens: nextTokens } = await signInWithGoogle(clientId);
      setSession(nextUser, nextTokens);

      if (!isOnline) {
        setSyncStatus("deferred");
        return;
      }

      setSyncStatus("syncing");
      const remoteProfile = await loadProfileFromDrive(nextTokens.accessToken);
      const snapshot = {
        user: remoteProfile?.user ?? nextUser,
        lastLoginAt: Date.now(),
        lastSyncAt: Date.now(),
      };
      await syncProfileToDrive(nextTokens.accessToken, snapshot);
      setProfileSnapshot(snapshot);
      setSyncStatus("synced");
      setStatus("signed-in");
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
      setSyncStatus("error");
    }
  }

  return (
    <div className="flex items-center gap-2">
      <Badge variant={isOnline ? (syncStatus === "synced" ? "success" : syncStatus === "syncing" ? "info" : "default") : "warning"}>
        {isOnline ? syncStatus : "offline"}
      </Badge>

      {status === "signed-in" && user ? (
        <div className="flex items-center gap-2">
          <div className="text-right leading-tight">
            <div className="text-xs font-medium">{user.name}</div>
            <div className="text-[10px] text-muted-foreground">
              {lastSyncAt ? `synced ${formatRelativeTime(lastSyncAt)}` : user.email}
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            title="Sync Now"
            disabled={syncStatus === "syncing" || !isOnline}
            onClick={() => fullSync().catch(console.error)}
          >
            <RefreshCw className={`w-4 h-4 ${syncStatus === "syncing" ? "animate-spin" : ""}`} />
          </Button>
          <Button variant="ghost" size="icon" title="Sign out" onClick={signOut}>
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      ) : editing ? (
        <div className="flex items-center gap-2">
          <div className="flex flex-col gap-1">
            <Input
              value={clientId}
              onChange={(event) => setClientId(event.target.value)}
              placeholder="Google OAuth Client ID"
              className="w-72"
            />
            <Input
              value={relayUrl}
              onChange={(event) => setRelayUrl(event.target.value)}
              placeholder="Optional relay URL for share links"
              className="w-72"
            />
          </div>
          <Button size="sm" onClick={handleSignIn} disabled={!clientId || status === "connecting"} className="gap-1">
            {status === "connecting" ? <Loader2 className="w-3 h-3 animate-spin" /> : <LogIn className="w-3 h-3" />}
            Sign In
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Close</Button>
        </div>
      ) : (
        <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setEditing(true)}>
          {isOnline ? <Cloud className="w-3 h-3" /> : <CloudOff className="w-3 h-3" />}
          Google Sign-In
        </Button>
      )}

      {tokens && tokens.expiresAt < Date.now() && <Badge variant="warning">token expired</Badge>}
      {lastError && <Badge variant="error" title={lastError}>auth error</Badge>}
    </div>
  );
}
