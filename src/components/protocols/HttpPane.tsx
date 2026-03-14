import { useState, useCallback, useMemo } from "react";
import { v4 as uuid } from "uuid";
import { Send } from "lucide-react";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { VarInput } from "@/components/shared/VarInput";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/Tabs";
import { KeyValueEditor } from "@/components/shared/KeyValueEditor";
import { CodeEditor } from "@/components/shared/CodeEditor";
import { ResponsePanel } from "@/components/response/ResponsePanel";
import { useEnvironmentStore } from "@/store/environmentStore";
import { interpolate } from "@/types/environment";
import { executeSandboxScript } from "@/services/scriptSandbox";
import type { AuthConfig, HttpRequest, HttpResponse, KeyValuePair } from "@/types/request";

const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].map((m) => ({
  label: m,
  value: m,
}));

const METHOD_COLOR: Record<string, string> = {
  GET: "text-emerald-400",
  POST: "text-amber-400",
  PUT: "text-blue-400",
  PATCH: "text-violet-400",
  DELETE: "text-red-400",
  HEAD: "text-cyan-400",
  OPTIONS: "text-slate-400",
};

const BODY_TYPES = [
  { label: "None", value: "none" },
  { label: "JSON", value: "json" },
  { label: "Raw", value: "raw" },
  { label: "Form Data", value: "form-data" },
  { label: "URL Encoded", value: "x-www-form-urlencoded" },
];

interface HttpPaneProps {
  request: HttpRequest;
  collectionAuth: AuthConfig;
  requestVariables: KeyValuePair[];
  collectionVariables: KeyValuePair[];
  collectionScripts: {
    preRequestScript: string;
    testScript: string;
  };
  onRequestVariablesChange: (vars: KeyValuePair[]) => void;
  onChange: (patch: Partial<HttpRequest>) => void;
  history: HttpResponse[];
  onResponse: (r: HttpResponse) => void;
}

