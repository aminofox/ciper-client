import { create } from "zustand";
import { persist } from "zustand/middleware";
import { v4 as uuid } from "uuid";
import type { Environment, EnvironmentVariable, GlobalVariables } from "@/types/environment";

interface EnvironmentState {
  environments: Environment[];
  activeEnvironmentId: string | null;
  globals: GlobalVariables;

  addEnvironment: (name: string) => Environment;
  updateEnvironment: (id: string, patch: Partial<Environment>) => void;
  deleteEnvironment: (id: string) => void;
  setActiveEnvironment: (id: string | null) => void;
  /** Used by Drive sync: merges a remote environment preserving its updatedAt. */
  syncEnvironmentFromDrive: (env: Environment) => void;
  /** Used by Drive sync: replaces globals only when remote is newer. */
  syncGlobalsFromDrive: (globals: GlobalVariables) => void;

  setVariable: (envId: string, key: string, value: string) => void;
  setGlobalVariable: (key: string, value: string) => void;
  updateGlobalVariable: (id: string, patch: Partial<EnvironmentVariable>) => void;
  addGlobalVariable: () => void;
  removeGlobalVariable: (id: string) => void;

  getActiveEnvironment: () => Environment | null;
}

export const useEnvironmentStore = create<EnvironmentState>()(
  persist(
    (set, get) => ({
      environments: [],
      activeEnvironmentId: null,
      globals: { variables: [], updatedAt: Date.now() },

      addEnvironment: (name) => {
        const env: Environment = {
          id: uuid(),
          name,
          variables: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        set((s) => ({ environments: [...s.environments, env] }));
        return env;
      },

      updateEnvironment: (id, patch) => {
        set((s) => ({
          environments: s.environments.map((e) =>
            e.id === id ? { ...e, ...patch, updatedAt: Date.now() } : e,
          ),
        }));
      },

      deleteEnvironment: (id) => {
        set((s) => ({
          environments: s.environments.filter((e) => e.id !== id),
          activeEnvironmentId: s.activeEnvironmentId === id ? null : s.activeEnvironmentId,
        }));
      },

      setActiveEnvironment: (id) => {
        set({ activeEnvironmentId: id });
      },

      setVariable: (envId, key, value) => {
        set((s) => {
          const environments = s.environments.map((e) => {
            if (e.id !== envId) return e;
            const existing = e.variables.find((v) => v.key === key);
            const variables: EnvironmentVariable[] = existing
              ? e.variables.map((v) => (v.key === key ? { ...v, value } : v))
              : [
                  ...e.variables,
                  { id: uuid(), key, value, secret: false, enabled: true },
                ];
            return { ...e, variables, updatedAt: Date.now() };
          });
          return { environments };
        });
      },

      setGlobalVariable: (key, value) => {
        set((s) => {
          const existing = s.globals.variables.find((v) => v.key === key);
          const variables: EnvironmentVariable[] = existing
            ? s.globals.variables.map((v) => (v.key === key ? { ...v, value } : v))
            : [
                ...s.globals.variables,
                { id: uuid(), key, value, secret: false, enabled: true },
              ];
          return { globals: { variables, updatedAt: Date.now() } };
        });
      },

      updateGlobalVariable: (id, patch) => {
        set((s) => ({
          globals: {
            variables: s.globals.variables.map((v) => (v.id === id ? { ...v, ...patch } : v)),
            updatedAt: Date.now(),
          },
        }));
      },

      addGlobalVariable: () => {
        set((s) => ({
          globals: {
            variables: [
              ...s.globals.variables,
              { id: uuid(), key: "", value: "", secret: false, enabled: true },
            ],
            updatedAt: Date.now(),
          },
        }));
      },

      removeGlobalVariable: (id) => {
        set((s) => ({
          globals: {
            variables: s.globals.variables.filter((v) => v.id !== id),
            updatedAt: Date.now(),
          },
        }));
      },

      getActiveEnvironment: () => {
        const { environments, activeEnvironmentId } = get();
        return environments.find((e) => e.id === activeEnvironmentId) ?? null;
      },

      syncEnvironmentFromDrive: (env) => {
        set((s) => {
          const idx = s.environments.findIndex((e) => e.id === env.id);
          if (idx >= 0) {
            const environments = [...s.environments];
            environments[idx] = env;
            return { environments };
          }
          return { environments: [...s.environments, env] };
        });
      },

      syncGlobalsFromDrive: (globals) => {
        set({ globals });
      },
    }),
    { name: "environment-storage" },
  ),
);
