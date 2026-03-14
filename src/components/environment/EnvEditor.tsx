import { useEnvironmentStore } from "@/store/environmentStore";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Trash2, Plus, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { v4 as uuid } from "uuid";
import type { EnvironmentVariable } from "@/types/environment";

export function EnvSelector() {
  const environments = useEnvironmentStore((s) => s.environments);
  const activeEnvironmentId = useEnvironmentStore((s) => s.activeEnvironmentId);
  const setActiveEnvironment = useEnvironmentStore((s) => s.setActiveEnvironment);

  const options = [
    { label: "No Environment", value: "" },
    ...environments.map((env) => ({ label: env.name, value: env.id })),
  ];

  return (
    <Select
      value={activeEnvironmentId ?? ""}
      options={options}
      onChange={(e) => setActiveEnvironment(e.target.value || null)}
      className="w-36"
    />
  );
}

export function EnvEditor() {
  const environments = useEnvironmentStore((s) => s.environments);
  const globals = useEnvironmentStore((s) => s.globals);
  const addEnvironment = useEnvironmentStore((s) => s.addEnvironment);
  const updateEnvironment = useEnvironmentStore((s) => s.updateEnvironment);
  const deleteEnvironment = useEnvironmentStore((s) => s.deleteEnvironment);
  const updateGlobalVariable = useEnvironmentStore((s) => s.updateGlobalVariable);
  const addGlobalVariable = useEnvironmentStore((s) => s.addGlobalVariable);
  const removeGlobalVariable = useEnvironmentStore((s) => s.removeGlobalVariable);
  const [selected, setSelected] = useState<string | "globals">("globals");
  const [newEnvName, setNewEnvName] = useState("");
  const [renamingEnvironmentId, setRenamingEnvironmentId] = useState<string | null>(null);

  const selectedEnv = environments.find((e) => e.id === selected);

  function addEnv() {
    if (!newEnvName.trim()) return;
    const env = addEnvironment(newEnvName.trim());
    setSelected(env.id);
    setNewEnvName("");
  }

  function updateVar(envId: string, id: string, field: keyof EnvironmentVariable, value: string | boolean) {
    const env = environments.find((e) => e.id === envId);
    if (!env) return;
    const variables = env.variables.map((v) => (v.id === id ? { ...v, [field]: value } : v));
    updateEnvironment(envId, { variables });
  }

  function addVar(envId: string) {
    const env = environments.find((e) => e.id === envId);
    if (!env) return;
    updateEnvironment(envId, {
      variables: [...env.variables, { id: uuid(), key: "", value: "", secret: false, enabled: true }],
    });
  }

  function removeVar(envId: string, varId: string) {
    const env = environments.find((e) => e.id === envId);
    if (!env) return;
    updateEnvironment(envId, { variables: env.variables.filter((v) => v.id !== varId) });
  }

  return (
    <div className="flex h-full overflow-hidden">
      {/* Sidebar */}
      <div className="w-48 shrink-0 border-r border-border flex flex-col overflow-hidden">
        <div className="flex items-center gap-1 px-2 py-1.5 border-b border-border">
          <Input
            value={newEnvName}
            onChange={(e) => setNewEnvName(e.target.value)}
            placeholder="New environment"
            className="flex-1"
            onKeyDown={(e) => e.key === "Enter" && addEnv()}
          />
          <Button size="icon" variant="ghost" onClick={addEnv}><Plus className="w-3 h-3" /></Button>
        </div>
        <div className="flex-1 overflow-y-auto py-1">
          <button
            onClick={() => setSelected("globals")}
            className={`w-full text-left px-3 py-1.5 text-xs rounded mx-1 hover:bg-accent ${selected === "globals" ? "bg-accent" : ""}`}
          >
            Globals
          </button>
          {environments.map((env) => (
            <div key={env.id} className="group flex items-center mx-1 rounded hover:bg-accent">
              {renamingEnvironmentId === env.id ? (
                <Input
                  autoFocus
                  value={env.name}
                  onChange={(e) => updateEnvironment(env.id, { name: e.target.value })}
                  onBlur={() => setRenamingEnvironmentId(null)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setRenamingEnvironmentId(null);
                    if (e.key === "Escape") setRenamingEnvironmentId(null);
                  }}
                  className="h-6 text-xs mx-2"
                />
              ) : (
                <button
                  onClick={() => setSelected(env.id)}
                  onDoubleClick={() => setRenamingEnvironmentId(env.id)}
                  className={`flex-1 text-left px-3 py-1.5 text-xs ${selected === env.id ? "text-foreground" : "text-muted-foreground"}`}
                >
                  {env.name}
                </button>
              )}
              <Button
                size="icon"
                variant="ghost"
                className="h-5 w-5 hidden group-hover:flex shrink-0 mr-1"
                onClick={() => deleteEnvironment(env.id)}
              >
                <Trash2 className="w-3 h-3 text-destructive" />
              </Button>
            </div>
          ))}
        </div>
      </div>

      {/* Variable table */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {selected === "globals" ? (
          <VariableTable
            variables={globals.variables}
            onUpdate={(id, field, value) => updateGlobalVariable(id, { [field]: value } as Partial<EnvironmentVariable>)}
            onAdd={addGlobalVariable}
            onRemove={removeGlobalVariable}
          />
        ) : selectedEnv ? (
          <VariableTable
            variables={selectedEnv.variables}
            onUpdate={(id, field, value) => updateVar(selectedEnv.id, id, field, value)}
            onAdd={() => addVar(selectedEnv.id)}
            onRemove={(id) => removeVar(selectedEnv.id, id)}
          />
        ) : (
          <div className="flex items-center justify-center flex-1 text-xs text-muted-foreground">
            Select an environment to edit its variables.
          </div>
        )}
      </div>
    </div>
  );
}

