import { v4 as uuid } from "uuid";
import { Trash2, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import type { KeyValuePair } from "@/types/request";

interface KeyValueEditorProps {
  pairs: KeyValuePair[];
  onChange: (pairs: KeyValuePair[]) => void;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
  readOnly?: boolean;
}

export function KeyValueEditor({
  pairs,
  onChange,
  keyPlaceholder = "Key",
  valuePlaceholder = "Value",
  readOnly = false,
}: KeyValueEditorProps) {
  function update(id: string, field: keyof KeyValuePair, value: string | boolean) {
    onChange(pairs.map((p) => (p.id === id ? { ...p, [field]: value } : p)));
  }

  function remove(id: string) {
    onChange(pairs.filter((p) => p.id !== id));
  }

  function add() {
    onChange([...pairs, { id: uuid(), key: "", value: "", enabled: true }]);
  }

  return (
    <div className="flex flex-col gap-1">
      {pairs.map((pair) => (
        <div key={pair.id} className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={pair.enabled}
            onChange={(e) => update(pair.id, "enabled", e.target.checked)}
            disabled={readOnly}
            className="w-3.5 h-3.5 accent-primary shrink-0"
          />
          <Input
            value={pair.key}
            onChange={(e) => update(pair.id, "key", e.target.value)}
            placeholder={keyPlaceholder}
            disabled={readOnly}
            className="flex-1"
          />
          <Input
            value={pair.value}
            onChange={(e) => update(pair.id, "value", e.target.value)}
            placeholder={valuePlaceholder}
            disabled={readOnly}
            className="flex-1"
          />
          {!readOnly && (
            <Button variant="ghost" size="icon" onClick={() => remove(pair.id)}>
              <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
            </Button>
          )}
        </div>
      ))}
      {!readOnly && (
        <Button variant="ghost" size="sm" className="self-start mt-1 gap-1" onClick={add}>
          <Plus className="w-3 h-3" />
          Add
        </Button>
      )}
    </div>
  );
}
