import { useState, useRef, useEffect } from "react";
import { Pencil } from "lucide-react";
import { useCollectionsStore } from "@/store/collectionsStore";
import { HttpPane } from "@/components/protocols/HttpPane";
import { GraphQLPane } from "@/components/protocols/GraphQLPane";
import { WebSocketPane } from "@/components/protocols/WebSocketPane";
import { SocketIOPane } from "@/components/protocols/SocketIOPane";
import { GrpcPane } from "@/components/protocols/GrpcPane";
import { TcpPane } from "@/components/protocols/TcpPane";
import { Select } from "@/components/ui/Select";
import { Input } from "@/components/ui/Input";
import type { Protocol, RequestNode, CollectionItem, FolderNode } from "@/types/request";

const PROTOCOL_OPTIONS = [
  { label: "HTTP", value: "http" },
  { label: "GraphQL", value: "graphql" },
  { label: "WebSocket", value: "websocket" },
  { label: "Socket.io", value: "socketio" },
  { label: "gRPC", value: "grpc" },
  { label: "TCP", value: "tcp" },
];

const PROTOCOL_COLOR: Record<string, string> = {
  http: "text-emerald-400",
  graphql: "text-pink-400",
  websocket: "text-amber-400",
  socketio: "text-amber-400",
  grpc: "text-blue-400",
  tcp: "text-cyan-400",
};

function findRequest(items: CollectionItem[], id: string): RequestNode | null {
  for (const item of items) {
    if (item.type === "request" && item.id === id) return item;
    if (item.type === "folder") {
      const found = findRequest((item as FolderNode).items, id);
      if (found) return found;
    }
  }
  return null;
}

export function RequestArea() {
  const { collections, activeRequestId, activeCollectionId } = useCollectionsStore();
  const updateRequest = useCollectionsStore((s) => s.updateRequest);
  const pushResponse = useCollectionsStore((s) => s.pushResponse);

  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const nameInputRef = useRef<HTMLInputElement>(null);

  const collection = collections.find((c) => c.id === activeCollectionId);
  const request = collection && activeRequestId
    ? findRequest(collection.items, activeRequestId)
    : null;

  if (!request || !collection) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
        <div className="text-4xl opacity-20">⚡</div>
        <p className="text-sm">Select a request from the sidebar, or create a new one.</p>
      </div>
    );
  }

  function patch<K extends keyof RequestNode>(field: K, value: RequestNode[K]) {
    updateRequest(collection!.id, request!.id, { [field]: value } as Partial<RequestNode>);
  }

  function startEditingName() {
    setDraftName(request!.name);
    setEditingName(true);
    setTimeout(() => nameInputRef.current?.select(), 0);
  }

  function commitName() {
    const trimmed = draftName.trim();
    if (trimmed) patch("name", trimmed);
    setEditingName(false);
  }

  function changeProtocol(protocol: Protocol) {
    const defaults: Partial<RequestNode> = { protocol };
    if (protocol === "http" && !request!.http) {
      defaults.http = { method: "GET", url: "", params: [], headers: [], body: { type: "none" }, auth: { type: "none" }, preRequestScript: "", testScript: "" };
    }
    if (protocol === "graphql" && !request!.graphql) {
      defaults.graphql = { url: "", query: "", variables: "", headers: [], auth: { type: "none" } };
    }
    if (protocol === "websocket" && !request!.websocket) {
      defaults.websocket = { url: "", headers: [], reconnect: false, reconnectDelay: 3000, reconnectMaxRetries: 3 };
    }
    if (protocol === "socketio" && !request!.socketio) {
      defaults.socketio = { url: "", namespace: "/", auth: {}, query: [], transport: "websocket" };
    }
    if (protocol === "grpc" && !request!.grpc) {
      defaults.grpc = { host: "", protoFilePath: "", serviceName: "", methodName: "", payload: "{}", metadata: [], tls: true, streamMode: "unary" };
    }
    if (protocol === "tcp" && !request!.tcp) {
      defaults.tcp = { host: "", port: 80, encoding: "utf8" };
    }
    updateRequest(collection!.id, request!.id, defaults);
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Request name + protocol selector */}
      <div className="flex items-center gap-2 px-3 py-1.5 border-b border-border shrink-0 bg-card">
        {editingName ? (
          <input
            ref={nameInputRef}
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitName();
              if (e.key === "Escape") setEditingName(false);
            }}
            className="w-52 rounded-md border border-ring bg-input px-2.5 py-1.5 text-xs font-medium text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            autoComplete="off"
            spellCheck={false}
          />
        ) : (
          <div
            className="group flex items-center gap-1.5 w-52 cursor-default"
            onDoubleClick={startEditingName}
            title="Double-click to rename"
          >
            <span className="flex-1 truncate text-xs font-medium text-foreground select-none">
              {request.name || "Untitled"}
            </span>
            <button
              onClick={(e) => { e.stopPropagation(); startEditingName(); }}
              className="opacity-0 group-hover:opacity-60 hover:!opacity-100 transition-opacity text-muted-foreground"
              title="Rename"
            >
              <Pencil className="w-3 h-3" />
            </button>
          </div>
        )}
        <Select
          value={request.protocol}
          options={PROTOCOL_OPTIONS}
          onChange={(e) => changeProtocol(e.target.value as Protocol)}
          className={`w-28 font-bold ${PROTOCOL_COLOR[request.protocol] ?? ""}`}
        />
      </div>

      {/* Protocol pane */}
      <div className="flex-1 overflow-hidden">
        {request.protocol === "http" && request.http && (
          <HttpPane
            request={request.http}
            collectionAuth={collection.auth}
            requestVariables={request.variables}
            collectionVariables={collection.variables}
            collectionScripts={{
              preRequestScript: collection.preRequestScript ?? "",
              testScript: collection.testScript ?? "",
            }}
            onRequestVariablesChange={(variables) => patch("variables", variables)}
            onChange={(p) => patch("http", { ...request.http!, ...p })}
            history={request.responseHistory}
            onResponse={(r) => pushResponse(collection.id, request.id, r)}
          />
        )}
        {request.protocol === "graphql" && request.graphql && (
          <GraphQLPane
            request={request.graphql}
            requestVariables={request.variables}
            collectionVariables={collection.variables}
            onChange={(p) => patch("graphql", { ...request.graphql!, ...p })}
            history={request.responseHistory}
            onResponse={(r) => pushResponse(collection.id, request.id, r)}
          />
        )}
        {request.protocol === "websocket" && request.websocket && (
          <WebSocketPane
            request={request.websocket}
            onChange={(p) => patch("websocket", { ...request.websocket!, ...p })}
          />
        )}
        {request.protocol === "socketio" && request.socketio && (
          <SocketIOPane
            request={request.socketio}
            onChange={(p) => patch("socketio", { ...request.socketio!, ...p })}
          />
        )}
        {request.protocol === "grpc" && request.grpc && (
          <GrpcPane
            request={request.grpc}
            onChange={(p) => patch("grpc", { ...request.grpc!, ...p })}
          />
        )}
        {request.protocol === "tcp" && request.tcp && (
          <TcpPane
            request={request.tcp}
            onChange={(p) => patch("tcp", { ...request.tcp!, ...p })}
          />
        )}
      </div>
    </div>
  );
}
