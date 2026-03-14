import { useState, useRef, useCallback, useEffect } from "react";
import { v4 as uuid } from "uuid";
import { Send, Plug, PlugZap, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/Tabs";
import { KeyValueEditor } from "@/components/shared/KeyValueEditor";
import { useEnvironmentStore } from "@/store/environmentStore";
import { interpolate } from "@/types/environment";
import { cn } from "@/lib/utils";
import type { WebSocketRequest, WebSocketMessage } from "@/types/request";

const MESSAGE_TYPES = [
  { label: "Text", value: "text" },
  { label: "JSON", value: "json" },
];

type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";

interface WebSocketPaneProps {
  request: WebSocketRequest;
  onChange: (patch: Partial<WebSocketRequest>) => void;
}

export function WebSocketPane({ request, onChange }: WebSocketPaneProps) {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryCountRef = useRef(0);

  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [messages, setMessages] = useState<WebSocketMessage[]>([]);
  const [messageText, setMessageText] = useState("");
  const [messageType, setMessageType] = useState<"text" | "json">("text");
  const [error, setError] = useState<string | null>(null);

  const activeEnv = useEnvironmentStore((s) => s.getActiveEnvironment());
  const globals = useEnvironmentStore((s) => s.globals);
  const resolve = useCallback((str: string) => interpolate(str, activeEnv, globals), [activeEnv, globals]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  function pushMessage(msg: Omit<WebSocketMessage, "id" | "timestamp">) {
    setMessages((prev) => [
      ...prev,
      { ...msg, id: uuid(), timestamp: Date.now() },
    ]);
  }

  function connect() {
    if (wsRef.current) {
      wsRef.current.close();
    }
    setError(null);
    setStatus("connecting");

    const resolvedUrl = resolve(request.url);

    try {
      // Build headers into a custom subprotocol or URL params if needed
      const ws = new WebSocket(resolvedUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        retryCountRef.current = 0;
        setStatus("connected");
        pushMessage({ direction: "received", data: "Connected", type: "text" });
      };

      ws.onmessage = (event) => {
        const data = typeof event.data === "string" ? event.data : "[binary data]";
        let type: WebSocketMessage["type"] = "text";
        try {
          JSON.parse(data);
          type = "json";
        } catch {
          // not JSON
        }
        pushMessage({ direction: "received", data, type });
      };

      ws.onerror = () => {
        setError("Connection error");
        setStatus("error");
      };

      ws.onclose = (ev) => {
        setStatus("disconnected");
        pushMessage({ direction: "received", data: `Disconnected (code=${ev.code})`, type: "text" });
        wsRef.current = null;

        // Auto-reconnect
        if (request.reconnect && retryCountRef.current < request.reconnectMaxRetries) {
          retryCountRef.current++;
          reconnectTimerRef.current = setTimeout(connect, request.reconnectDelay);
        }
      };
    } catch (err) {
      setStatus("error");
      setError(err instanceof Error ? err.message : "Failed to connect");
    }
  }

  function disconnect() {
    if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
    retryCountRef.current = request.reconnectMaxRetries; // prevent auto-reconnect
    wsRef.current?.close();
    wsRef.current = null;
    setStatus("disconnected");
  }

  function sendMessage() {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !messageText.trim()) return;
    wsRef.current.send(messageText);
    pushMessage({ direction: "sent", data: messageText, type: messageType });
    setMessageText("");
  }

  const statusConfig: Record<ConnectionStatus, { label: string; variant: "success" | "warning" | "error" | "info" | "default" }> = {
    disconnected: { label: "Disconnected", variant: "default" },
    connecting: { label: "Connecting…", variant: "info" },
    connected: { label: "Connected", variant: "success" },
    error: { label: "Error", variant: "error" },
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* URL bar */}
      <div className="flex items-center gap-2 p-2 border-b border-border shrink-0">
        <span className="text-xs font-semibold text-cyan-400 px-2 py-1 bg-cyan-900/30 rounded shrink-0">WS</span>
        <Input
          value={request.url}
          onChange={(e) => onChange({ url: e.target.value })}
          placeholder="wss://echo.websocket.org"
          className="flex-1"
          disabled={status === "connected" || status === "connecting"}
        />
        {status === "connected" || status === "connecting" ? (
          <Button variant="destructive" size="sm" onClick={disconnect} className="gap-1 shrink-0">
            <PlugZap className="w-3 h-3" />
            Disconnect
          </Button>
        ) : (
          <Button onClick={connect} disabled={!request.url} className="gap-1 shrink-0">
            <Plug className="w-3 h-3" />
            Connect
          </Button>
        )}
        <Badge variant={statusConfig[status].variant}>{statusConfig[status].label}</Badge>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Left: config tabs */}
        <div className="w-52 shrink-0 border-r border-border overflow-y-auto">
          <Tabs defaultTab="connection" className="h-full">
            <TabsList className="px-2">
              <TabsTrigger value="connection">Config</TabsTrigger>
              <TabsTrigger value="headers">Headers</TabsTrigger>
            </TabsList>

            <TabsContent value="connection" className="p-3 flex flex-col gap-3">
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={request.reconnect}
                  onChange={(e) => onChange({ reconnect: e.target.checked })}
                  className="accent-primary"
                />
                Auto-reconnect
              </label>
              {request.reconnect && (
                <>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">Delay (ms)</span>
                    <Input
                      type="number"
                      value={request.reconnectDelay}
                      onChange={(e) => onChange({ reconnectDelay: Number(e.target.value) })}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-muted-foreground">Max retries</span>
                    <Input
                      type="number"
                      value={request.reconnectMaxRetries}
                      onChange={(e) => onChange({ reconnectMaxRetries: Number(e.target.value) })}
                    />
                  </div>
                </>
              )}
            </TabsContent>

            <TabsContent value="headers" className="p-3">
              <p className="text-xs text-muted-foreground mb-2">
                Browser WebSocket doesn't support custom headers. Use URL query params instead.
              </p>
              <KeyValueEditor
                pairs={request.headers}
                onChange={(headers) => onChange({ headers })}
                keyPlaceholder="Param"
              />
            </TabsContent>
          </Tabs>
        </div>

        {/* Right: message log + composer */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Message log */}
          <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1 selectable">
            {error && (
              <div className="text-xs text-red-400 bg-red-900/20 rounded px-2 py-1">{error}</div>
            )}
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col rounded px-2 py-1.5 text-xs max-w-full",
                  msg.direction === "sent"
                    ? "bg-blue-900/30 self-end items-end"
                    : "bg-muted self-start items-start",
                )}
              >
                <span className="text-muted-foreground text-[10px] mb-0.5">
                  {msg.direction === "sent" ? "▲ Sent" : "▼ Received"} ·{" "}
                  {new Date(msg.timestamp).toLocaleTimeString()}
                </span>
                <pre className="whitespace-pre-wrap break-all font-mono">{msg.data}</pre>
              </div>
            ))}
          </div>

          {/* Message composer */}
          <div className="flex items-center gap-2 p-2 border-t border-border shrink-0">
            <Select
              value={messageType}
              options={MESSAGE_TYPES}
              onChange={(e) => setMessageType(e.target.value as typeof messageType)}
              className="w-20 shrink-0"
            />
            <Input
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
              placeholder={messageType === "json" ? '{"event": "ping"}' : "Hello, server!"}
              className="flex-1"
              onKeyDown={(e) => e.key === "Enter" && sendMessage()}
              disabled={status !== "connected"}
            />
            <Button
              onClick={sendMessage}
              disabled={status !== "connected" || !messageText.trim()}
              size="sm"
              className="gap-1 shrink-0"
            >
              <Send className="w-3 h-3" />
              Send
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMessages([])}
              title="Clear log"
            >
              <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
