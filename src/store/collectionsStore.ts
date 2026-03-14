import { create } from "zustand";
import { persist } from "zustand/middleware";
import { v4 as uuid } from "uuid";
import type {
  Collection,
  CollectionItem,
  FolderNode,
  RequestNode,
  Protocol,
} from "@/types/request";

function defaultHttpRequest(): RequestNode["http"] {
  return {
    method: "GET",
    url: "",
    params: [],
    headers: [],
    body: { type: "none" },
    auth: { type: "none" },
    preRequestScript: "",
    testScript: "",
  };
}

function newRequest(name: string, protocol: Protocol): RequestNode {
  const base: RequestNode = {
    id: uuid(),
    type: "request",
    name,
    protocol,
    variables: [],
    responseHistory: [],
  };
  if (protocol === "http" || protocol === "graphql") {
    base.http = defaultHttpRequest();
  }
  if (protocol === "graphql") {
    base.graphql = { url: "", query: "", variables: "", headers: [], auth: { type: "none" } };
  } else if (protocol === "http") {
    // http already set above
  } else if (protocol === "websocket") {
    base.websocket = { url: "", headers: [], reconnect: false, reconnectDelay: 3000, reconnectMaxRetries: 3 };
  } else if (protocol === "socketio") {
    base.socketio = { url: "", namespace: "/", auth: {}, query: [], transport: "websocket" };
  } else if (protocol === "grpc") {
    base.grpc = { host: "", protoFilePath: "", serviceName: "", methodName: "", payload: "{}", metadata: [], tls: true, streamMode: "unary" };
  } else if (protocol === "tcp") {
    base.tcp = { host: "", port: 80, encoding: "utf8" };
  }
  return base;
}

interface CollectionsState {
  collections: Collection[];
  activeRequestId: string | null;
  activeCollectionId: string | null;

  // collection CRUD
  addCollection: (name: string) => Collection;
  updateCollection: (id: string, patch: Partial<Collection>) => void;
  importCollection: (collection: Collection, strategy: "merge" | "replace") => void;
  /** Used by Drive sync: merges a remote collection preserving its updatedAt timestamp. */
  syncCollectionFromDrive: (collection: Collection) => void;
  deleteCollection: (id: string) => void;

  // request / folder CRUD
  addRequest: (collectionId: string, folderId: string | null, protocol: Protocol) => RequestNode;
  addFolder: (collectionId: string, parentFolderId: string | null, name: string) => FolderNode;
  updateFolder: (collectionId: string, folderId: string, patch: Partial<FolderNode>) => void;
  updateRequest: (collectionId: string, requestId: string, patch: Partial<RequestNode>) => void;
  duplicateRequest: (collectionId: string, requestId: string, targetFolderId: string | null) => RequestNode | null;
  moveItem: (
    collectionId: string,
    itemId: string,
    targetFolderId: string | null,
    targetIndex?: number,
  ) => void;
  reorderItems: (
    collectionId: string,
    parentFolderId: string | null,
    fromIndex: number,
    toIndex: number,
  ) => void;
  deleteItem: (collectionId: string, itemId: string) => void;

  // navigation
  setActiveRequest: (requestId: string | null, collectionId: string | null) => void;

  // response history
  pushResponse: (collectionId: string, requestId: string, response: RequestNode["responseHistory"][0]) => void;
}

function findAndUpdateRequest(
  items: CollectionItem[],
  requestId: string,
  patch: Partial<RequestNode>,
): boolean {
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type === "request" && item.id === requestId) {
      items[i] = { ...item, ...patch } as RequestNode;
      return true;
    }
    if (item.type === "folder") {
      if (findAndUpdateRequest(item.items, requestId, patch)) return true;
    }
  }
  return false;
}

function findAndDelete(items: CollectionItem[], itemId: string): boolean {
  for (let i = 0; i < items.length; i++) {
    if (items[i].id === itemId) {
      items.splice(i, 1);
      return true;
    }
    if (items[i].type === "folder") {
      if (findAndDelete((items[i] as FolderNode).items, itemId)) return true;
    }
  }
  return false;
}

