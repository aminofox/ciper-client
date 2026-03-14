export type Protocol = "http" | "graphql" | "websocket" | "socketio" | "grpc" | "tcp";

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS";

export type BodyType = "none" | "json" | "raw" | "form-data" | "x-www-form-urlencoded" | "binary";

export interface KeyValuePair {
  id: string;
  key: string;
  value: string;
  enabled: boolean;
  description?: string;
}

export interface RequestBody {
  type: BodyType;
  raw?: string;
  rawLanguage?: "json" | "text" | "xml" | "html";
  formData?: KeyValuePair[];
  urlEncoded?: KeyValuePair[];
}

export interface AuthConfig {
  type: "none" | "bearer" | "basic" | "api-key" | "oauth2";
  bearer?: { token: string };
  basic?: { username: string; password: string };
  apiKey?: { key: string; value: string; addTo: "header" | "query" };
  oauth2?: { accessToken: string; tokenType: string };
}

// ── HTTP / GraphQL ──────────────────────────────────────────────────────────

export interface HttpRequest {
  method: HttpMethod;
  url: string;
  params: KeyValuePair[];
  headers: KeyValuePair[];
  body: RequestBody;
  auth: AuthConfig;
  preRequestScript: string;
  testScript: string;
}

export interface GraphQLRequest {
  url: string;
  query: string;
  variables: string;
  headers: KeyValuePair[];
  auth: AuthConfig;
}

// ── WebSocket ───────────────────────────────────────────────────────────────

export interface WebSocketRequest {
  url: string;
  headers: KeyValuePair[];
  reconnect: boolean;
  reconnectDelay: number; // ms
  reconnectMaxRetries: number;
}

export interface WebSocketMessage {
  id: string;
  direction: "sent" | "received";
  data: string;
  type: "text" | "binary" | "json";
  timestamp: number;
}

// ── Socket.io ───────────────────────────────────────────────────────────────

export interface SocketIORequest {
  url: string;
  namespace: string;
  auth: Record<string, string>;
  query: KeyValuePair[];
  transport: "websocket" | "polling";
}

export interface SocketIOMessage {
  id: string;
  direction: "sent" | "received";
  event: string;
  data: string;
  timestamp: number;
}

// ── gRPC ────────────────────────────────────────────────────────────────────

export interface GrpcRequest {
  host: string;
  protoFilePath: string;
  serviceName: string;
  methodName: string;
  payload: string;
  metadata: KeyValuePair[];
  tls: boolean;
  streamMode: "unary" | "server-streaming" | "client-streaming" | "bidi-streaming";
}

export interface GrpcMessage {
  id: string;
  direction: "sent" | "received";
  data: string;
  timestamp: number;
  error?: string;
}

// ── TCP ─────────────────────────────────────────────────────────────────────

export interface TcpRequest {
  host: string;
  port: number;
  encoding: "utf8" | "hex" | "base64";
}

export interface TcpMessage {
  id: string;
  direction: "sent" | "received";
  data: string;
  hexView: boolean;
  timestamp: number;
}

// ── Response ────────────────────────────────────────────────────────────────

export interface HttpResponse {
  id: string;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  size: number;  // bytes
  duration: number; // ms
  timestamp: number;
  url?: string; // resolved URL that was actually called
  method?: string;
}

// ── Request node (stored in collections) ────────────────────────────────────

export interface RequestNode {
  id: string;
  type: "request";
  name: string;
  protocol: Protocol;
  variables: KeyValuePair[];
  http?: HttpRequest;
  graphql?: GraphQLRequest;
  websocket?: WebSocketRequest;
  socketio?: SocketIORequest;
  grpc?: GrpcRequest;
  tcp?: TcpRequest;
  responseHistory: HttpResponse[];
}

export interface FolderNode {
  id: string;
  type: "folder";
  name: string;
  items: CollectionItem[];
  auth?: AuthConfig;
  preRequestScript?: string;
}

export type CollectionItem = RequestNode | FolderNode;

export interface Collection {
  id: string;
  name: string;
  description?: string;
  auth: AuthConfig;
  variables: KeyValuePair[];
  items: CollectionItem[];
  preRequestScript?: string;
  testScript?: string;
  createdAt: number;
  updatedAt: number;
}
