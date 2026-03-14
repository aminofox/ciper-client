import * as React from "react";
import { cn } from "@/lib/utils";

interface TabsContext {
  activeTab: string;
  setActiveTab: (tab: string) => void;
}

const TabsCtx = React.createContext<TabsContext>({ activeTab: "", setActiveTab: () => {} });

interface TabsProps {
  defaultTab?: string;
  value?: string;
  onValueChange?: (tab: string) => void;
  children: React.ReactNode;
  className?: string;
}

export function Tabs({ defaultTab = "", value, onValueChange, children, className }: TabsProps) {
  const [internal, setInternal] = React.useState(defaultTab);
  const active = value ?? internal;
  const setActive = onValueChange ?? setInternal;
  return (
    <TabsCtx.Provider value={{ activeTab: active, setActiveTab: setActive }}>
      <div className={cn("flex flex-col", className)}>{children}</div>
    </TabsCtx.Provider>
  );
}

export function TabsList({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-center gap-0 border-b border-border shrink-0", className)}>
      {children}
    </div>
  );
}

export function TabsTrigger({
  value,
  children,
  className,
}: {
  value: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { activeTab, setActiveTab } = React.useContext(TabsCtx);
  const isActive = activeTab === value;
  return (
    <button
      onClick={() => setActiveTab(value)}
      className={cn(
        "px-3 py-2 text-xs font-medium transition-colors border-b-2 -mb-px",
        isActive
          ? "border-primary text-foreground"
          : "border-transparent text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function TabsContent({
  value,
  children,
  className,
}: {
  value: string;
  children: React.ReactNode;
  className?: string;
}) {
  const { activeTab } = React.useContext(TabsCtx);
  if (activeTab !== value) return null;
  return <div className={cn("flex-1 overflow-hidden", className)}>{children}</div>;
}