export function HttpPane({
  request,
  collectionAuth,
  requestVariables,
  collectionVariables,
  collectionScripts,
  onRequestVariablesChange,
  onChange,
  history,
  onResponse,
}: HttpPaneProps) {
  const [loading, setLoading] = useState(false);
  const [activeResponse, setActiveResponse] = useState<HttpResponse | null>(
    history[0] ?? null,
  );
  const [scriptLogs, setScriptLogs] = useState<string[]>([]);
  const [scriptTests, setScriptTests] = useState<Array<{ name: string; ok: boolean; error?: string }>>([]);

  const activeEnv = useEnvironmentStore((s) => s.getActiveEnvironment());
  const activeEnvironmentId = useEnvironmentStore((s) => s.activeEnvironmentId);
  const globals = useEnvironmentStore((s) => s.globals);

  const varMap = useMemo(() => {
    const map: Record<string, string> = {};
    // lower priority first so higher-priority scopes override
    for (const v of globals.variables) if (v.enabled && v.key) map[v.key] = v.value;
    for (const v of (activeEnv?.variables ?? [])) if (v.enabled && v.key) map[v.key] = v.value;
    for (const v of collectionVariables) if (v.enabled && v.key) map[v.key] = v.value;
    for (const v of requestVariables) if (v.enabled && v.key) map[v.key] = v.value;
    return map;
  }, [globals, activeEnv, collectionVariables, requestVariables]);

  const envSuggestions = useMemo(() => Object.keys(varMap), [varMap]);
  const setGlobalVariable = useEnvironmentStore((s) => s.setGlobalVariable);
  const setVariable = useEnvironmentStore((s) => s.setVariable);

  const resolve = useCallback(
    (str: string) => interpolate(str, activeEnv, globals, collectionVariables, requestVariables),
    [activeEnv, globals, collectionVariables, requestVariables],
  );

  function varsToMap(vars: KeyValuePair[]): Record<string, string> {
    const map: Record<string, string> = {};
    for (const v of vars) {
      if (v.enabled && v.key) map[v.key] = v.value;
    }
    return map;
  }

  function mapToVars(map: Record<string, string>, source: KeyValuePair[]): KeyValuePair[] {
    const byKey = new Map(source.map((v) => [v.key, v]));
    return Object.entries(map).map(([key, value]) => {
      const existing = byKey.get(key);
      return {
        id: existing?.id ?? crypto.randomUUID(),
        key,
        value,
        enabled: existing?.enabled ?? true,
        description: existing?.description,
      };
    });
  }

  async function send() {
    setLoading(true);
    setScriptLogs([]);
    setScriptTests([]);
    const start = Date.now();
    try {
      const preScript = [collectionScripts.preRequestScript, request.preRequestScript]
        .filter(Boolean)
        .join("\n");

      const preResult = executeSandboxScript({
        script: preScript,
        request: {
          method: request.method,
          url: request.url,
          headers: request.headers,
          params: request.params,
          body: request.body.raw ?? "",
          auth: request.auth,
        },
        scopes: {
          globals: varsToMap(globals.variables),
          environment: varsToMap(activeEnv?.variables ?? []),
          collection: varsToMap(collectionVariables),
          local: varsToMap(requestVariables),
        },
      });

      if (preResult.error) {
        setScriptLogs([`Script error: ${preResult.error}`, ...preResult.logs]);
      } else {
        setScriptLogs(preResult.logs);
      }

      onRequestVariablesChange(mapToVars(preResult.scopes.local, requestVariables));

      for (const [key, value] of Object.entries(preResult.scopes.globals)) {
        setGlobalVariable(key, value);
      }
      if (activeEnvironmentId) {
        for (const [key, value] of Object.entries(preResult.scopes.environment)) {
          setVariable(activeEnvironmentId, key, value);
        }
      }

      const resolvedUrl = resolve(preResult.request.url);

      // Build query params
      const params: Record<string, string> = {};
      for (const p of preResult.request.params.filter((p) => p.enabled && p.key)) {
        params[resolve(p.key)] = resolve(p.value);
      }

      // Build headers
      const headers: Record<string, string> = {};
      for (const h of preResult.request.headers.filter((h) => h.enabled && h.key)) {
        headers[resolve(h.key)] = resolve(h.value);
      }

      // Auth injection
      const effectiveAuth = request.auth.type === "none" ? collectionAuth : request.auth;
      if (effectiveAuth.type === "bearer" && effectiveAuth.bearer?.token) {
        headers["Authorization"] = `Bearer ${resolve(effectiveAuth.bearer.token)}`;
      } else if (effectiveAuth.type === "basic" && effectiveAuth.basic) {
        const creds = btoa(`${resolve(effectiveAuth.basic.username)}:${resolve(effectiveAuth.basic.password)}`);
        headers["Authorization"] = `Basic ${creds}`;
      } else if (effectiveAuth.type === "api-key" && effectiveAuth.apiKey) {
        const { key, value, addTo } = effectiveAuth.apiKey;
        if (addTo === "header") headers[resolve(key)] = resolve(value);
        else params[resolve(key)] = resolve(value);
      }

      // Body
      let data: string | FormData | undefined;
      if (request.body.type === "json" || request.body.type === "raw") {
        data = preResult.request.body ? resolve(preResult.request.body) : undefined;
        if (request.body.type === "json") headers["Content-Type"] = "application/json";
      } else if (request.body.type === "form-data") {
        const fd = new FormData();
        for (const pair of (request.body.formData ?? []).filter((p) => p.enabled)) {
          fd.append(resolve(pair.key), resolve(pair.value));
        }
        data = fd as unknown as FormData;
      } else if (request.body.type === "x-www-form-urlencoded") {
        const sp = new URLSearchParams();
        for (const pair of (request.body.urlEncoded ?? []).filter((p) => p.enabled)) {
          sp.append(resolve(pair.key), resolve(pair.value));
        }
        data = sp.toString();
        headers["Content-Type"] = "application/x-www-form-urlencoded";
      }

      // Build full URL with query params
      const urlObj = new URL(resolvedUrl.startsWith("http") ? resolvedUrl : `https://${resolvedUrl}`);
      for (const [k, v] of Object.entries(params)) {
        urlObj.searchParams.set(k, v);
      }
      const fullUrl = urlObj.toString();

      // Use Tauri native HTTP client (bypasses CORS); falls back to window.fetch in browser dev
      let fetchFn: typeof globalThis.fetch;
      try {
        fetchFn = tauriFetch as unknown as typeof globalThis.fetch;
      } catch {
        fetchFn = window.fetch.bind(window);
      }

      const fetchHeaders = new Headers();
      for (const [k, v] of Object.entries(headers)) {
        fetchHeaders.set(k, v);
      }

      const hasBody = data !== undefined && request.method !== "GET" && request.method !== "HEAD";
      const fetchRes = await fetchFn(fullUrl, {
        method: request.method,
        headers: fetchHeaders,
        body: hasBody ? (data instanceof FormData ? data : String(data)) : undefined,
      });

      const responseHeaders: Record<string, string> = {};
      fetchRes.headers.forEach((v, k) => { responseHeaders[k] = v; });

      const body = await fetchRes.text();
      const response: HttpResponse = {
        id: uuid(),
        status: fetchRes.status,
        statusText: fetchRes.statusText,
        headers: responseHeaders,
        body,
        size: new Blob([body]).size,
        duration: Date.now() - start,
        timestamp: Date.now(),
        url: fullUrl,
        method: request.method,
      };

      setActiveResponse(response);
      onResponse(response);

      const testScript = [collectionScripts.testScript, request.testScript]
        .filter(Boolean)
        .join("\n");
      const testResult = executeSandboxScript({
        script: testScript,
        request: preResult.request,
        scopes: preResult.scopes,
        response: {
          status: response.status,
          headers: response.headers,
          body: response.body,
        },
      });

      setScriptLogs((prev) => [...prev, ...testResult.logs]);
      if (testResult.error) {
        setScriptLogs((prev) => [...prev, `Test script error: ${testResult.error}`]);
      }
      setScriptTests(testResult.tests);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Request failed";
      const response: HttpResponse = {
        id: uuid(),
        status: 0,
        statusText: "Error",
        headers: {},
        body: message,
        size: new Blob([message]).size,
        duration: Date.now() - start,
        timestamp: Date.now(),
        url: resolve(request.url),
        method: request.method,
      };
      setActiveResponse(response);
      onResponse(response);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* URL Bar */}
      <div className="flex items-center gap-2 p-2 border-b border-border shrink-0">
        <Select
          value={request.method}
          options={HTTP_METHODS}
          onChange={(e) => onChange({ method: e.target.value as HttpRequest["method"] })}
          className={`w-24 shrink-0 font-bold ${METHOD_COLOR[request.method] ?? ""}`}
        />
        <VarInput
          value={request.url}
          onChange={(url) => onChange({ url })}
          suggestions={envSuggestions}
          variableMap={varMap}
          warnUnresolved
          placeholder="https://api.example.com/endpoint"
          className="flex-1"
          onKeyDown={(e) => e.key === "Enter" && send()}
        />
        <Button onClick={send} disabled={loading || !request.url} className="gap-1.5 shrink-0">
          <Send className="w-3.5 h-3.5" />
          Send
        </Button>
      </div>

      {/* Resizable split: request builder (top) / response (bottom) */}
      <div className="flex flex-col flex-1 overflow-hidden">
        {/* Request builder */}
        <div className="flex-1 min-h-0 overflow-hidden border-b border-border">
          <Tabs defaultTab="params" className="h-full">
            <TabsList className="px-2 shrink-0">
              <TabsTrigger value="params">
                Params{request.params.filter((p) => p.enabled && p.key).length > 0
                  ? ` (${request.params.filter((p) => p.enabled && p.key).length})`
                  : ""}
              </TabsTrigger>
              <TabsTrigger value="headers">
                Headers{request.headers.filter((h) => h.enabled && h.key).length > 0
                  ? ` (${request.headers.filter((h) => h.enabled && h.key).length})`
                  : ""}
              </TabsTrigger>
              <TabsTrigger value="body">Body</TabsTrigger>
              <TabsTrigger value="auth">Auth</TabsTrigger>
              <TabsTrigger value="scripts">Scripts</TabsTrigger>
            </TabsList>

            <TabsContent value="params" className="p-3 overflow-y-auto">
              <KeyValueEditor
                pairs={request.params}
                onChange={(params) => onChange({ params })}
                keyPlaceholder="Parameter"
              />
            </TabsContent>

            <TabsContent value="headers" className="p-3 overflow-y-auto">
              <KeyValueEditor
                pairs={request.headers}
                onChange={(headers) => onChange({ headers })}
                keyPlaceholder="Header"
              />
            </TabsContent>

            <TabsContent value="body" className="overflow-hidden flex flex-col h-full">
              <div className="flex items-center gap-3 px-3 py-2 border-b border-border shrink-0">
                <span className="text-xs text-muted-foreground">Body type:</span>
                <Select
                  value={request.body.type}
                  options={BODY_TYPES}
                  onChange={(e) =>
                    onChange({ body: { ...request.body, type: e.target.value as HttpRequest["body"]["type"] } })
                  }
                />
              </div>

              {(request.body.type === "json" || request.body.type === "raw") && (
                <div className="flex-1 overflow-hidden">
                  <CodeEditor
                    value={request.body.raw ?? ""}
                    onChange={(raw) => onChange({ body: { ...request.body, raw } })}
                    language={request.body.type === "json" ? "json" : "text"}
                    placeholder={request.body.type === "json" ? '{\n  "key": "value"\n}' : ""}
                    minHeight="100%"
                  />
                </div>
              )}

              {request.body.type === "form-data" && (
                <div className="p-3 overflow-y-auto">
                  <KeyValueEditor
                    pairs={request.body.formData ?? []}
                    onChange={(formData) => onChange({ body: { ...request.body, formData } })}
                    keyPlaceholder="Field name"
                    valuePlaceholder="Value"
                  />
                </div>
              )}

              {request.body.type === "x-www-form-urlencoded" && (
                <div className="p-3 overflow-y-auto">
                  <KeyValueEditor
                    pairs={request.body.urlEncoded ?? []}
                    onChange={(urlEncoded) => onChange({ body: { ...request.body, urlEncoded } })}
                    keyPlaceholder="Key"
                    valuePlaceholder="Value"
                  />
                </div>
              )}

              {request.body.type === "none" && (
                <div className="flex items-center justify-center flex-1 text-xs text-muted-foreground">
                  This request has no body.
                </div>
              )}
            </TabsContent>

            <TabsContent value="auth" className="p-3 overflow-y-auto">
              <AuthEditor auth={request.auth} onChange={(auth) => onChange({ auth })} />
            </TabsContent>

            <TabsContent value="scripts" className="overflow-hidden flex flex-col gap-0 h-full">
              <div className="flex-1 flex flex-col overflow-hidden">
                <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground shrink-0">Pre-request Script</div>
                <div className="flex-1 overflow-hidden">
                  <CodeEditor
                    value={request.preRequestScript}
                    onChange={(preRequestScript) => onChange({ preRequestScript })}
                    placeholder="// pm.environment.set('token', 'abc');"
                    minHeight="100px"
                  />
                </div>
                <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground shrink-0">Test Script</div>
                <div className="flex-1 overflow-hidden">
                  <CodeEditor
                    value={request.testScript}
                    onChange={(testScript) => onChange({ testScript })}
                    placeholder="// pm.test('Status is 200', () => pm.response.to.have.status(200));"
                    minHeight="100px"
                  />
                </div>
                <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground shrink-0">Local Variables</div>
                <div className="px-3 pb-2 max-h-28 overflow-y-auto">
                  <KeyValueEditor
                    pairs={requestVariables}
                    onChange={onRequestVariablesChange}
                    keyPlaceholder="localKey"
                    valuePlaceholder="value"
                  />
                </div>
                <div className="px-3 pt-2 pb-1 text-xs text-muted-foreground shrink-0">Script Console</div>
                <div className="mx-3 mb-2 rounded border border-border bg-background p-2 text-[11px] font-mono h-24 overflow-y-auto">
                  {scriptLogs.length === 0 ? "No logs yet." : scriptLogs.join("\n")}
                </div>
                <div className="px-3 pb-2 text-[11px] text-muted-foreground">
                  {scriptTests.length > 0
                    ? `${scriptTests.filter((test) => test.ok).length} passed, ${scriptTests.filter((test) => !test.ok).length} failed`
                    : "No tests executed yet."}
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* Response panel */}
        <div className="h-64 shrink-0 overflow-hidden">
          <ResponsePanel
            response={activeResponse}
            loading={loading}
            history={history}
            onSelectHistory={setActiveResponse}
          />
        </div>
      </div>
    </div>
  );
}

