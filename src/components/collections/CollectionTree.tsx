import { useMemo, useState, useRef, useEffect } from "react";
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  Globe,
  Zap,
  Network,
  Cpu,
  Terminal,
  Plus,
  Trash2,
  Edit2,
  Copy,
  Play,
  FileCode2,
  Download,
  Upload,
  Share2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/utils";
import { useCollectionsStore } from "@/store/collectionsStore";
import { useEnvironmentStore } from "@/store/environmentStore";
import { runCollection, type RunCollectionSummary } from "@/services/collectionRunner";
import { exportCollectionToFile, importCollectionFromPicker, parseImportedCollection } from "@/services/importExport";
import { shareCollectionSnapshot } from "@/services/shareCollection";
import { useAuthStore } from "@/store/authStore";
import type {
  Collection,
  CollectionItem,
  FolderNode as FolderNodeType,
  RequestNode as RequestNodeType,
  Protocol,
} from "@/types/request";

const PROTOCOL_ICONS: Record<Protocol, React.ReactNode> = {
  http: <Globe className="w-3 h-3 text-blue-400" />,
  graphql: <Zap className="w-3 h-3 text-purple-400" />,
  websocket: <Network className="w-3 h-3 text-cyan-400" />,
  socketio: <Network className="w-3 h-3 text-orange-400" />,
  grpc: <Cpu className="w-3 h-3 text-green-400" />,
  tcp: <Terminal className="w-3 h-3 text-yellow-400" />,
};

const PROTOCOL_OPTIONS: { value: Protocol; label: string; color: string }[] = [
  { value: "http",      label: "HTTP",       color: "text-emerald-400" },
  { value: "graphql",   label: "GraphQL",    color: "text-pink-400" },
  { value: "websocket", label: "WebSocket",  color: "text-cyan-400" },
  { value: "socketio",  label: "Socket.io",  color: "text-amber-400" },
  { value: "grpc",      label: "gRPC",       color: "text-blue-400" },
  { value: "tcp",       label: "TCP",        color: "text-yellow-400" },
];

