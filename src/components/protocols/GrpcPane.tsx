import { useState, useRef, useCallback, useEffect } from "react";
import { v4 as uuid } from "uuid";
import { Send, Plug, PlugZap, Upload, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Badge } from "@/components/ui/Badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/Tabs";
import { KeyValueEditor } from "@/components/shared/KeyValueEditor";
import { CodeEditor } from "@/components/shared/CodeEditor";
import { cn } from "@/lib/utils";
import type { GrpcRequest, GrpcMessage } from "@/types/request";

/**
 * gRPC in a browser context requires a relay sidecar (Node.js process)
 * that communicates via WebSocket with the renderer. The sidecar exposes
 * a WS endpoint at ws://localhost:50052 and handles @grpc/grpc-js calls.
 *
 * Protocol for sidecar communication:
 *  SEND:  { id, type:"call", host, proto, service, method, payload, metadata, tls, streamMode }
 *  RECV:  { id, type:"message"|"error"|"end", data }
 */

const SIDECAR_URL = "ws://localhost:50052";

type ConnectionStatus = "idle" | "running" | "done" | "error";
type SidecarStatus = "disconnected" | "connected";

interface GrpcPaneProps {
  request: GrpcRequest;
  onChange: (patch: Partial<GrpcRequest>) => void;
}