function VariableTable({
  variables,
  onUpdate,
  onAdd,
  onRemove,
}: {
  variables: EnvironmentVariable[];
  onUpdate: (id: string, field: keyof EnvironmentVariable, value: string | boolean) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  const [showSecrets, setShowSecrets] = useState(false);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border shrink-0">
        <span className="text-xs text-muted-foreground font-medium">Variables</span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setShowSecrets((v) => !v)}
          className="gap-1 text-muted-foreground"
        >
          {showSecrets ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
          {showSecrets ? "Hide" : "Show"} secrets
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-1">
        <div className="grid grid-cols-[16px_1fr_1fr_50px_24px] gap-1 text-[10px] text-muted-foreground pb-1 font-medium">
          <span />
          <span>Key</span>
          <span>Value</span>
          <span>Secret</span>
          <span />
        </div>
        {variables.map((v) => (
          <div key={v.id} className="grid grid-cols-[16px_1fr_1fr_50px_24px] gap-1 items-center">
            <input
              type="checkbox"
              checked={v.enabled}
              onChange={(e) => onUpdate(v.id, "enabled", e.target.checked)}
              className="accent-primary"
            />
            <Input
              value={v.key}
              onChange={(e) => onUpdate(v.id, "key", e.target.value)}
              placeholder="KEY"
              className="font-mono text-xs"
            />
            <Input
              type={v.secret && !showSecrets ? "password" : "text"}
              value={v.value}
              onChange={(e) => onUpdate(v.id, "value", e.target.value)}
              placeholder="value"
            />
            <input
              type="checkbox"
              checked={v.secret}
              onChange={(e) => onUpdate(v.id, "secret", e.target.checked)}
              className="accent-primary mx-auto"
            />
            <Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => onRemove(v.id)}>
              <Trash2 className="w-3 h-3 text-destructive" />
            </Button>
          </div>
        ))}
        <Button size="sm" variant="ghost" className="self-start mt-1 gap-1" onClick={onAdd}>
          <Plus className="w-3 h-3" />
          Add Variable
        </Button>
      </div>
    </div>
  );
}
