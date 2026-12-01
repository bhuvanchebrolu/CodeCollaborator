import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, WebSocket } from "ws";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as authProtocol from "y-protocols/auth";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import type { RoomRole } from "@ccx/shared";
import {
  CollabTicketService,
  TicketAuthError,
  buildDocName,
  parseDocName,
  type VerifiedCollabSession
} from "../services/collabTicket.service.js";
import { YjsPersistence } from "./yjsPersistence.js";
import { realtimeHub } from "./realtimeHub.js";

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_AUTH = 2;
const MESSAGE_QUERY_AWARENESS = 3;

const YJS_WS_PREFIX = "/ws/yjs/";

export interface YjsServerOptions {
  debounceMs?: number;
  maxWaitMs?: number;
  compactionThreshold?: number;
  idleEvictMs?: number;
}

interface ActiveConnection {
  ws: WebSocket;
  userId: string;
  roomId: string;
  fileId: string;
  role: RoomRole;
  displayName: string;
  color: string;
  guestExpiresAt: Date | null;
  controlledClientIds: Set<number>;
  isAlive: boolean;
}

interface ManagedDocument {
  docName: string;
  roomId: string;
  fileId: string;
  projectId: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  connections: Set<ActiveConnection>;
  pendingUpdates: Uint8Array[];
  lastActorId: string | null;
  uncompactedCount: number;
  version: number;
  debounceTimer: NodeJS.Timeout | null;
  maxWaitTimer: NodeJS.Timeout | null;
  evictTimer: NodeJS.Timeout | null;
  flushing: Promise<void>;
  closed: boolean;
}

function sendBinary(ws: WebSocket, payload: Uint8Array): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(payload, (err) => {
      if (err) {
        try {
          ws.close();
        } catch {
          // ignore close errors
        }
      }
    });
  }
}

function writeHttpRejection(socket: Duplex, statusCode: number, statusText: string, message: string): void {
  const body = JSON.stringify({ error: { code: statusText.replace(/\s+/g, "_").toUpperCase(), message } });
  const response = [
    `HTTP/1.1 ${statusCode} ${statusText}`,
    "Content-Type: application/json",
    `Content-Length: ${Buffer.byteLength(body)}`,
    "Connection: close",
    "",
    body
  ].join("\r\n");

  try {
    socket.write(response);
  } finally {
    socket.destroy();
  }
}

function updateContainsMutations(updateBytes: Uint8Array): boolean {
  if (updateBytes.length === 0) return false;
  try {
    const decoded = Y.decodeUpdate(updateBytes);
    if (decoded.structs.length > 0) return true;
    if (decoded.ds.clients.size > 0) return true;
    return false;
  } catch {
    return true; // treat malformed update as potentially mutating and reject for viewers
  }
}

export class YjsCollabServer {
  private readonly wss: WebSocketServer;
  private readonly documents = new Map<string, ManagedDocument>();
  private readonly loadingPromises = new Map<string, Promise<ManagedDocument>>();
  private readonly debounceMs: number;
  private readonly maxWaitMs: number;
  private readonly compactionThreshold: number;
  private readonly idleEvictMs: number;
  private readonly heartbeatTimer: NodeJS.Timeout;
  private readonly upgradeHandler: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
  private readonly httpServer: HttpServer;