function findFolder(items: CollectionItem[], folderId: string): FolderNode | null {
  for (const item of items) {
    if (item.type === "folder" && item.id === folderId) return item as FolderNode;
    if (item.type === "folder") {
      const found = findFolder((item as FolderNode).items, folderId);
      if (found) return found;
    }
  }
  return null;
}

function findAndUpdateFolder(
  items: CollectionItem[],
  folderId: string,
  patch: Partial<FolderNode>,
): boolean {
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.type === "folder" && item.id === folderId) {
      items[i] = { ...item, ...patch };
      return true;
    }
    if (item.type === "folder") {
      if (findAndUpdateFolder(item.items, folderId, patch)) return true;
    }
  }
  return false;
}

function findAndCloneRequest(items: CollectionItem[], requestId: string): RequestNode | null {
  for (const item of items) {
    if (item.type === "request" && item.id === requestId) {
      return structuredClone(item);
    }
    if (item.type === "folder") {
      const found = findAndCloneRequest(item.items, requestId);
      if (found) return found;
    }
  }
  return null;
}

function findParentArray(items: CollectionItem[], itemId: string): CollectionItem[] | null {
  if (items.some((item) => item.id === itemId)) return items;
  for (const item of items) {
    if (item.type !== "folder") continue;
    if (item.items.some((child) => child.id === itemId)) return item.items;
    const found = findParentArray(item.items, itemId);
    if (found) return found;
  }
  return null;
}

function getContainer(items: CollectionItem[], folderId: string | null): CollectionItem[] {
  if (!folderId) return items;
  const folder = findFolder(items, folderId);
  return folder ? folder.items : items;
}

function clampIndex(index: number, max: number): number {
  if (index < 0) return 0;
  if (index > max) return max;
  return index;
}

