import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { v4 as uuid } from "uuid";
import type { Collection, CollectionItem, FolderNode, RequestNode } from "@/types/request";

interface ImportedCollectionDocument {
  version?: string;
  format?: string;
  collection?: Collection;
}

function normalizeRequest(request: Partial<RequestNode>): RequestNode {
  return {
    id: request.id ?? uuid(),
    type: "request",
    name: request.name ?? "Imported Request",
    protocol: request.protocol ?? "http",
    variables: request.variables ?? [],
    http: request.http,
    graphql: request.graphql,
    websocket: request.websocket,
    socketio: request.socketio,
    grpc: request.grpc,
    tcp: request.tcp,
    responseHistory: request.responseHistory ?? [],
  };
}

function normalizeItems(items: CollectionItem[] = []): CollectionItem[] {
  return items.map((item) => {
    if (item.type === "folder") {
      const folder: FolderNode = {
        id: item.id ?? uuid(),
        type: "folder",
        name: item.name ?? "Imported Folder",
        items: normalizeItems(item.items),
        auth: item.auth,
        preRequestScript: item.preRequestScript,
      };
      return folder;
    }
    return normalizeRequest(item);
  });
}

function normalizeCollection(collection: Partial<Collection>): Collection {
  return {
    id: collection.id ?? uuid(),
    name: collection.name ?? "Imported Collection",
    description: collection.description,
    auth: collection.auth ?? { type: "none" },
    variables: collection.variables ?? [],
    items: normalizeItems(collection.items),
    preRequestScript: collection.preRequestScript,
    testScript: collection.testScript,
    createdAt: collection.createdAt ?? Date.now(),
    updatedAt: Date.now(),
  };
}

export function serializeCollection(collection: Collection): string {
  return JSON.stringify(
    {
      version: "1.0",
      format: "pclient.collection",
      collection,
    },
    null,
    2,
  );
}

export async function exportCollectionToFile(collection: Collection): Promise<string | null> {
  const content = serializeCollection(collection);
  const filename = `${collection.name.replace(/\s+/g, "-").toLowerCase()}.pclient.json`;

  // Try Tauri file-save dialog first; fall back to browser blob download
  try {
    const target = await save({
      defaultPath: filename,
      filters: [{ name: "Ciper Client Collection", extensions: ["json", "pclient.json"] }],
    });
    if (!target) return null;
    await writeTextFile(target, content);
    return target;
  } catch {
    // Running in browser dev mode — trigger a standard download
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return filename;
  }
}

export async function importCollectionFromPicker(): Promise<Collection | null> {
  // Try Tauri file-open dialog first; fall back to browser <input type=file>
  try {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Ciper Client Collection", extensions: ["json", "pclient.json"] }],
    });
    if (!selected || Array.isArray(selected)) return null;
    const text = await readTextFile(selected);
    return parseImportedCollection(text);
  } catch {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,.pclient.json";
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) { resolve(null); return; }
        try { resolve(parseImportedCollection(await file.text())); }
        catch (e) { reject(e); }
      };
      input.oncancel = () => resolve(null);
      input.click();
    });
  }
}

export function parseImportedCollection(text: string): Collection {
  const parsed = JSON.parse(text) as ImportedCollectionDocument | Partial<Collection>;
  const collection = "collection" in parsed ? parsed.collection : parsed;
  if (!collection || typeof collection !== "object") {
    throw new Error("Invalid .pclient.json file.");
  }
  return normalizeCollection(collection as Partial<Collection>);
}
