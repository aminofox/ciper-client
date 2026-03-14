/**
 * ciper-client gRPC + TCP sidecar
 *
 * Exposes two WebSocket servers:
 *   - ws://localhost:50052  — gRPC proxy
 *   - ws://localhost:50053  — raw TCP proxy
 *
 * gRPC message protocol (renderer → sidecar):
 *   { id, type:"call", host, proto, service, method, payload, metadata, tls, streamMode }
 *   { id, type:"stream-send", data }  (client/bidi streaming only)
 *
 * gRPC message protocol (sidecar → renderer):
 *   { id, type:"message", data }
 *   { id, type:"error",   data }
 *   { id, type:"end" }
 *
 * TCP message protocol (renderer → sidecar):
 *   { type:"connect", host, port }
 *   { type:"send",    data, encoding }
 *
 * TCP message protocol (sidecar → renderer):
 *   { type:"connected" }
 *   { type:"data",   data }
 *   { type:"error",  message }
 *   { type:"closed" }
 */

"use strict";

const { WebSocketServer } = require("ws");
const grpc = require("@grpc/grpc-js");
const protoLoader = require("@grpc/proto-loader");
const net = require("net");
const path = require("path");

// ── gRPC WebSocket server (port 50052) ──────────────────────────────────────

const grpcWss = new WebSocketServer({ port: 50052 });
console.log("[gRPC sidecar] listening on ws://localhost:50052");

grpcWss.on("connection", (ws) => {
  /** @type {Map<string, import('@grpc/grpc-js').ClientWritableStream|null>} */
  const activeStreams = new Map();

  ws.on("message", async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === "call") {
      try {
        await handleGrpcCall(ws, msg, activeStreams);
      } catch (err) {
        ws.send(JSON.stringify({ id: msg.id, type: "error", data: err.message }));
        ws.send(JSON.stringify({ id: msg.id, type: "end" }));
      }
    } else if (msg.type === "stream-send") {
      const stream = activeStreams.get(msg.id);
      if (stream && typeof stream.write === "function") {
        try {
          stream.write(JSON.parse(msg.data));
        } catch {
          stream.write(msg.data);
        }
      }
    }
  });

  ws.on("close", () => {
    for (const stream of activeStreams.values()) {
      try { stream?.cancel?.(); } catch { /* ignore */ }
    }
    activeStreams.clear();
  });
});

async function handleGrpcCall(ws, msg, activeStreams) {
  const { id, host, proto, service, method, payload, metadata, tls, streamMode } = msg;

  const packageDef = protoLoader.loadSync(proto, {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
  });
  const grpcObject = grpc.loadPackageDefinition(packageDef);

  // Navigate to the service constructor
  const servicePath = service.split(".");
  let ServiceClass = grpcObject;
  for (const part of servicePath) {
    ServiceClass = ServiceClass?.[part];
  }
  if (typeof ServiceClass !== "function") {
    throw new Error(`Service '${service}' not found in proto`);
  }

  const creds = tls
    ? grpc.credentials.createSsl()
    : grpc.credentials.createInsecure();

  const client = new ServiceClass(host, creds);

  // Build metadata
  const meta = new grpc.Metadata();
  for (const [k, v] of Object.entries(metadata ?? {})) {
    meta.add(k, v);
  }

  let requestPayload;
  try {
    requestPayload = JSON.parse(payload);
  } catch {
    requestPayload = {};
  }

  function send(type, data) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ id, type, data }));
    }
  }

  if (streamMode === "unary") {
    client[method](requestPayload, meta, (err, response) => {
      if (err) {
        send("error", err.message);
      } else {
        send("message", JSON.stringify(response, null, 2));
      }
      send("end", null);
      client.close();
    });

  } else if (streamMode === "server-streaming") {
    const call = client[method](requestPayload, meta);
    call.on("data", (data) => send("message", JSON.stringify(data, null, 2)));
    call.on("error", (err) => send("error", err.message));
    call.on("end", () => { send("end", null); client.close(); });

  } else if (streamMode === "client-streaming") {
    const call = client[method](meta, (err, response) => {
      if (err) send("error", err.message);
      else send("message", JSON.stringify(response, null, 2));
      send("end", null);
      client.close();
    });
    activeStreams.set(id, call);
    // Write initial payload if non-empty
    if (requestPayload && Object.keys(requestPayload).length > 0) {
      call.write(requestPayload);
    }

  } else if (streamMode === "bidi-streaming") {
    const call = client[method](meta);
    activeStreams.set(id, call);
    call.on("data", (data) => send("message", JSON.stringify(data, null, 2)));
    call.on("error", (err) => send("error", err.message));
    call.on("end", () => { send("end", null); client.close(); });
    if (requestPayload && Object.keys(requestPayload).length > 0) {
      call.write(requestPayload);
    }
  }
}

// ── TCP WebSocket proxy (port 50053) ─────────────────────────────────────────

const tcpWss = new WebSocketServer({ port: 50053 });
console.log("[TCP sidecar] listening on ws://localhost:50053");

tcpWss.on("connection", (ws) => {
  /** @type {net.Socket|null} */
  let tcpSocket = null;

  function sendToRenderer(msg) {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === "connect") {
      if (tcpSocket) {
        tcpSocket.destroy();
        tcpSocket = null;
      }

      const socket = new net.Socket();
      tcpSocket = socket;

      socket.connect(msg.port, msg.host, () => {
        sendToRenderer({ type: "connected" });
      });

      socket.on("data", (data) => {
        sendToRenderer({ type: "data", data: data.toString("utf8") });
      });

      socket.on("error", (err) => {
        sendToRenderer({ type: "error", message: err.message });
      });

      socket.on("close", () => {
        sendToRenderer({ type: "closed" });
        tcpSocket = null;
      });

    } else if (msg.type === "send") {
      if (!tcpSocket || tcpSocket.destroyed) {
        sendToRenderer({ type: "error", message: "Not connected" });
        return;
      }
      let buf;
      const enc = msg.encoding ?? "utf8";
      if (enc === "hex") {
        buf = Buffer.from(msg.data.replace(/\s+/g, ""), "hex");
      } else if (enc === "base64") {
        buf = Buffer.from(msg.data, "base64");
      } else {
        buf = Buffer.from(msg.data, "utf8");
      }
      tcpSocket.write(buf);
    }
  });

  ws.on("close", () => {
    tcpSocket?.destroy();
    tcpSocket = null;
  });
});
