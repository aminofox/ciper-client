import { useState, useCallback } from "react";
import { v4 as uuid } from "uuid";
import { Send, RefreshCw } from "lucide-react";
import axios from "axios";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/Tabs";
import { KeyValueEditor } from "@/components/shared/KeyValueEditor";
import { CodeEditor } from "@/components/shared/CodeEditor";
import { ResponsePanel } from "@/components/response/ResponsePanel";
import { useEnvironmentStore } from "@/store/environmentStore";
import { interpolate } from "@/types/environment";
import type { GraphQLRequest, HttpResponse, KeyValuePair } from "@/types/request";

interface GraphQLPaneProps {
  request: GraphQLRequest;
  requestVariables: KeyValuePair[];
  collectionVariables: KeyValuePair[];
  onChange: (patch: Partial<GraphQLRequest>) => void;
  history: HttpResponse[];
  onResponse: (r: HttpResponse) => void;
}

export function GraphQLPane({
  request,
  requestVariables,
  collectionVariables,
  onChange,
  history,
  onResponse,
}: GraphQLPaneProps) {
  const [loading, setLoading] = useState(false);
  const [introspecting, setIntrospecting] = useState(false);
  const [schema, setSchema] = useState<string | null>(null);
  const [activeResponse, setActiveResponse] = useState<HttpResponse | null>(history[0] ?? null);

  const activeEnv = useEnvironmentStore((s) => s.getActiveEnvironment());
  const globals = useEnvironmentStore((s) => s.globals);
  const resolve = useCallback(
    (str: string) => interpolate(str, activeEnv, globals, collectionVariables, requestVariables),
    [activeEnv, globals, collectionVariables, requestVariables],
  );

  async function send() {
    if (!request.url || !request.query) return;
    setLoading(true);
    const start = Date.now();
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      for (const h of request.headers.filter((h) => h.enabled && h.key)) {
        headers[resolve(h.key)] = resolve(h.value);
      }

      let variables: Record<string, unknown> = {};
      try {
        variables = JSON.parse(request.variables || "{}");
      } catch {
        // ignore parse errors; send empty
      }

      const res = await axios.post(
        resolve(request.url),
        { query: request.query, variables },
        { headers, validateStatus: () => true, responseType: "text", transformResponse: [(d) => d] },
      );

      const body = typeof res.data === "string" ? res.data : JSON.stringify(res.data);
      const responseHeaders: Record<string, string> = {};
      for (const [k, v] of Object.entries(res.headers)) {
        responseHeaders[k] = Array.isArray(v) ? v.join(", ") : String(v);
      }

      const response: HttpResponse = {
        id: uuid(),
        status: res.status,
        statusText: res.statusText,
        headers: responseHeaders,
        body,
        size: new Blob([body]).size,
        duration: Date.now() - start,
        timestamp: Date.now(),
      };
      setActiveResponse(response);
      onResponse(response);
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
      };
      setActiveResponse(response);
      onResponse(response);
    } finally {
      setLoading(false);
    }
  }

  async function introspect() {
    if (!request.url) return;
    setIntrospecting(true);
    try {
      const introspectionQuery = `
        query IntrospectionQuery {
          __schema {
            types { name kind description fields { name type { name kind ofType { name kind } } } }
          }
        }
      `;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      for (const h of request.headers.filter((h) => h.enabled && h.key)) {
        headers[resolve(h.key)] = resolve(h.value);
      }
      const res = await axios.post(
        resolve(request.url),
        { query: introspectionQuery },
        { headers, validateStatus: () => true },
      );
      setSchema(JSON.stringify(res.data, null, 2));
    } catch (err) {
      setSchema(err instanceof Error ? err.message : "Introspection failed");
    } finally {
      setIntrospecting(false);
    }
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* URL Bar */}
      <div className="flex items-center gap-2 p-2 border-b border-border shrink-0">
        <span className="text-xs font-semibold text-purple-400 px-2 py-1 bg-purple-900/30 rounded shrink-0">
          GraphQL
        </span>
        <Input
          value={request.url}
          onChange={(e) => onChange({ url: e.target.value })}
          placeholder="https://api.example.com/graphql"
          className="flex-1"
        />
        <Button
          variant="outline"
          size="sm"
          onClick={introspect}
          disabled={introspecting || !request.url}
          className="gap-1 shrink-0"
        >
          <RefreshCw className={`w-3 h-3 ${introspecting ? "animate-spin" : ""}`} />
          Introspect
        </Button>
        <Button onClick={send} disabled={loading || !request.url} className="gap-1.5 shrink-0">
          <Send className="w-3.5 h-3.5" />
          Send
        </Button>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Left: query + variables */}
        <div className="flex-1 flex flex-col overflow-hidden border-r border-border">
          <Tabs defaultTab="query" className="h-full">
            <TabsList className="px-2 shrink-0">
              <TabsTrigger value="query">Query</TabsTrigger>
              <TabsTrigger value="variables">Variables</TabsTrigger>
              <TabsTrigger value="headers">Headers</TabsTrigger>
              {schema && <TabsTrigger value="schema">Schema</TabsTrigger>}
            </TabsList>

            <TabsContent value="query" className="overflow-hidden flex-1">
              <CodeEditor
                value={request.query}
                onChange={(query) => onChange({ query })}
                placeholder={"query {\n  users {\n    id\n    name\n  }\n}"}
                minHeight="100%"
              />
            </TabsContent>

            <TabsContent value="variables" className="overflow-hidden flex-1">
              <CodeEditor
                value={request.variables}
                onChange={(variables) => onChange({ variables })}
                language="json"
                placeholder='{\n  "id": "123"\n}'
                minHeight="100%"
              />
            </TabsContent>

            <TabsContent value="headers" className="p-3 overflow-y-auto">
              <KeyValueEditor
                pairs={request.headers}
                onChange={(headers) => onChange({ headers })}
                keyPlaceholder="Header"
              />
            </TabsContent>

            {schema && (
              <TabsContent value="schema" className="overflow-hidden flex-1">
                <CodeEditor value={schema} readOnly language="json" minHeight="100%" />
              </TabsContent>
            )}
          </Tabs>
        </div>

        {/* Right: response */}
        <div className="w-1/2 overflow-hidden">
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
