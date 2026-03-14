import { useState, useRef, useCallback, useEffect } from "react";
import { v4 as uuid } from "uuid";
import { Send, Plug, PlugZap, Trash2, Plus } from "lucide-react";
import { io, Socket } from "socket.io-client";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/Tabs";
import { KeyValueEditor } from "@/components/shared/KeyValueEditor";
import { useEnvironmentStore } from "@/store/environmentStore";
import { interpolate } from "@/types/environment";
import { cn } from "@/lib/utils";
import type { SocketIORequest, SocketIOMessage } from "@/types/request";

type ConnectionStatus = "disconnected" | "connecting" | "connected" | "error";

interface SocketIOPaneProps {
  request: SocketIORequest;
  onChange: (patch: Partial<SocketIORequest>) => void;
}

export function SocketIOPane({ request, onChange }: SocketIOPaneProps) {
  const socketRef = useRef<Socket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>("disconnected");
  const [messages, setMessages] = useState<SocketIOMessage[]>([]);
  const [eventName, setEventName] = useState("message");
  const [payload, setPayload] = useState("");
  const [listenEvents, setListenEvents] = useState<string[]>(["message"]);
  const [newListenEvent, setNewListenEvent] = useState("");

  const activeEnv = useEnvironmentStore((s) => s.getActiveEnvironment());
  const globals = useEnvironmentStore((s) => s.globals);
  const resolve = useCallback((str: string) => interpolate(str, activeEnv, globals), [activeEnv, globals]);

  useEffect(() => {
    return () => { socketRef.current?.disconnect(); };
  }, []);

  function pushMessage(msg: Omit<SocketIOMessage, "id" | "timestamp">) {
    setMessages((prev) => [...prev, { ...msg, id: uuid(), timestamp: Date.now() }]);
  }

  function connect() {
    socketRef.current?.disconnect();
    setStatus("connecting");

    const auth: Record<string, string> = {};
    for (const [k, v] of Object.entries(request.auth)) {
      auth[resolve(k)] = resolve(v);
    }

    const queryParams: Record<string, string> = {};
    for (const p of request.query.filter((p) => p.enabled && p.key)) {
      queryParams[resolve(p.key)] = resolve(p.value);
    }

    const socket = io(resolve(request.url), {
      path: request.namespace ? undefined : "/socket.io",
      transports: [request.transport],
      auth,
      query: queryParams,
      autoConnect: false,
    });

    socketRef.current = socket;

    socket.on("connect", () => {
      setStatus("connected");
      pushMessage({ direction: "received", event: "connect", data: "Connected" });
    });

    socket.on("disconnect", (reason) => {
      setStatus("disconnected");
      pushMessage({ direction: "received", event: "disconnect", data: reason });
    });

    socket.on("connect_error", (err) => {
      setStatus("error");
      pushMessage({ direction: "received", event: "connect_error", data: err.message });
    });

    // Attach dynamic event listeners
    for (const ev of listenEvents) {
      socket.on(ev, (data: unknown) => {
        pushMessage({
          direction: "received",
          event: ev,
          data: typeof data === "string" ? data : JSON.stringify(data, null, 2),
        });
      });
    }

    socket.connect();
  }

  function disconnect() {
    socketRef.current?.disconnect();
    socketRef.current = null;
    setStatus("disconnected");
  }

  function sendEvent() {
    if (!socketRef.current?.connected || !eventName) return;
    let data: unknown = payload;
    try { data = JSON.parse(payload); } catch { /* send as string */ }
    socketRef.current.emit(eventName, data);
    pushMessage({ direction: "sent", event: eventName, data: payload });
    setPayload("");
  }

  function addListenEvent() {
    if (!newListenEvent.trim() || listenEvents.includes(newListenEvent.trim())) return;
    const ev = newListenEvent.trim();
    setListenEvents((prev) => [...prev, ev]);
    setNewListenEvent("");
    // If already connected, attach listener immediately
    if (socketRef.current?.connected) {
      socketRef.current.on(ev, (data: unknown) => {
        pushMessage({
          direction: "received",
          event: ev,
          data: typeof data === "string" ? data : JSON.stringify(data, null, 2),
        });
      });
    }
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
        <span className="text-xs font-semibold text-orange-400 px-2 py-1 bg-orange-900/30 rounded shrink-0">
          Socket.io
        </span>
        <Input
          value={request.url}
          onChange={(e) => onChange({ url: e.target.value })}
          placeholder="http://localhost:3000"
          className="flex-1"
          disabled={status !== "disconnected"}
        />
        <Input
          value={request.namespace}
          onChange={(e) => onChange({ namespace: e.target.value })}
          placeholder="/namespace"
          className="w-28 shrink-0"
          disabled={status !== "disconnected"}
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
        {/* Config panel */}
        <div className="w-56 shrink-0 border-r border-border overflow-y-auto">
          <Tabs defaultTab="listeners" className="h-full">
            <TabsList className="px-2">
              <TabsTrigger value="listeners">Listeners</TabsTrigger>
              <TabsTrigger value="options">Options</TabsTrigger>
            </TabsList>

            <TabsContent value="listeners" className="p-3 flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">Events to listen for:</p>
              {listenEvents.map((ev) => (
                <div key={ev} className="flex items-center gap-1.5">
                  <span className="flex-1 text-xs font-mono bg-muted rounded px-2 py-1">{ev}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setListenEvents((prev) => prev.filter((e) => e !== ev))}
                  >
                    <Trash2 className="w-3 h-3 text-muted-foreground" />
                  </Button>
                </div>
              ))}
              <div className="flex items-center gap-1.5 mt-1">
                <Input
                  value={newListenEvent}
                  onChange={(e) => setNewListenEvent(e.target.value)}
                  placeholder="event name"
                  className="flex-1"
                  onKeyDown={(e) => e.key === "Enter" && addListenEvent()}
                />
                <Button variant="ghost" size="icon" onClick={addListenEvent}>
                  <Plus className="w-3 h-3" />
                </Button>
              </div>
            </TabsContent>

            <TabsContent value="options" className="p-3 flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">Transport</span>
                <Select
                  value={request.transport}
                  options={[
                    { label: "WebSocket", value: "websocket" },
                    { label: "Polling", value: "polling" },
                  ]}
                  onChange={(e) => onChange({ transport: e.target.value as SocketIORequest["transport"] })}
                />
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">Auth params</span>
                <KeyValueEditor
                  pairs={request.query}
                  onChange={(query) => onChange({ query })}
                  keyPlaceholder="Key"
                />
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* Message log + composer */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1 selectable">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col rounded px-2 py-1.5 text-xs",
                  msg.direction === "sent"
                    ? "bg-orange-900/30 self-end items-end"
                    : "bg-muted self-start items-start",
                )}
              >
                <span className="text-muted-foreground text-[10px] mb-0.5">
                  {msg.direction === "sent" ? "▲" : "▼"}{" "}
                  <span className="font-mono text-orange-400">{msg.event}</span> ·{" "}
                  {new Date(msg.timestamp).toLocaleTimeString()}
                </span>
                <pre className="whitespace-pre-wrap break-all font-mono">{msg.data}</pre>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 p-2 border-t border-border shrink-0">
            <Input
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              placeholder="event"
              className="w-28 shrink-0"
              disabled={status !== "connected"}
            />
            <Input
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              placeholder='{"data": "hello"}'
              className="flex-1"
              onKeyDown={(e) => e.key === "Enter" && sendEvent()}
              disabled={status !== "connected"}
            />
            <Button
              onClick={sendEvent}
              disabled={status !== "connected" || !eventName}
              size="sm"
              className="gap-1 shrink-0"
            >
              <Send className="w-3 h-3" />
              Emit
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setMessages([])}>
              <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
