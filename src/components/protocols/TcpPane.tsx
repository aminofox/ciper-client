import { useState, useRef, useCallback, useEffect } from "react";
import { v4 as uuid } from "uuid";
import { Send, Plug, PlugZap, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { useEnvironmentStore } from "@/store/environmentStore";
import { interpolate } from "@/types/environment";
import { cn } from "@/lib/utils";
import type { TcpRequest, TcpMessage } from "@/types/request";

/**
 * Raw TCP in a browser is not possible natively (no raw socket API).
 * The app uses a WebSocket relay proxy running locally:
 *   ws://localhost:50053 — acts as a TCP bridge.
 *
 * Relay message format:
 *   SEND: { type: "connect", host, port } | { type: "send", data, encoding }
 *   RECV: { type: "connected" } | { type: "data", data } | { type: "error", message } | { type: "closed" }
 */
const TCP_PROXY_URL = "ws://localhost:50053";

type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";

interface TcpPaneProps {
  request: TcpRequest;
  onChange: (patch: Partial<TcpRequest>) => void;
}

export function TcpPane({ request, onChange }: TcpPaneProps) {
  const wsRef = useRef<WebSocket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [messages, setMessages] = useState<TcpMessage[]>([]);
  const [messageText, setMessageText] = useState("");
  const [hexView, setHexView] = useState(false);
  const [proxyConnected, setProxyConnected] = useState(false);

  const activeEnv = useEnvironmentStore((s) => s.getActiveEnvironment());
  const globals = useEnvironmentStore((s) => s.globals);
  const resolve = useCallback((str: string) => interpolate(str, activeEnv, globals), [activeEnv, globals]);

  useEffect(() => {
    return () => { wsRef.current?.close(); };
  }, []);

  function pushMessage(msg: Omit<TcpMessage, "id" | "timestamp">) {
    setMessages((prev) => [...prev, { ...msg, id: uuid(), timestamp: Date.now() }]);
  }

  function connect() {
    if (wsRef.current) wsRef.current.close();
    setStatus("connecting");

    const ws = new WebSocket(TCP_PROXY_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      setProxyConnected(true);
      // Ask proxy to open TCP connection
      ws.send(JSON.stringify({
        type: "connect",
        host: resolve(request.host),
        port: request.port,
      }));
    };

    ws.onclose = () => {
      setProxyConnected(false);
      setStatus("disconnected");
      wsRef.current = null;
    };

    ws.onerror = () => {
      setStatus("error");
      pushMessage({ direction: "received", data: "TCP proxy not reachable at ws://localhost:50053", hexView: false });
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type: "connected" | "data" | "error" | "closed";
          data?: string;
          message?: string;
        };

        if (msg.type === "connected") {
          setStatus("connected");
          pushMessage({ direction: "received", data: `Connected to ${request.host}:${request.port}`, hexView: false });
        } else if (msg.type === "data") {
          pushMessage({ direction: "received", data: msg.data ?? "", hexView });
        } else if (msg.type === "error") {
          setStatus("error");
          pushMessage({ direction: "received", data: msg.message ?? "Error", hexView: false });
        } else if (msg.type === "closed") {
          setStatus("disconnected");
          pushMessage({ direction: "received", data: "Connection closed", hexView: false });
        }
      } catch {
        // ignore
      }
    };
  }

  function disconnect() {
    wsRef.current?.close();
    wsRef.current = null;
    setStatus("disconnected");
  }

  function sendMessage() {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN || !messageText.trim()) return;
    wsRef.current.send(JSON.stringify({
      type: "send",
      data: messageText,
      encoding: request.encoding,
    }));
    pushMessage({ direction: "sent", data: messageText, hexView });
    setMessageText("");
  }

  function toHex(str: string): string {
    return Array.from(str)
      .map((c) => c.charCodeAt(0).toString(16).padStart(2, "0"))
      .join(" ");
  }

  const statusConfig: Record<ConnectionStatus, { label: string; variant: "success" | "warning" | "error" | "info" | "default" }> = {
    disconnected: { label: "Disconnected", variant: "default" },
    connecting: { label: "Connecting…", variant: "info" },
    connected: { label: "Connected", variant: "success" },
    error: { label: "Error", variant: "error" },
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 p-2 border-b border-border shrink-0 flex-wrap">
        <span className="text-xs font-semibold text-yellow-400 px-2 py-1 bg-yellow-900/30 rounded shrink-0">
          TCP
        </span>
        <Input
          value={request.host}
          onChange={(e) => onChange({ host: e.target.value })}
          placeholder="localhost"
          className="flex-1 min-w-28"
          disabled={status === "connected" || status === "connecting"}
        />
        <Input
          type="number"
          value={request.port}
          onChange={(e) => onChange({ port: Number(e.target.value) })}
          placeholder="8080"
          className="w-20 shrink-0"
          disabled={status === "connected" || status === "connecting"}
        />
        <Select
          value={request.encoding}
          options={[
            { label: "UTF-8", value: "utf8" },
            { label: "Hex", value: "hex" },
            { label: "Base64", value: "base64" },
          ]}
          onChange={(e) => onChange({ encoding: e.target.value as TcpRequest["encoding"] })}
          className="w-24 shrink-0"
        />
        {status === "connected" || status === "connecting" ? (
          <Button variant="destructive" size="sm" onClick={disconnect} className="gap-1 shrink-0">
            <PlugZap className="w-3 h-3" />
            Disconnect
          </Button>
        ) : (
          <Button onClick={connect} disabled={!request.host || !request.port} className="gap-1 shrink-0">
            <Plug className="w-3 h-3" />
            Connect
          </Button>
        )}
        <Badge variant={statusConfig[status].variant}>{statusConfig[status].label}</Badge>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground ml-auto">
          <input
            type="checkbox"
            checked={hexView}
            onChange={(e) => setHexView(e.target.checked)}
            className="accent-primary"
          />
          Hex view
        </label>
      </div>

      {/* Message log */}
      <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1 selectable">
        {!proxyConnected && (
          <div className="text-xs text-yellow-400 bg-yellow-900/20 rounded px-2 py-1.5">
            TCP proxy not running. Start it with: <code className="font-mono">npm run grpc-sidecar</code>
            <br />
            (the sidecar also handles TCP proxying on port 50053)
          </div>
        )}
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={cn(
              "flex flex-col rounded px-2 py-1.5 text-xs",
              msg.direction === "sent"
                ? "bg-yellow-900/30 self-end items-end"
                : "bg-muted self-start items-start",
            )}
          >
            <span className="text-muted-foreground text-[10px] mb-0.5">
              {msg.direction === "sent" ? "▲ Sent" : "▼ Received"} ·{" "}
              {new Date(msg.timestamp).toLocaleTimeString()}
            </span>
            <pre className="whitespace-pre-wrap break-all font-mono">
              {hexView && msg.direction !== "received" ? toHex(msg.data) : msg.data}
            </pre>
          </div>
        ))}
      </div>

      {/* Composer */}
      <div className="flex items-center gap-2 p-2 border-t border-border shrink-0">
        <Input
          value={messageText}
          onChange={(e) => setMessageText(e.target.value)}
          placeholder={request.encoding === "hex" ? "48 65 6c 6c 6f" : "Hello, server!"}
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
        <Button variant="ghost" size="icon" onClick={() => setMessages([])}>
          <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
        </Button>
      </div>
    </div>
  );
}