  constructor(httpServer: HttpServer, options: YjsServerOptions = {}) {
    this.httpServer = httpServer;
    this.debounceMs = options.debounceMs ?? 500;
    this.maxWaitMs = options.maxWaitMs ?? 3000;
    this.compactionThreshold = options.compactionThreshold ?? 15;
    this.idleEvictMs = options.idleEvictMs ?? 30_000;

    this.wss = new WebSocketServer({ noServer: true });

    this.upgradeHandler = (req, socket, head) => {
      void this.handleUpgrade(req, socket, head);
    };
    this.httpServer.on("upgrade", this.upgradeHandler);

    // Ping/pong keepalive + guest expiry check every 20s
    this.heartbeatTimer = setInterval(() => {
      const now = new Date();
      for (const managed of this.documents.values()) {
        for (const conn of managed.connections) {
          if (conn.guestExpiresAt && conn.guestExpiresAt < now) {
            conn.ws.close(4401, "Guest session expired");
            continue;
          }
          if (!conn.isAlive) {
            conn.ws.terminate();
            continue;
          }
          conn.isAlive = false;
          try {
            conn.ws.ping();
          } catch {
            // ignore
          }
        }
      }
    }, 20_000);
    this.heartbeatTimer.unref();

    realtimeHub.registerYjs({
      updateUserRole: (roomId, userId, newRole) => this.updateUserRole(roomId, userId, newRole),
      disconnectUserFromRoom: (roomId, userId, reason) => this.disconnectUserFromRoom(roomId, userId, reason),
      closeRoomDocuments: (roomId, reason) => this.closeRoomDocuments(roomId, reason),
      closeFileDocument: (roomId, fileId, reason) => this.closeFileDocument(roomId, fileId, reason)
    });
  }