export function GrpcPane({ request, onChange }: GrpcPaneProps) {
  const sidecarWsRef = useRef<WebSocket | null>(null);
  const currentCallId = useRef<string | null>(null);

  const [callStatus, setCallStatus] = useState<ConnectionStatus>("idle");
  const [sidecarStatus, setSidecarStatus] = useState<SidecarStatus>("disconnected");
  const [messages, setMessages] = useState<GrpcMessage[]>([]);
  const [streamPayload, setStreamPayload] = useState("");

  function pushMessage(msg: Omit<GrpcMessage, "id" | "timestamp">) {
    setMessages((prev) => [...prev, { ...msg, id: uuid(), timestamp: Date.now() }]);
  }

  // Connect to gRPC sidecar
  useEffect(() => {
    function connectSidecar() {
      const ws = new WebSocket(SIDECAR_URL);
      sidecarWsRef.current = ws;

      ws.onopen = () => setSidecarStatus("connected");
      ws.onclose = () => {
        setSidecarStatus("disconnected");
        // Retry after 3 s
        setTimeout(connectSidecar, 3000);
      };
      ws.onerror = () => {
        setSidecarStatus("disconnected");
      };
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            id: string;
            type: "message" | "error" | "end";
            data: string;
          };
          if (msg.id !== currentCallId.current) return;
          if (msg.type === "message") {
            pushMessage({ direction: "received", data: msg.data });
          } else if (msg.type === "error") {
            pushMessage({ direction: "received", data: msg.data, error: msg.data });
            setCallStatus("error");
          } else if (msg.type === "end") {
            setCallStatus("done");
          }
        } catch {
          // ignore malformed messages
        }
      };
    }
    connectSidecar();
    return () => {
      sidecarWsRef.current?.close();
    };
  }, []);

  function invoke() {
    if (!sidecarWsRef.current || sidecarWsRef.current.readyState !== WebSocket.OPEN) {
      pushMessage({ direction: "received", data: "gRPC sidecar not connected. Start the sidecar with: npm run grpc-sidecar", error: "Sidecar offline" });
      return;
    }
    const callId = uuid();
    currentCallId.current = callId;
    setCallStatus("running");
    setMessages([]);

    const payload = {
      id: callId,
      type: "call",
      host: request.host,
      proto: request.protoFilePath,
      service: request.serviceName,
      method: request.methodName,
      payload: request.payload,
      metadata: Object.fromEntries(
        request.metadata.filter((m) => m.enabled && m.key).map((m) => [m.key, m.value]),
      ),
      tls: request.tls,
      streamMode: request.streamMode,
    };

    sidecarWsRef.current.send(JSON.stringify(payload));
    pushMessage({ direction: "sent", data: request.payload });
  }

  function sendStreamMessage() {
    if (!sidecarWsRef.current || !streamPayload.trim() || !currentCallId.current) return;
    sidecarWsRef.current.send(
      JSON.stringify({ id: currentCallId.current, type: "stream-send", data: streamPayload }),
    );
    pushMessage({ direction: "sent", data: streamPayload });
    setStreamPayload("");
  }

  function loadProtoFile() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".proto";
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) onChange({ protoFilePath: file.name });
    };
    input.click();
  }

  const STREAM_MODES = [
    { label: "Unary", value: "unary" },
    { label: "Server streaming", value: "server-streaming" },
    { label: "Client streaming", value: "client-streaming" },
    { label: "Bidirectional", value: "bidi-streaming" },
  ];

  const callStatusConfig: Record<ConnectionStatus, { label: string; variant: "success" | "warning" | "error" | "info" | "default" }> = {
    idle: { label: "Idle", variant: "default" },
    running: { label: "Running…", variant: "info" },
    done: { label: "Done", variant: "success" },
    error: { label: "Error", variant: "error" },
  };

  const isStreaming =
    request.streamMode === "client-streaming" || request.streamMode === "bidi-streaming";

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 p-2 border-b border-border shrink-0 flex-wrap">
        <span className="text-xs font-semibold text-green-400 px-2 py-1 bg-green-900/30 rounded shrink-0">
          gRPC
        </span>
        <Input
          value={request.host}
          onChange={(e) => onChange({ host: e.target.value })}
          placeholder="localhost:50051"
          className="w-44 shrink-0"
        />
        <Input
          value={request.serviceName}
          onChange={(e) => onChange({ serviceName: e.target.value })}
          placeholder="helloworld.Greeter"
          className="flex-1"
        />
        <Input
          value={request.methodName}
          onChange={(e) => onChange({ methodName: e.target.value })}
          placeholder="SayHello"
          className="w-36 shrink-0"
        />
        <Select
          value={request.streamMode}
          options={STREAM_MODES}
          onChange={(e) => onChange({ streamMode: e.target.value as GrpcRequest["streamMode"] })}
          className="w-40 shrink-0"
        />
        <Button onClick={invoke} disabled={callStatus === "running" || !request.host || !request.serviceName || !request.methodName} className="gap-1.5 shrink-0">
          <Send className="w-3.5 h-3.5" />
          Invoke
        </Button>
        <Badge variant={callStatusConfig[callStatus].variant}>{callStatusConfig[callStatus].label}</Badge>
        <Badge variant={sidecarStatus === "connected" ? "success" : "error"} className="ml-auto">
          Sidecar: {sidecarStatus}
        </Badge>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Config */}
        <div className="w-64 shrink-0 border-r border-border overflow-y-auto">
          <Tabs defaultTab="payload" className="h-full">
            <TabsList className="px-2">
              <TabsTrigger value="payload">Payload</TabsTrigger>
              <TabsTrigger value="metadata">Metadata</TabsTrigger>
              <TabsTrigger value="proto">Proto</TabsTrigger>
            </TabsList>

            <TabsContent value="payload" className="overflow-hidden flex-1">
              <CodeEditor
                value={request.payload}
                onChange={(payload) => onChange({ payload })}
                language="json"
                placeholder='{\n  "name": "World"\n}'
                minHeight="200px"
              />
            </TabsContent>

            <TabsContent value="metadata" className="p-3">
              <KeyValueEditor
                pairs={request.metadata}
                onChange={(metadata) => onChange({ metadata })}
                keyPlaceholder="Key"
                valuePlaceholder="Value"
              />
              <label className="flex items-center gap-2 text-xs mt-3">
                <input
                  type="checkbox"
                  checked={request.tls}
                  onChange={(e) => onChange({ tls: e.target.checked })}
                  className="accent-primary"
                />
                Require TLS
              </label>
            </TabsContent>

            <TabsContent value="proto" className="p-3 flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">
                Proto file path (for sidecar to load):
              </p>
              <div className="flex gap-1">
                <Input
                  value={request.protoFilePath}
                  onChange={(e) => onChange({ protoFilePath: e.target.value })}
                  placeholder="/path/to/service.proto"
                  className="flex-1"
                />
                <Button variant="outline" size="icon" onClick={loadProtoFile}>
                  <Upload className="w-3 h-3" />
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* Messages */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-2 flex flex-col gap-1 selectable">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={cn(
                  "flex flex-col rounded px-2 py-1.5 text-xs",
                  msg.error
                    ? "bg-red-900/30 items-start"
                    : msg.direction === "sent"
                    ? "bg-green-900/30 self-end items-end"
                    : "bg-muted self-start items-start",
                )}
              >
                <span className="text-muted-foreground text-[10px] mb-0.5">
                  {msg.direction === "sent" ? "▲ Sent" : "▼ Received"} ·{" "}
                  {new Date(msg.timestamp).toLocaleTimeString()}
                  {msg.error && " · Error"}
                </span>
                <pre className="whitespace-pre-wrap break-all font-mono">{msg.data}</pre>
              </div>
            ))}
          </div>

          {/* Stream sender (only for client/bidi streaming) */}
          {isStreaming && (
            <div className="flex items-center gap-2 p-2 border-t border-border shrink-0">
              <Input
                value={streamPayload}
                onChange={(e) => setStreamPayload(e.target.value)}
                placeholder='{"message": "chunk"}'
                className="flex-1"
                disabled={callStatus !== "running"}
                onKeyDown={(e) => e.key === "Enter" && sendStreamMessage()}
              />
              <Button
                onClick={sendStreamMessage}
                disabled={callStatus !== "running" || !streamPayload.trim()}
                size="sm"
                className="gap-1"
              >
                <Send className="w-3 h-3" />
                Stream
              </Button>
              <Button variant="ghost" size="icon" onClick={() => setMessages([])}>
                <Trash2 className="w-3.5 h-3.5 text-muted-foreground" />
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