function ProtocolPickerMenu({
  onPick,
}: {
  onPick: (protocol: Protocol) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <Button
        variant="ghost"
        size="icon"
        className="h-5 w-5"
        title="Add request"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      >
        <Plus className="w-3 h-3" />
      </Button>
      {open && (
        <div className="absolute left-0 top-full mt-1 z-50 min-w-[130px] rounded-md border border-border bg-popover shadow-lg py-1">
          {PROTOCOL_OPTIONS.map((p) => (
            <button
              key={p.value}
              className="flex items-center gap-2 w-full px-3 py-1.5 text-xs hover:bg-accent transition-colors"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                onPick(p.value);
              }}
            >
              {PROTOCOL_ICONS[p.value]}
              <span className={cn("font-medium", p.color)}>{p.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const METHOD_COLORS: Record<string, string> = {
  GET: "text-green-400",
  POST: "text-yellow-400",
  PUT: "text-blue-400",
  PATCH: "text-orange-400",
  DELETE: "text-red-400",
  HEAD: "text-purple-400",
  OPTIONS: "text-cyan-400",
};

interface DragPayload {
  itemId: string;
  collectionId: string;
}

interface CollectionTreeProps {
  collections: Collection[];
}

export function CollectionTree({ collections }: CollectionTreeProps) {
  const addCollection = useCollectionsStore((s) => s.addCollection);
  const importCollection = useCollectionsStore((s) => s.importCollection);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [adding, setAdding] = useState(false);

  async function handleImportCollection() {
    try {
      const collection = await importCollectionFromPicker();
      if (!collection) return;
      let strategy: "replace" | "merge" = "merge";
      if (collections.length > 0) {
        // ask() from plugin-dialog works reliably in WKWebView; fall back to window.confirm in browser
        let shouldReplace = false;
        try {
          const { ask } = await import("@tauri-apps/plugin-dialog");
          shouldReplace = await ask("Replace all existing collections with the imported one?", { title: "Import", okLabel: "Replace", cancelLabel: "Merge" });
        } catch {
          shouldReplace = window.confirm("Replace all existing collections with the imported one?");
        }
        strategy = shouldReplace ? "replace" : "merge";
      }
      importCollection(collection, strategy);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleDroppedFiles(event: React.DragEvent<HTMLDivElement>) {
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    event.preventDefault();
    try {
      const collection = parseImportedCollection(await file.text());
      let strategy: "replace" | "merge" = "merge";
      if (collections.length > 0) {
        let shouldReplace = false;
        try {
          const { ask } = await import("@tauri-apps/plugin-dialog");
          shouldReplace = await ask("Replace all existing collections with the imported one?", { title: "Import", okLabel: "Replace", cancelLabel: "Merge" });
        } catch {
          shouldReplace = window.confirm("Replace all existing collections with the imported one?");
        }
        strategy = shouldReplace ? "replace" : "merge";
      }
      importCollection(collection, strategy);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error));
    }
  }

  function handleAddCollection() {
    if (!newCollectionName.trim()) return;
    addCollection(newCollectionName.trim());
    setNewCollectionName("");
    setAdding(false);
  }

  return (
    <div className="flex flex-col h-full overflow-hidden" onDragOver={(e) => e.preventDefault()} onDrop={handleDroppedFiles}>
      <div className="flex items-center justify-between px-3 py-2 border-b border-border shrink-0">
        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Collections</span>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" onClick={handleImportCollection} title="Import collection">
            <Upload className="w-3.5 h-3.5" />
          </Button>
          <Button variant="ghost" size="icon" onClick={() => setAdding(true)} title="New collection">
            <Plus className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>

      {adding && (
        <div className="flex items-center gap-1.5 px-2 py-1.5 border-b border-border shrink-0">
          <Input
            autoFocus
            value={newCollectionName}
            onChange={(e) => setNewCollectionName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleAddCollection();
              if (e.key === "Escape") setAdding(false);
            }}
            placeholder="Collection name"
            className="flex-1"
          />
          <Button size="sm" onClick={handleAddCollection}>Add</Button>
          <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-1">
        {collections.length === 0 && (
          <div className="px-3 py-4 text-xs text-muted-foreground text-center">
            No collections yet.
            <br />
            <button onClick={() => setAdding(true)} className="text-primary hover:underline mt-1">
              Create one
            </button>
          </div>
        )}
        {collections.map((c) => (
          <CollectionRow key={c.id} collection={c} />
        ))}
      </div>
    </div>
  );
}

function CollectionRow({ collection }: { collection: Collection }) {
  const [expanded, setExpanded] = useState(true);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(collection.name);
  const [runnerSummary, setRunnerSummary] = useState<RunCollectionSummary | null>(null);
  const [running, setRunning] = useState(false);

  type CollectionModal =
    | { type: "scripts"; pre: string; test: string }
    | { type: "share"; url: string };
  const [collModal, setCollModal] = useState<CollectionModal | null>(null);

  const deleteCollection = useCollectionsStore((s) => s.deleteCollection);
  const updateCollection = useCollectionsStore((s) => s.updateCollection);
  const addRequest = useCollectionsStore((s) => s.addRequest);
  const addFolder = useCollectionsStore((s) => s.addFolder);
  const moveItem = useCollectionsStore((s) => s.moveItem);
  const pushResponse = useCollectionsStore((s) => s.pushResponse);
  const setActiveRequest = useCollectionsStore((s) => s.setActiveRequest);
  const relayUrl = useAuthStore((s) => s.relayUrl);
  const setRelayUrl = useAuthStore((s) => s.setRelayUrl);

  const activeEnv = useEnvironmentStore((s) => s.getActiveEnvironment());
  const globals = useEnvironmentStore((s) => s.globals);

  const totalRequests = useMemo(() => {
    function count(items: CollectionItem[]): number {
      return items.reduce((acc, item) => {
        if (item.type === "request") return acc + 1;
        return acc + count(item.items);
      }, 0);
    }
    return count(collection.items);
  }, [collection.items]);

  function commitRename() {
    if (name.trim()) updateCollection(collection.id, { name: name.trim() });
    setRenaming(false);
  }

  function editCollectionScripts() {
    setCollModal({
      type: "scripts",
      pre: collection.preRequestScript ?? "",
      test: collection.testScript ?? "",
    });
  }

  async function handleExportCollection() {
    try {
      await exportCollectionToFile(collection);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleShareCollection() {
    setCollModal({ type: "share", url: relayUrl ?? "" });
  }

  async function doShare(url: string, permission: "view-only" | "edit") {
    if (!url.trim()) return;
    setCollModal(null);
    setRelayUrl(url);
    try {
      const shareUrl = await shareCollectionSnapshot({ relayUrl: url, collection, permission });
      await navigator.clipboard.writeText(shareUrl);
      window.alert(`Share link copied to clipboard:\n${shareUrl}`);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error));
    }
  }

  async function handleRunCollection() {
    setRunning(true);
    try {
      const summary = await runCollection({
        collection,
        env: activeEnv,
        globals,
        updateHistory: (requestId, response) => pushResponse(collection.id, requestId, response),
      });
      setRunnerSummary(summary);
    } finally {
      setRunning(false);
    }
  }

  function handleRootDrop(event: React.DragEvent) {
    event.preventDefault();
    const raw = event.dataTransfer.getData("application/ciper-client-item");
    if (!raw) return;
    const payload = JSON.parse(raw) as DragPayload;
    if (payload.collectionId !== collection.id) return;
    moveItem(collection.id, payload.itemId, null);
  }

  return (
    <div>
      <div
        className="group flex items-center gap-1 px-2 py-1 hover:bg-accent rounded mx-1 cursor-pointer"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleRootDrop}
      >
        <button onClick={() => setExpanded((v) => !v)} className="shrink-0">
          {expanded ? <ChevronDown className="w-3 h-3 text-muted-foreground" /> : <ChevronRight className="w-3 h-3 text-muted-foreground" />}
        </button>
        {renaming ? (
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => e.key === "Enter" && commitRename()}
            className="flex-1 h-5 text-xs py-0"
          />
        ) : (
          <span className="flex-1 text-xs font-medium truncate" onClick={() => setExpanded((v) => !v)}>
            {collection.name}
          </span>
        )}
        {runnerSummary && (
          <Badge variant={runnerSummary.failed > 0 ? "warning" : "success"}>
            {runnerSummary.succeeded}/{runnerSummary.total}
          </Badge>
        )}
        <div className="hidden group-hover:flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="h-5 w-5"
            onClick={handleRunCollection}
            title="Run collection"
            disabled={running || totalRequests === 0}
          >
            <Play className="w-3 h-3" />
          </Button>
          <ProtocolPickerMenu onPick={(protocol) => {
            const req = addRequest(collection.id, null, protocol);
            setExpanded(true);
            setActiveRequest(req.id, collection.id);
          }} />
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={handleExportCollection} title="Export collection">
            <Download className="w-3 h-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={handleShareCollection} title="Share collection">
            <Share2 className="w-3 h-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={editCollectionScripts}>
            <FileCode2 className="w-3 h-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => addFolder(collection.id, null, "New Folder")}>
            <Folder className="w-3 h-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setRenaming(true)}>
            <Edit2 className="w-3 h-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => deleteCollection(collection.id)}>
            <Trash2 className="w-3 h-3 text-destructive" />
          </Button>
        </div>
      </div>
      {runnerSummary && (
        <div className="text-[10px] text-muted-foreground px-3 pb-1">
          Passed tests: {runnerSummary.testsPassed} | Failed tests: {runnerSummary.testsFailed}
        </div>
      )}
      {expanded && (
        <div className="ml-3">
          {collection.items.map((item, index) => (
            <CollectionItemRow
              key={item.id}
              item={item}
              collectionId={collection.id}
              depth={1}
              parentFolderId={null}
              index={index}
            />
          ))}
        </div>
      )}

      {/* Scripts editor modal */}
      {collModal?.type === "scripts" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setCollModal(null)}>
          <div className="bg-card border border-border rounded-lg shadow-xl p-4 w-[520px] flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Collection Scripts — {collection.name}</h3>
              <button onClick={() => setCollModal(null)} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Pre-request Script</label>
              <textarea
                className="w-full h-28 rounded-md border border-border bg-input text-xs px-2.5 py-1.5 font-mono resize-none focus:outline-none focus:ring-1 focus:ring-ring text-foreground"
                value={collModal.pre}
                onChange={(e) => setCollModal({ ...collModal, pre: e.target.value })}
                spellCheck={false}
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Test Script</label>
              <textarea
                className="w-full h-28 rounded-md border border-border bg-input text-xs px-2.5 py-1.5 font-mono resize-none focus:outline-none focus:ring-1 focus:ring-ring text-foreground"
                value={collModal.test}
                onChange={(e) => setCollModal({ ...collModal, test: e.target.value })}
                spellCheck={false}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" size="sm" onClick={() => setCollModal(null)}>Cancel</Button>
              <Button size="sm" onClick={() => {
                updateCollection(collection.id, { preRequestScript: collModal.pre, testScript: collModal.test });
                setCollModal(null);
              }}>Save</Button>
            </div>
          </div>
        </div>
      )}

      {/* Share dialog modal */}
      {collModal?.type === "share" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => setCollModal(null)}>
          <div className="bg-card border border-border rounded-lg shadow-xl p-4 w-[400px] flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Share Collection</h3>
              <button onClick={() => setCollModal(null)} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
            </div>
            <div>
              <label className="text-xs text-muted-foreground block mb-1">Relay Endpoint URL</label>
              <Input
                value={collModal.url}
                onChange={(e) => setCollModal({ ...collModal, url: e.target.value })}
                placeholder="https://your-relay.example.com/share"
                autoFocus
              />
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" className="flex-1" onClick={() => { if (collModal.type === "share") doShare(collModal.url, "view-only"); }}>
                View-only link
              </Button>
              <Button size="sm" className="flex-1" onClick={() => { if (collModal.type === "share") doShare(collModal.url, "edit"); }}>
                Editable link
              </Button>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setCollModal(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}

function CollectionItemRow({
  item,
  collectionId,
  depth,
  parentFolderId,
  index,
}: {
  item: CollectionItem;
  collectionId: string;
  depth: number;
  parentFolderId: string | null;
  index: number;
}) {
  if (item.type === "folder") {
    return (
      <FolderRow
        folder={item}
        collectionId={collectionId}
        depth={depth}
        parentFolderId={parentFolderId}
        index={index}
      />
    );
  }
  return (
    <RequestRow
      request={item}
      collectionId={collectionId}
      depth={depth}
      parentFolderId={parentFolderId}
      index={index}
    />
  );
}

function FolderRow({
  folder,
  collectionId,
  depth,
  parentFolderId,
  index,
}: {
  folder: FolderNodeType;
  collectionId: string;
  depth: number;
  parentFolderId: string | null;
  index: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(folder.name);
  const addRequest = useCollectionsStore((s) => s.addRequest);
  const deleteItem = useCollectionsStore((s) => s.deleteItem);
  const moveItem = useCollectionsStore((s) => s.moveItem);
  const updateFolder = useCollectionsStore((s) => s.updateFolder);
  const setActiveRequest = useCollectionsStore((s) => s.setActiveRequest);

  function commitRename() {
    if (name.trim()) updateFolder(collectionId, folder.id, { name: name.trim() });
    setRenaming(false);
  }

  function handleDropIntoFolder(event: React.DragEvent) {
    event.preventDefault();
    const raw = event.dataTransfer.getData("application/ciper-client-item");
    if (!raw) return;
    const payload = JSON.parse(raw) as DragPayload;
    if (payload.collectionId !== collectionId) return;
    if (payload.itemId === folder.id) return;
    moveItem(collectionId, payload.itemId, folder.id);
  }

  function handleDropBeforeFolder(event: React.DragEvent) {
    event.preventDefault();
    const raw = event.dataTransfer.getData("application/ciper-client-item");
    if (!raw) return;
    const payload = JSON.parse(raw) as DragPayload;
    if (payload.collectionId !== collectionId) return;
    moveItem(collectionId, payload.itemId, parentFolderId, index);
  }

  return (
    <div>
      <div
        className="group flex items-center gap-1 px-2 py-1 hover:bg-accent rounded mx-1 cursor-pointer"
        style={{ paddingLeft: `${depth * 8 + 4}px` }}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData(
            "application/ciper-client-item",
            JSON.stringify({ itemId: folder.id, collectionId } satisfies DragPayload),
          );
        }}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDropBeforeFolder}
      >
        <button onClick={() => setExpanded((v) => !v)} className="shrink-0">
          {expanded ? <ChevronDown className="w-3 h-3 text-muted-foreground" /> : <ChevronRight className="w-3 h-3 text-muted-foreground" />}
        </button>
        {expanded ? <FolderOpen className="w-3 h-3 text-yellow-400 shrink-0" /> : <Folder className="w-3 h-3 text-yellow-400 shrink-0" />}
        {renaming ? (
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") setRenaming(false);
            }}
            className="h-5 text-xs py-0"
          />
        ) : (
          <span
            className="flex-1 text-xs truncate"
            onClick={() => setExpanded((v) => !v)}
            onDoubleClick={() => setRenaming(true)}
          >
            {folder.name}
          </span>
        )}
        <div className="hidden group-hover:flex items-center gap-0.5">
          <ProtocolPickerMenu onPick={(protocol) => {
            const req = addRequest(collectionId, folder.id, protocol);
            setExpanded(true);
            setActiveRequest(req.id, collectionId);
          }} />
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setRenaming(true)}>
            <Edit2 className="w-3 h-3" />
          </Button>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => deleteItem(collectionId, folder.id)}>
            <Trash2 className="w-3 h-3 text-destructive" />
          </Button>
        </div>
      </div>
      {expanded && (
        <div onDragOver={(e) => e.preventDefault()} onDrop={handleDropIntoFolder}>
          {folder.items.map((item, childIndex) => (
            <CollectionItemRow
              key={item.id}
              item={item}
              collectionId={collectionId}
              depth={depth + 1}
              parentFolderId={folder.id}
              index={childIndex}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function RequestRow({
  request,
  collectionId,
  depth,
  parentFolderId,
  index,
}: {
  request: RequestNodeType;
  collectionId: string;
  depth: number;
  parentFolderId: string | null;
  index: number;
}) {
  const setActiveRequest = useCollectionsStore((s) => s.setActiveRequest);
  const activeRequestId = useCollectionsStore((s) => s.activeRequestId);
  const deleteItem = useCollectionsStore((s) => s.deleteItem);
  const duplicateRequest = useCollectionsStore((s) => s.duplicateRequest);
  const moveItem = useCollectionsStore((s) => s.moveItem);
  const isActive = activeRequestId === request.id;

  const method = request.http?.method ?? "";

  return (
    <div
      className={cn(
        "group flex items-center gap-1.5 px-2 py-1 rounded mx-1 cursor-pointer hover:bg-accent",
        isActive && "bg-accent",
      )}
      style={{ paddingLeft: `${depth * 8 + 4}px` }}
      onClick={() => setActiveRequest(request.id, collectionId)}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData(
          "application/ciper-client-item",
          JSON.stringify({ itemId: request.id, collectionId } satisfies DragPayload),
        );
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const raw = event.dataTransfer.getData("application/ciper-client-item");
        if (!raw) return;
        const payload = JSON.parse(raw) as DragPayload;
        if (payload.collectionId !== collectionId) return;
        moveItem(collectionId, payload.itemId, parentFolderId, index + 1);
      }}
    >
      {PROTOCOL_ICONS[request.protocol]}
      {request.protocol === "http" && method && (
        <span className={cn("text-[10px] font-bold shrink-0", METHOD_COLORS[method])}>{method}</span>
      )}
      <span className="flex-1 text-xs truncate">{request.name}</span>
      <Button
        variant="ghost"
        size="icon"
        className="h-5 w-5 hidden group-hover:flex"
        onClick={(event) => {
          event.stopPropagation();
          duplicateRequest(collectionId, request.id, parentFolderId);
        }}
      >
        <Copy className="w-3 h-3" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-5 w-5 hidden group-hover:flex"
        onClick={(event) => {
          event.stopPropagation();
          deleteItem(collectionId, request.id);
        }}
      >
        <Trash2 className="w-3 h-3 text-destructive" />
      </Button>
    </div>
  );
}