  private async handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const rawUrl = req.url ?? "";
    if (!rawUrl.startsWith(YJS_WS_PREFIX)) {
      // Not a Yjs upgrade (e.g., Socket.IO uses /socket.io/) — let other handlers handle it
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl, `http://${req.headers.host ?? "localhost"}`);
    } catch {
      writeHttpRejection(socket, 400, "Bad Request", "Malformed WebSocket URL.");
      return;
    }

    const rawDocName = parsedUrl.pathname.slice(YJS_WS_PREFIX.length);
    const parsedDoc = parseDocName(rawDocName);
    if (!parsedDoc) {
      writeHttpRejection(
        socket,
        400,
        "Bad Request",
        "Invalid document path. Expected /ws/yjs/room:{roomId}:file:{fileId}."
      );
      return;
    }

    const ticket = parsedUrl.searchParams.get("ticket");
    let session: VerifiedCollabSession;
    try {
      session = await CollabTicketService.consumeAndVerifyTicket(ticket, {
        purpose: "yjs",
        roomId: parsedDoc.roomId,
        fileId: parsedDoc.fileId
      });
    } catch (err) {
      if (err instanceof TicketAuthError) {
        const statusText =
          err.statusCode === 403
            ? "Forbidden"
            : err.statusCode === 404
            ? "Not Found"
            : err.statusCode === 410
            ? "Gone"
            : "Unauthorized";
        writeHttpRejection(socket, err.statusCode, statusText, err.message);
        return;
      }
      writeHttpRejection(socket, 500, "Internal Server Error", "Failed to authenticate WebSocket upgrade.");
      return;
    }

    let managed: ManagedDocument;
    try {
      managed = await this.getOrLoadDocument(session.roomId, session.fileId!);
    } catch {
      writeHttpRejection(socket, 404, "Not Found", "Document not found.");
      return;
    }

    if (socket.destroyed) {
      return;
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.attachConnection(ws, managed, session);
    });
  }

  private async getOrLoadDocument(roomId: string, fileId: string): Promise<ManagedDocument> {
    const docName = buildDocName(roomId, fileId);
    const existing = this.documents.get(docName);
    if (existing && !existing.closed) {
      if (existing.evictTimer) {
        clearTimeout(existing.evictTimer);
        existing.evictTimer = null;
      }
      return existing;
    }

    const inflight = this.loadingPromises.get(docName);
    if (inflight) return inflight;

    const loadPromise = (async () => {
      const loaded = await YjsPersistence.loadDocument(roomId, fileId);
      const awareness = new awarenessProtocol.Awareness(loaded.doc);
      // Server itself does not hold a local cursor
      awareness.setLocalState(null);

      const managed: ManagedDocument = {
        docName,
        roomId,
        fileId,
        projectId: loaded.projectId,
        doc: loaded.doc,
        awareness,
        connections: new Set(),
        pendingUpdates: [],
        lastActorId: null,
        uncompactedCount: loaded.uncompactedCount,
        version: loaded.version,
        debounceTimer: null,
        maxWaitTimer: null,
        evictTimer: null,
        flushing: Promise.resolve(),
        closed: false
      };

      // Broadcast document updates to all other peers and schedule debounced DB persistence
      loaded.doc.on("update", (update: Uint8Array, origin: unknown) => {
        if (managed.closed) return;
        if (origin === "persistence-load" || origin === "persistence-seed") return;

        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.writeUpdate(encoder, update);
        const message = encoding.toUint8Array(encoder);

        for (const conn of managed.connections) {
          if (conn !== origin) {
            sendBinary(conn.ws, message);
          }
        }

        const actorId =
          origin && typeof origin === "object" && "userId" in origin
            ? (origin as ActiveConnection).userId
            : null;
        this.queuePersistence(managed, update, actorId);
      });

      // Broadcast awareness updates to peers
      awareness.on(
        "update",
        (
          { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
          origin: unknown
        ) => {
          if (managed.closed) return;
          const changedClients = added.concat(updated, removed);
          if (changedClients.length === 0) return;

          if (origin && typeof origin === "object" && "controlledClientIds" in origin) {
            const originConn = origin as ActiveConnection;
            for (const id of added) originConn.controlledClientIds.add(id);
            for (const id of removed) originConn.controlledClientIds.delete(id);
          }

          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
          encoding.writeVarUint8Array(
            encoder,
            awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients)
          );
          const buff = encoding.toUint8Array(encoder);

          for (const conn of managed.connections) {
            sendBinary(conn.ws, buff);
          }
        }
      );

      this.documents.set(docName, managed);
      return managed;
    })();

    this.loadingPromises.set(docName, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this.loadingPromises.delete(docName);
    }
  }

  private attachConnection(
    ws: WebSocket,
    managed: ManagedDocument,
    session: VerifiedCollabSession
  ): void {
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }

    const conn: ActiveConnection = {
      ws,
      userId: session.userId,
      roomId: session.roomId,
      fileId: session.fileId!,
      role: session.role,
      displayName: session.user.displayName,
      color: session.color,
      guestExpiresAt: session.guestExpiresAt,
      controlledClientIds: new Set(),
      isAlive: true
    };

    managed.connections.add(conn);

    ws.on("pong", () => {
      conn.isAlive = true;
    });

    ws.on("message", (rawData) => {
      if (managed.closed) return;
      conn.isAlive = true;

      if (conn.guestExpiresAt && conn.guestExpiresAt < new Date()) {
        ws.close(4401, "Guest session expired");
        return;
      }

      const data =
        rawData instanceof Uint8Array
          ? rawData
          : Array.isArray(rawData)
          ? Buffer.concat(rawData)
          : new Uint8Array(rawData as ArrayBuffer);

      this.handleClientMessage(managed, conn, data);
    });

    ws.on("close", () => {
      this.detachConnection(managed, conn);
    });

    ws.on("error", () => {
      this.detachConnection(managed, conn);
    });

    // Initiate Yjs SyncStep1
    const syncEncoder = encoding.createEncoder();
    encoding.writeVarUint(syncEncoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(syncEncoder, managed.doc);
    sendBinary(ws, encoding.toUint8Array(syncEncoder));

    // Send current awareness states of already-connected peers
    const awarenessStates = managed.awareness.getStates();
    if (awarenessStates.size > 0) {
      const awarenessEncoder = encoding.createEncoder();
      encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        awarenessEncoder,
        awarenessProtocol.encodeAwarenessUpdate(managed.awareness, Array.from(awarenessStates.keys()))
      );
      sendBinary(ws, encoding.toUint8Array(awarenessEncoder));
    }
  }

  private handleClientMessage(
    managed: ManagedDocument,
    conn: ActiveConnection,
    message: Uint8Array
  ): void {
    try {
      const decoder = decoding.createDecoder(message);
      const messageType = decoding.readVarUint(decoder);

      if (messageType === MESSAGE_SYNC) {
        const syncMessageType = decoding.readVarUint(decoder);
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);

        if (syncMessageType === syncProtocol.messageYjsSyncStep1) {
          syncProtocol.readSyncStep1(decoder, encoder, managed.doc);
          if (encoding.length(encoder) > 1) {
            sendBinary(conn.ws, encoding.toUint8Array(encoder));
          }
          return;
        }

        if (
          syncMessageType === syncProtocol.messageYjsSyncStep2 ||
          syncMessageType === syncProtocol.messageYjsUpdate
        ) {
          const updateBytes = decoding.readVarUint8Array(decoder);

          // Server-side RBAC enforcement: VIEWER cannot mutate document state
          if (conn.role === "VIEWER") {
            const hasMutations =
              syncMessageType === syncProtocol.messageYjsUpdate
                ? true
                : updateContainsMutations(updateBytes);

            if (hasMutations) {
              const authEncoder = encoding.createEncoder();
              encoding.writeVarUint(authEncoder, MESSAGE_AUTH);
              authProtocol.writePermissionDenied(
                authEncoder,
                "READ_ONLY_VIEWER: Viewers cannot modify collaborative documents."
              );
              sendBinary(conn.ws, encoding.toUint8Array(authEncoder));
            }
            return;
          }

          if (updateBytes.length > 0) {
            Y.applyUpdate(managed.doc, updateBytes, conn);
          }
          return;
        }
      } else if (messageType === MESSAGE_AWARENESS) {
        const update = decoding.readVarUint8Array(decoder);
        awarenessProtocol.applyAwarenessUpdate(managed.awareness, update, conn);
      } else if (messageType === MESSAGE_QUERY_AWARENESS) {
        const awarenessEncoder = encoding.createEncoder();
        encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          awarenessEncoder,
          awarenessProtocol.encodeAwarenessUpdate(
            managed.awareness,
            Array.from(managed.awareness.getStates().keys())
          )
        );
        sendBinary(conn.ws, encoding.toUint8Array(awarenessEncoder));
      }
    } catch (err) {
      console.error(`[YjsServer] Failed to process message for ${managed.docName}:`, err);
    }
  }

  private detachConnection(managed: ManagedDocument, conn: ActiveConnection): void {
    if (!managed.connections.delete(conn)) return;

    if (conn.controlledClientIds.size > 0) {
      awarenessProtocol.removeAwarenessStates(
        managed.awareness,
        Array.from(conn.controlledClientIds),
        null
      );
      conn.controlledClientIds.clear();
    }

    if (managed.connections.size === 0 && !managed.closed) {
      // Flush and compact when the last user leaves, then schedule eviction from RAM
      void this.flushDocument(managed, true).then(() => {
        if (managed.connections.size === 0 && !managed.closed) {
          managed.evictTimer = setTimeout(() => {
            if (managed.connections.size === 0 && !managed.closed) {
              this.destroyManagedDocument(managed);
            }
          }, this.idleEvictMs);
          managed.evictTimer.unref();
        }
      });
    }
  }

  private queuePersistence(managed: ManagedDocument, update: Uint8Array, actorId: string | null): void {
    managed.pendingUpdates.push(update);
    if (actorId) managed.lastActorId = actorId;

    if (managed.debounceTimer) {
      clearTimeout(managed.debounceTimer);
    }
    managed.debounceTimer = setTimeout(() => {
      void this.flushDocument(managed, false);
    }, this.debounceMs);
    managed.debounceTimer.unref();

    if (!managed.maxWaitTimer) {
      managed.maxWaitTimer = setTimeout(() => {
        void this.flushDocument(managed, false);
      }, this.maxWaitMs);
      managed.maxWaitTimer.unref();
    }
  }

  private flushDocument(managed: ManagedDocument, forceCompact: boolean): Promise<void> {
    if (managed.debounceTimer) {
      clearTimeout(managed.debounceTimer);
      managed.debounceTimer = null;
    }
    if (managed.maxWaitTimer) {
      clearTimeout(managed.maxWaitTimer);
      managed.maxWaitTimer = null;
    }

    managed.flushing = managed.flushing
      .then(async () => {
        const batch = managed.pendingUpdates.splice(0, managed.pendingUpdates.length);
        const actorId = managed.lastActorId;

        if (batch.length > 0) {
          const merged = batch.length === 1 ? batch[0]! : Y.mergeUpdates(batch);
          await YjsPersistence.appendUpdate(managed.roomId, managed.fileId, merged, actorId);
          managed.uncompactedCount += 1;
        }

        if (
          (forceCompact && managed.uncompactedCount > 0) ||
          managed.uncompactedCount >= this.compactionThreshold
        ) {
          const nextVersion = await YjsPersistence.compactDocument(
            managed.roomId,
            managed.fileId,
            managed.projectId,
            managed.doc,
            actorId,
            (managed.version + 1) % 5 === 0
          );
          if (nextVersion !== null) {
            managed.version = nextVersion;
          }
          managed.uncompactedCount = 0;
        }
      })
      .catch((err) => {
        console.error(`[YjsPersistence] Failed to flush ${managed.docName}:`, err);
      });

    return managed.flushing;
  }

  private destroyManagedDocument(managed: ManagedDocument): void {
    if (managed.closed) return;
    managed.closed = true;
    if (managed.debounceTimer) clearTimeout(managed.debounceTimer);
    if (managed.maxWaitTimer) clearTimeout(managed.maxWaitTimer);
    if (managed.evictTimer) clearTimeout(managed.evictTimer);
    managed.awareness.destroy();
    managed.doc.destroy();
    this.documents.delete(managed.docName);
  }

  // --- Live RBAC & Lifecycle Enforcement ---

  updateUserRole(roomId: string, userId: string, newRole: RoomRole): void {
    for (const managed of this.documents.values()) {
      if (managed.roomId !== roomId) continue;
      for (const conn of managed.connections) {
        if (conn.userId === userId) {
          conn.role = newRole;
        }
      }
    }
  }

  disconnectUserFromRoom(roomId: string, userId: string, reason: string): void {
    for (const managed of this.documents.values()) {
      if (managed.roomId !== roomId) continue;
      for (const conn of Array.from(managed.connections)) {
        if (conn.userId === userId) {
          conn.ws.close(4403, reason);
        }
      }
    }
  }

  async closeFileDocument(roomId: string, fileId: string, reason: string): Promise<void> {
    const docName = buildDocName(roomId, fileId);
    const managed = this.documents.get(docName);
    if (!managed) return;

    for (const conn of Array.from(managed.connections)) {
      conn.ws.close(4404, reason);
    }
    this.destroyManagedDocument(managed);
  }

  async closeRoomDocuments(roomId: string, reason: string): Promise<void> {
    const toClose = Array.from(this.documents.values()).filter((d) => d.roomId === roomId);
    for (const managed of toClose) {
      for (const conn of Array.from(managed.connections)) {
        conn.ws.close(4403, reason);
      }
      this.destroyManagedDocument(managed);
    }
  }

  async flushAll(): Promise<void> {
    const tasks: Promise<void>[] = [];
    for (const managed of this.documents.values()) {
      tasks.push(this.flushDocument(managed, true));
    }
    await Promise.all(tasks);
  }

  async shutdown(): Promise<void> {
    clearInterval(this.heartbeatTimer);
    this.httpServer.off("upgrade", this.upgradeHandler);
    realtimeHub.registerYjs(null);

    await this.flushAll();

    for (const managed of Array.from(this.documents.values())) {
      for (const conn of Array.from(managed.connections)) {
        conn.ws.close(1001, "Server shutting down");
      }
      this.destroyManagedDocument(managed);
    }

    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }

  /** Helper for integration tests to inspect in-memory active doc count */
  getActiveDocumentCount(): number {
    return this.documents.size;
  }
}