export const useCollectionsStore = create<CollectionsState>()(
  persist(
    (set, get) => ({
      collections: [],
      activeRequestId: null,
      activeCollectionId: null,

      addCollection: (name) => {
        const collection: Collection = {
          id: uuid(),
          name,
          auth: { type: "none" },
          variables: [],
          items: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        set((s) => ({ collections: [...s.collections, collection] }));
        return collection;
      },

      updateCollection: (id, patch) => {
        set((s) => ({
          collections: s.collections.map((c) =>
            c.id === id ? { ...c, ...patch, updatedAt: Date.now() } : c,
          ),
        }));
      },

      importCollection: (collection, strategy) => {
        set((s) => {
          if (strategy === "replace") {
            return {
              collections: [{ ...collection, updatedAt: Date.now() }],
              activeCollectionId: collection.id,
              activeRequestId: null,
            };
          }

          const existingIndex = s.collections.findIndex((item) => item.id === collection.id);
          if (existingIndex >= 0) {
            const collections = [...s.collections];
            collections[existingIndex] = { ...collection, updatedAt: Date.now() };
            return { collections };
          }

          return { collections: [...s.collections, { ...collection, updatedAt: Date.now() }] };
        });
      },

      // Preserves the remote updatedAt so conflict resolution keeps working.
      syncCollectionFromDrive: (collection) => {
        set((s) => {
          const existingIndex = s.collections.findIndex((c) => c.id === collection.id);
          if (existingIndex >= 0) {
            const collections = [...s.collections];
            collections[existingIndex] = collection;
            return { collections };
          }
          return { collections: [...s.collections, collection] };
        });
      },

      deleteCollection: (id) => {
        set((s) => ({
          collections: s.collections.filter((c) => c.id !== id),
          activeCollectionId: s.activeCollectionId === id ? null : s.activeCollectionId,
          activeRequestId: null,
        }));
      },

      addRequest: (collectionId, folderId, protocol) => {
        const request = newRequest("New Request", protocol);
        set((s) => {
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;
            const items = [...c.items];
            if (folderId) {
              const folder = findFolder(items, folderId);
              if (folder) folder.items.push(request);
            } else {
              items.push(request);
            }
            return { ...c, items, updatedAt: Date.now() };
          });
          return { collections };
        });
        return request;
      },

      addFolder: (collectionId, parentFolderId, name) => {
        const folder: FolderNode = { id: uuid(), type: "folder", name, items: [] };
        set((s) => {
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;
            const items = [...c.items];
            if (parentFolderId) {
              const parent = findFolder(items, parentFolderId);
              if (parent) parent.items.push(folder);
            } else {
              items.push(folder);
            }
            return { ...c, items, updatedAt: Date.now() };
          });
          return { collections };
        });
        return folder;
      },

      updateFolder: (collectionId, folderId, patch) => {
        set((s) => {
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;
            const items = [...c.items];
            findAndUpdateFolder(items, folderId, patch);
            return { ...c, items, updatedAt: Date.now() };
          });
          return { collections };
        });
      },

      updateRequest: (collectionId, requestId, patch) => {
        set((s) => {
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;
            const items = [...c.items];
            findAndUpdateRequest(items, requestId, patch);
            return { ...c, items, updatedAt: Date.now() };
          });
          return { collections };
        });
      },

      duplicateRequest: (collectionId, requestId, targetFolderId) => {
        let duplicated: RequestNode | null = null;
        set((s) => {
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;
            const request = findAndCloneRequest(c.items, requestId);
            if (!request) return c;

            duplicated = {
              ...request,
              id: uuid(),
              name: `${request.name} Copy`,
              responseHistory: [],
            };

            const items = [...c.items];
            const container = getContainer(items, targetFolderId);
            container.push(duplicated);

            return { ...c, items, updatedAt: Date.now() };
          });
          return { collections };
        });
        return duplicated;
      },

      moveItem: (collectionId, itemId, targetFolderId, targetIndex) => {
        set((s) => {
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;

            const items = [...c.items];
            const sourceContainer = findParentArray(items, itemId);
            if (!sourceContainer) return c;

            const sourceIndex = sourceContainer.findIndex((it) => it.id === itemId);
            if (sourceIndex < 0) return c;
            const [moved] = sourceContainer.splice(sourceIndex, 1);

            const targetContainer = getContainer(items, targetFolderId);
            const defaultIndex = targetContainer.length;
            const insertIndex = clampIndex(targetIndex ?? defaultIndex, targetContainer.length);
            targetContainer.splice(insertIndex, 0, moved);

            return { ...c, items, updatedAt: Date.now() };
          });
          return { collections };
        });
      },

      reorderItems: (collectionId, parentFolderId, fromIndex, toIndex) => {
        set((s) => {
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;

            const items = [...c.items];
            const container = getContainer(items, parentFolderId);
            if (fromIndex < 0 || fromIndex >= container.length) return c;

            const nextIndex = clampIndex(toIndex, container.length - 1);
            if (nextIndex === fromIndex) return c;

            const [moved] = container.splice(fromIndex, 1);
            container.splice(nextIndex, 0, moved);

            return { ...c, items, updatedAt: Date.now() };
          });

          return { collections };
        });
      },

      deleteItem: (collectionId, itemId) => {
        set((s) => {
          const collections = s.collections.map((c) => {
            if (c.id !== collectionId) return c;
            const items = [...c.items];
            findAndDelete(items, itemId);
            return { ...c, items, updatedAt: Date.now() };
          });
          return { collections };
        });
      },

      setActiveRequest: (requestId, collectionId) => {
        set({ activeRequestId: requestId, activeCollectionId: collectionId });
      },

      pushResponse: (collectionId, requestId, response) => {
        const { collections } = get();
        const collection = collections.find((c) => c.id === collectionId);
        if (!collection) return;

        function findRequest(items: CollectionItem[]): RequestNode | null {
          for (const item of items) {
            if (item.type === "request" && item.id === requestId) return item;
            if (item.type === "folder") {
              const found = findRequest((item as FolderNode).items);
              if (found) return found;
            }
          }
          return null;
        }

        const req = findRequest(collection.items);
        if (!req) return;

        const newHistory = [response, ...req.responseHistory].slice(0, 20);
        get().updateRequest(collectionId, requestId, { responseHistory: newHistory });
      },
    }),
    { name: "collections-storage" },
  ),
);
