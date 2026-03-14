import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Theme = "dark" | "light" | "system";

interface UIState {
  theme: Theme;
  sidebarWidth: number;
  responseHeight: number;
  isSidebarCollapsed: boolean;
  activeTab: string;

  setTheme: (theme: Theme) => void;
  setSidebarWidth: (w: number) => void;
  setResponseHeight: (h: number) => void;
  setSidebarCollapsed: (v: boolean) => void;
  setActiveTab: (tab: string) => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
  theme: "dark",
  sidebarWidth: 260,
  responseHeight: 300,
  isSidebarCollapsed: false,
  activeTab: "params",

      setTheme: (theme) => set({ theme }),
      setSidebarWidth: (sidebarWidth) => set({ sidebarWidth }),
      setResponseHeight: (responseHeight) => set({ responseHeight }),
      setSidebarCollapsed: (isSidebarCollapsed) => set({ isSidebarCollapsed }),
      setActiveTab: (activeTab) => set({ activeTab }),
    }),
    { name: "ciper-ui" },
  ),
);
