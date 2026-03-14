/**
 * VarInput — a URL/text input that:
 *  1. Highlights {{variable}} tokens in amber while you type
 *  2. Shows an autocomplete dropdown when you type {{ with available env-var names
 *
 * Implementation: a transparent <input> sits on top of a highlight-overlay <div>
 * that renders the same text with coloured spans.  The overlay's horizontal
 * scroll is kept in sync via transform so long URLs stay aligned.
 */
import { useRef, useState, useMemo } from "react";
import { cn } from "@/lib/utils";

export interface VarInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> {
  value: string;
  onChange: (value: string) => void;
  /** List of variable keys to suggest (no braces, just the key). */
  suggestions?: string[];
  /** Map of variable key → resolved value, used for hover tooltip. */
  variableMap?: Record<string, string>;
  /** When true, tokens that have no matching variable are shown in red. */
  warnUnresolved?: boolean;
}

// ── helpers ──────────────────────────────────────────────────────────────────

function tokenize(text: string) {
  const segs: { type: "plain" | "var"; text: string }[] = [];
  let last = 0;
  const re = /\{\{([^}]*)\}\}/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) segs.push({ type: "plain", text: text.slice(last, m.index) });
    segs.push({ type: "var", text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) segs.push({ type: "plain", text: text.slice(last) });
  return segs;
}

/** Return the partial var name being typed at the cursor, or null. */
function getVarAtCursor(value: string, cursor: number) {
  const before = value.slice(0, cursor);
  const openIdx = before.lastIndexOf("{{");
  if (openIdx === -1) return null;
  const between = before.slice(openIdx + 2);
  if (between.includes("}}")) return null;
  return { query: between, openIdx };
}

// ── component ─────────────────────────────────────────────────────────────────

