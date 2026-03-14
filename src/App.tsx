import { useEffect, useState } from "react";
import { PanelLeftClose, PanelLeftOpen, Globe, Sun, Moon } from "lucide-react";
import { CollectionTree } from "@/components/collections/CollectionTree";
import { RequestArea } from "@/components/RequestArea";
import { EnvEditor } from "@/components/environment/EnvEditor";
import { EnvSelector } from "@/components/environment/EnvEditor";
import { AccountControls } from "@/components/account/AccountControls";
import { Button } from "@/components/ui/Button";
import { useCollectionsStore } from "@/store/collectionsStore";
import { useAuthStore } from "@/store/authStore";
import { useUIStore } from "@/store/uiStore";
import { initAutoSync, stopAutoSync, pullAndMerge, syncNow } from "@/services/driveAutoSync";
import { cn } from "@/lib/utils";

type AppView = "requests" | "environments";

export default function App() {
  const collections = useCollectionsStore((s) => s.collections);
  const setOnline = useAuthStore((s) => s.setOnline);
  const setSyncStatus = useAuthStore((s) => s.setSyncStatus);
  const status = useAuthStore((s) => s.status);
  const theme = useUIStore((s) => s.theme);
  const setTheme = useUIStore((s) => s.setTheme);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [view, setView] = useState<AppView>("requests");

  // Apply theme class to <html> element
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "light") {
      root.classList.add("light");
    } else {
      root.classList.remove("light");
    }
  }, [theme]);

  // Watch online/offline events
  useEffect(() => {
    function handleOnline() {
      setOnline(true);
      setSyncStatus("idle");
      // Push any changes that accumulated while offline
      if (useAuthStore.getState().status === "signed-in") {
        syncNow().catch(console.error);
      }
    }

    function handleOffline() {
      setOnline(false);
      setSyncStatus("deferred");
    }

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [setOnline, setSyncStatus]);

  // Start/stop auto-sync whenever auth status changes
  useEffect(() => {
    if (status === "signed-in") {
      initAutoSync();
      const { isOnline } = useAuthStore.getState();
      if (isOnline) {
        // Pull Drive data (server-wins merge) then push local state
        pullAndMerge().catch(console.error);
      }
    } else {
      stopAutoSync();
    }
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-background text-foreground">
      {/* Title bar */}
      <header className="flex items-center gap-2 px-3 py-2 border-b border-border shrink-0 bg-card select-none">
        <span className="text-xs font-bold text-primary mr-2">⚡ Ciper Client</span>

        <Button
          variant="ghost"
          size="icon"
          onClick={() => setSidebarOpen((v) => !v)}
          title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
        >
          {sidebarOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
        </Button>

        <button
          onClick={() => setView("requests")}
          className={cn(
            "text-xs px-3 py-1 rounded transition-colors",
            view === "requests" ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          Requests
        </button>
        <button
          onClick={() => setView("environments")}
          className={cn(
            "text-xs px-3 py-1 rounded transition-colors flex items-center gap-1",
            view === "environments" ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Globe className="w-3 h-3" />
          Environments
        </button>

        <div className="ml-auto flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
          >
            {theme === "light" ? (
              <Moon className="w-4 h-4" />
            ) : (
              <Sun className="w-4 h-4" />
            )}
          </Button>
          <EnvSelector />
          <AccountControls />
        </div>
      </header>

      {/* Body */}
      {view === "requests" ? (
        <div className="flex flex-1 overflow-hidden">
          {/* Sidebar */}
          {sidebarOpen && (
            <aside className="w-64 shrink-0 border-r border-border overflow-hidden flex flex-col bg-card">
              <CollectionTree collections={collections} />
            </aside>
          )}

          {/* Request area */}
          <main className="flex-1 overflow-hidden">
            <RequestArea />
          </main>
        </div>
      ) : (
        <div className="flex-1 overflow-hidden">
          <EnvEditor />
        </div>
      )}
    </div>
  );
}