// ── Auth sub-editor ──────────────────────────────────────────────────────────

const AUTH_TYPES = [
  { label: "No Auth", value: "none" },
  { label: "Bearer Token", value: "bearer" },
  { label: "Basic Auth", value: "basic" },
  { label: "API Key", value: "api-key" },
];

function AuthEditor({ auth, onChange }: { auth: AuthConfig; onChange: (a: AuthConfig) => void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <span className="text-xs text-muted-foreground w-16 shrink-0">Type</span>
        <Select
          value={auth.type}
          options={AUTH_TYPES}
          onChange={(e) => onChange({ type: e.target.value as AuthConfig["type"] })}
        />
      </div>

      {auth.type === "bearer" && (
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground w-16 shrink-0">Token</span>
          <Input
            value={auth.bearer?.token ?? ""}
            onChange={(e) => onChange({ ...auth, bearer: { token: e.target.value } })}
            placeholder="{{token}}"
            className="flex-1"
          />
        </div>
      )}

      {auth.type === "basic" && (
        <>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Username</span>
            <Input
              value={auth.basic?.username ?? ""}
              onChange={(e) =>
                onChange({ ...auth, basic: { ...auth.basic, username: e.target.value, password: auth.basic?.password ?? "" } })
              }
              placeholder="username"
              className="flex-1"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Password</span>
            <Input
              type="password"
              value={auth.basic?.password ?? ""}
              onChange={(e) =>
                onChange({ ...auth, basic: { ...auth.basic, password: e.target.value, username: auth.basic?.username ?? "" } })
              }
              placeholder="password"
              className="flex-1"
            />
          </div>
        </>
      )}

      {auth.type === "api-key" && (
        <>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Key</span>
            <Input
              value={auth.apiKey?.key ?? ""}
              onChange={(e) =>
                onChange({ ...auth, apiKey: { ...auth.apiKey, key: e.target.value, value: auth.apiKey?.value ?? "", addTo: auth.apiKey?.addTo ?? "header" } })
              }
              placeholder="X-API-Key"
              className="flex-1"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Value</span>
            <Input
              value={auth.apiKey?.value ?? ""}
              onChange={(e) =>
                onChange({ ...auth, apiKey: { ...auth.apiKey, value: e.target.value, key: auth.apiKey?.key ?? "", addTo: auth.apiKey?.addTo ?? "header" } })
              }
              placeholder="{{apiKey}}"
              className="flex-1"
            />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground w-16 shrink-0">Add to</span>
            <Select
              value={auth.apiKey?.addTo ?? "header"}
              options={[{ label: "Header", value: "header" }, { label: "Query Param", value: "query" }]}
              onChange={(e) =>
                onChange({ ...auth, apiKey: { ...auth.apiKey, addTo: e.target.value as "header" | "query", key: auth.apiKey?.key ?? "", value: auth.apiKey?.value ?? "" } })
              }
            />
          </div>
        </>
      )}
    </div>
  );
}