export function VarInput({
  value,
  onChange,
  suggestions = [],
  variableMap,
  warnUnresolved = false,
  placeholder,
  className,
  onKeyDown,
  ...rest
}: VarInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLSpanElement>(null);

  const [dropVisible, setDropVisible] = useState(false);
  const [dropMatches, setDropMatches] = useState<string[]>([]);
  const [selIdx, setSelIdx] = useState(0);
  const [hoveredVar, setHoveredVar] = useState<string | null>(null);

  const tokens = useMemo(() => tokenize(value), [value]);

  // Keep overlay horizontally aligned with the input's scroll position.
  function syncScroll() {
    if (overlayRef.current && inputRef.current) {
      overlayRef.current.style.transform = `translateX(-${inputRef.current.scrollLeft}px)`;
    }
  }

  function updateDropdown(v: string, cursor: number) {
    if (!suggestions.length) return;
    const at = getVarAtCursor(v, cursor);
    if (!at) { setDropVisible(false); return; }
    const q = at.query.toLowerCase();
    const m = suggestions.filter((s) => s.toLowerCase().includes(q));
    if (m.length === 0) { setDropVisible(false); return; }
    setDropMatches(m);
    setSelIdx(0);
    setDropVisible(true);
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = e.target.value;
    onChange(v);
    requestAnimationFrame(syncScroll);
    updateDropdown(v, e.target.selectionStart ?? v.length);
  }

  function handleSelect(e: React.SyntheticEvent<HTMLInputElement>) {
    updateDropdown(value, (e.target as HTMLInputElement).selectionStart ?? value.length);
  }

  function pickSuggestion(name: string) {
    const cursor = inputRef.current?.selectionStart ?? value.length;
    const at = getVarAtCursor(value, cursor);
    if (!at) return;
    const before = value.slice(0, at.openIdx);
    const after = value.slice(cursor);
    const closeIdx = after.indexOf("}}");
    const tail = closeIdx !== -1 ? value.slice(cursor + closeIdx + 2) : after;
    const next = `${before}{{${name}}}${tail}`;
    onChange(next);
    setDropVisible(false);
    requestAnimationFrame(() => {
      if (inputRef.current) {
        const pos = before.length + name.length + 4; // {{ + name + }}
        inputRef.current.setSelectionRange(pos, pos);
        inputRef.current.focus();
        syncScroll();
      }
    });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (dropVisible) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelIdx((i) => Math.min(i + 1, dropMatches.length - 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelIdx((i) => Math.max(i - 1, 0));
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        pickSuggestion(dropMatches[selIdx]);
        return;
      }
      if (e.key === "Escape") {
        setDropVisible(false);
        return;
      }
    }
    onKeyDown?.(e);
  }

  function handleBlur(e: React.FocusEvent) {
    // Close dropdown only when focus leaves the whole component.
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setDropVisible(false);
    }
  }

  return (
    <div className={cn("relative", className)} onBlur={handleBlur}>
      {/* Visual container: border + background; no overflow-hidden so focus ring isn't clipped */}
      <div className="relative rounded-md border border-border bg-input focus-within:ring-1 focus-within:ring-ring">
        {/* Highlight overlay — z-0, sits behind the transparent input */}
        <div
          className="absolute inset-0 z-0 overflow-hidden pointer-events-none px-2.5 flex items-center"
          aria-hidden
        >
          <span
            ref={overlayRef}
            className="text-xs whitespace-pre"
            style={{ display: "inline-block" }}
          >
            {value === "" ? (
              <span className="text-muted-foreground">{placeholder}</span>
            ) : (
              tokens.map((t, i) =>
                t.type === "var" ? (
                  <span
                    key={i}
                    className="rounded-sm cursor-text"
                    style={{
                      color: (() => {
                        if (warnUnresolved && variableMap) {
                          const name = t.text.slice(2, -2).trim();
                          if (!(name in variableMap)) return "hsl(0 72% 50%)";
                        }
                        return "hsl(var(--var-token))";
                      })(),
                      // box-shadow doesn't affect text layout so caret stays aligned
                      boxShadow: (() => {
                        if (warnUnresolved && variableMap) {
                          const name = t.text.slice(2, -2).trim();
                          if (!(name in variableMap)) return "0 0 0 2px hsl(0 72% 50% / 0.15), 0 0 0 3px hsl(0 72% 50% / 0.15)";
                        }
                        return "0 0 0 2px hsl(var(--var-token-bg)), 0 0 0 3px hsl(var(--var-token-bg))";
                      })(),
                      backgroundColor: (() => {
                        if (warnUnresolved && variableMap) {
                          const name = t.text.slice(2, -2).trim();
                          if (!(name in variableMap)) return "hsl(0 72% 50% / 0.12)";
                        }
                        return "hsl(var(--var-token-bg))";
                      })(),
                      // Override parent pointer-events:none so hover works on tokens
                      pointerEvents: "auto",
                    }}
                    onMouseEnter={() => {
                      const name = t.text.slice(2, -2).trim();
                      if (variableMap && name in variableMap) setHoveredVar(name);
                      else if (warnUnresolved && variableMap && !(name in variableMap)) setHoveredVar(`__unresolved__${name}`);
                    }}
                    onMouseLeave={() => setHoveredVar(null)}
                    onClick={() => inputRef.current?.focus()}
                  >
                    {t.text}
                  </span>
                ) : (
                  <span key={i} className="text-foreground">
                    {t.text}
                  </span>
                ),
              )
            )}
          </span>
        </div>

        {/* Transparent input — z-10 ensures the caret renders on top of the overlay */}
        <input
          {...rest}
          ref={inputRef}
          value={value}
          onChange={handleChange}
          onSelect={handleSelect}
          onKeyDown={handleKeyDown}
          onScroll={syncScroll}
          className="relative z-10 w-full px-2.5 py-1.5 text-xs bg-transparent focus:outline-none"
          style={{ color: "transparent", caretColor: "hsl(var(--foreground))" }}
          spellCheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
        />
      </div>

      {/* Variable hover tooltip */}
      {hoveredVar !== null && hoveredVar.startsWith("__unresolved__") && (
        <div className="absolute left-0 top-full z-50 mt-0.5 px-2.5 py-1 text-xs rounded-md border border-red-400/40 bg-popover shadow-md text-foreground whitespace-nowrap pointer-events-none">
          <span className="font-mono" style={{ color: "hsl(0 72% 50%)" }}>{`{{${hoveredVar.slice(14)}}}`}</span>
          <span className="ml-1.5 text-destructive opacity-80">— no matching variable in environment</span>
        </div>
      )}
      {hoveredVar !== null && !hoveredVar.startsWith("__unresolved__") && variableMap && hoveredVar in variableMap && (
        <div className="absolute left-0 top-full z-50 mt-0.5 px-2.5 py-1 text-xs rounded-md border border-border bg-popover shadow-md text-foreground whitespace-nowrap pointer-events-none">
          <span className="font-mono opacity-60">{`{{${hoveredVar}}}`}</span>
          <span className="mx-1 opacity-40">=</span>
          <span className="font-mono font-medium" style={{ color: "hsl(var(--var-token))" }}>
            {variableMap[hoveredVar] || "(empty)"}
          </span>
        </div>
      )}

      {/* Autocomplete dropdown */}
      {dropVisible && dropMatches.length > 0 && (
        <div className="absolute left-0 top-full z-50 mt-0.5 min-w-52 max-h-52 overflow-y-auto rounded-md border border-border bg-popover shadow-lg py-1">
          {dropMatches.map((name, i) => (
            <button
              key={name}
              type="button"
              className={cn(
                "flex w-full items-center gap-2 px-3 py-1.5 text-xs text-left",
                i === selIdx
                  ? "bg-accent text-accent-foreground"
                  : "hover:bg-accent/50 text-foreground",
              )}
              onMouseDown={(e) => {
                e.preventDefault(); // prevent input blur
                pickSuggestion(name);
              }}
              onMouseEnter={() => setSelIdx(i)}
            >
              <span className="font-mono" style={{ color: "hsl(var(--var-token))" }}>{`{{${name}}}`}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
