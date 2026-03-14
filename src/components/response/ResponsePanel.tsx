import { useState } from "react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/Tabs";
import { Badge } from "@/components/ui/Badge";
import { CodeEditor } from "@/components/shared/CodeEditor";
import { formatBytes, formatDuration, prettyJSON, statusColor, cn } from "@/lib/utils";
import type { HttpResponse } from "@/types/request";

interface ResponsePanelProps {
  response: HttpResponse | null;
  loading?: boolean;
  history?: HttpResponse[];
  onSelectHistory?: (r: HttpResponse) => void;
}

function statusVariant(status: number): "success" | "warning" | "error" | "info" {
  if (status >= 500) return "error";
  if (status >= 400) return "warning";
  if (status >= 300) return "info";
  return "success";
}

export function ResponsePanel({ response, loading, history = [], onSelectHistory }: ResponsePanelProps) {
  const [tab, setTab] = useState("body");

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground text-xs gap-2">
        <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        Sending request…
      </div>
    );
  }

  if (!response) {
    return (
      <div className="flex items-center justify-center h-full text-muted-foreground text-xs">
        Send a request to see the response here.
      </div>
    );
  }

  const prettyBody = prettyJSON(response.body);

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Status bar */}
      <div className="flex items-center gap-3 px-3 py-1.5 border-b border-border shrink-0">
        <Badge variant={statusVariant(response.status)}>
          {response.status} {response.statusText}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {formatDuration(response.duration)}
        </span>
        <span className="text-xs text-muted-foreground">
          {formatBytes(response.size)}
        </span>
        <span className="text-xs text-muted-foreground ml-auto">
          {new Date(response.timestamp).toLocaleTimeString()}
        </span>
      </div>

      <Tabs value={tab} onValueChange={setTab} className="flex-1 overflow-hidden">
        <TabsList className="px-2">
          <TabsTrigger value="body">Body</TabsTrigger>
          <TabsTrigger value="headers">
            Headers ({Object.keys(response.headers).length})
          </TabsTrigger>
          <TabsTrigger value="raw">Raw</TabsTrigger>
          {history.length > 0 && <TabsTrigger value="history">History ({history.length})</TabsTrigger>}
        </TabsList>

        <TabsContent value="body" className="overflow-auto h-full">
          <CodeEditor value={prettyBody} readOnly language="json" minHeight="100%" />
        </TabsContent>

        <TabsContent value="headers" className="overflow-auto p-3 h-full">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-muted-foreground border-b border-border">
                <th className="text-left pb-1.5 font-medium">Name</th>
                <th className="text-left pb-1.5 font-medium">Value</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(response.headers).map(([k, v]) => (
                <tr key={k} className="border-b border-border/50">
                  <td className="py-1 pr-4 text-muted-foreground selectable">{k}</td>
                  <td className="py-1 selectable break-all">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TabsContent>

        <TabsContent value="raw" className="overflow-auto h-full">
          <CodeEditor value={response.body} readOnly minHeight="100%" />
        </TabsContent>

        <TabsContent value="history" className="overflow-y-auto p-2 h-full">
          <div className="flex flex-col gap-1">
            {history.map((h) => (
              <button
                key={h.id}
                onClick={() => onSelectHistory?.(h)}
                className={cn(
                  "flex flex-col gap-0.5 p-2 rounded text-xs text-left hover:bg-accent transition-colors w-full",
                  h.id === response.id && "bg-accent",
                )}
              >
                <div className="flex items-center gap-3">
                  <Badge variant={statusVariant(h.status)} className="shrink-0">
                    {h.status}
                  </Badge>
                  {h.method && (
                    <span className="font-bold text-muted-foreground">{h.method}</span>
                  )}
                  <span className="text-muted-foreground">{formatDuration(h.duration)}</span>
                  <span className="text-muted-foreground">{formatBytes(h.size)}</span>
                  <span className="ml-auto text-muted-foreground shrink-0">
                    {new Date(h.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                {h.url && (
                  <span className="text-[10px] text-muted-foreground truncate selectable">{h.url}</span>
                )}
              </button>
            ))}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
