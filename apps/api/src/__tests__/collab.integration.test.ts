import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { createServer, type Server as HttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import request from "supertest";
import WebSocket from "ws";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as authProtocol from "y-protocols/auth";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { createApp } from "../app.js";
import { createSocketServer } from "../sockets/index.js";
import { YjsCollabServer } from "../realtime/yjsServer.js";
import { CollabTicketService } from "../services/collabTicket.service.js";
import { prisma } from "../config/prisma.js";

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_AUTH = 2;

const TEST_PREFIX = "m4collab";

interface TestUser {
  id: string;
  email: string;
  username: string;
  accessToken: string;
  displayName: string;
}

interface YjsTestClient {
  ws: WebSocket;
  doc: Y.Doc;
  yText: Y.Text;
  awareness: awarenessProtocol.Awareness;
  permissionDeniedMessages: string[];
  closePromise: Promise<{ code: number; reason: string }>;
  syncedPromise: Promise<void>;
  close: () => void;
}

function connectYjsClient(
  wsUrl: string,
  existingDoc?: Y.Doc
): Promise<YjsTestClient> {
  return new Promise((resolve, reject) => {
    const doc = existingDoc ?? new Y.Doc();
    const yText = doc.getText("codemirror");
    const awareness = new awarenessProtocol.Awareness(doc);
    const permissionDeniedMessages: string[] = [];

    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";

    let opened = false;
    let resolveSynced!: () => void;
    const syncedPromise = new Promise<void>((res) => {
      resolveSynced = res;
    });

    let resolveClose!: (info: { code: number; reason: string }) => void;
    const closePromise = new Promise<{ code: number; reason: string }>((res) => {
      resolveClose = res;
    });

    const onDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === "remote" || ws.readyState !== WebSocket.OPEN) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      ws.send(encoding.toUint8Array(encoder));
    };
    doc.on("update", onDocUpdate);

    const onAwarenessUpdate = (
      { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      if (origin === "remote" || ws.readyState !== WebSocket.OPEN) return;
      const changed = added.concat(updated, removed);
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, changed)
      );
      ws.send(encoding.toUint8Array(encoder));
    };
    awareness.on("update", onAwarenessUpdate);

    ws.on("open", () => {
      opened = true;
      // Send SyncStep1
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeSyncStep1(encoder, doc);
      ws.send(encoding.toUint8Array(encoder));

      resolve({
        ws,
        doc,
        yText,
        awareness,
        permissionDeniedMessages,
        closePromise,
        syncedPromise,
        close: () => {
          doc.off("update", onDocUpdate);
          awareness.off("update", onAwarenessUpdate);
          ws.close();
        }
      });
    });

    ws.on("message", (raw) => {
      const data =
        raw instanceof Uint8Array
          ? raw
          : new Uint8Array(raw as ArrayBuffer);
      const decoder = decoding.createDecoder(data);
      const msgType = decoding.readVarUint(decoder);

      if (msgType === MESSAGE_SYNC) {
        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        const syncType = syncProtocol.readSyncMessage(decoder, encoder, doc, "remote");
        if (encoding.length(encoder) > 1 && ws.readyState === WebSocket.OPEN) {
          ws.send(encoding.toUint8Array(encoder));
        }
        if (syncType === syncProtocol.messageYjsSyncStep2) {
          resolveSynced();
        }
      } else if (msgType === MESSAGE_AWARENESS) {
        awarenessProtocol.applyAwarenessUpdate(
          awareness,
          decoding.readVarUint8Array(decoder),
          "remote"
        );
      } else if (msgType === MESSAGE_AUTH) {
        authProtocol.readAuthMessage(decoder, doc, (_ydoc, reason) => {
          permissionDeniedMessages.push(reason);
        });
      }
    });

    ws.on("error", (err) => {
      if (!opened) {
        doc.off("update", onDocUpdate);
        awareness.off("update", onAwarenessUpdate);
        reject(err);
      }
    });

    ws.on("close", (code, reasonBuf) => {
      doc.off("update", onDocUpdate);
      awareness.off("update", onAwarenessUpdate);
      resolveClose({ code, reason: reasonBuf.toString() });
    });
  });
}

function expectWsRejected(wsUrl: string): Promise<{ statusCode?: number; error?: Error }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let settled = false;
    ws.on("unexpected-response", (_req, res) => {
      const statusCode = res.statusCode;
      res.resume();
      if (!settled) {
        settled = true;
        resolve({ statusCode });
      }
    });
    ws.on("open", () => {
      ws.close();
      if (!settled) {
        settled = true;
        reject(new Error("Expected WebSocket upgrade to be rejected, but it succeeded."));
      }
    });
    ws.on("error", (err) => {
      if (!settled) {
        settled = true;
        resolve({ error: err });
      }
    });
  });
}

async function waitFor(condition: () => boolean, timeoutMs: number = 3000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition.");
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

describe("Milestone 4: Real-Time Collaboration, Security & Persistence", () => {
  let app: ReturnType<typeof createApp>;
  let httpServer: HttpServer;
  let ioServer: ReturnType<typeof createSocketServer>;
  let yjsServer: YjsCollabServer;
  let baseUrl: string;
  let wsBaseUrl: string;

  let owner: TestUser;
  let editor: TestUser;
  let viewer: TestUser;
  let outsider: TestUser;

  async function registerUser(suffix: string): Promise<TestUser> {
    const username = `${TEST_PREFIX}_${suffix}_${Date.now().toString(36)}`;
    const email = `${username}@example.com`;
    const res = await request(app).post("/api/auth/register").send({
      fullName: `User ${suffix}`,
      username,
      email,
      password: "Password123!",
      confirmPassword: "Password123!"
    });
    expect(res.status).toBe(201);
    return {
      id: res.body.user.id,
      email,
      username,
      accessToken: res.body.accessToken,
      displayName: res.body.user.displayName
    };
  }

  async function createTestRoom(
    token: string,
    opts: { name?: string; visibility?: "PUBLIC" | "PRIVATE"; defaultLanguage?: string } = {}
  ) {
    const res = await request(app)
      .post("/api/rooms")
      .set("Authorization", `Bearer ${token}`)
      .send({
        name: opts.name ?? "Collab Room",
        visibility: opts.visibility ?? "PRIVATE",
        defaultLanguage: opts.defaultLanguage ?? "typescript"
      });
    expect(res.status).toBe(201);
    return res.body.room as { id: string; roomCode: string };
  }

  async function inviteAndJoin(
    roomId: string,
    ownerToken: string,
    inviteeToken: string,
    role: "EDITOR" | "VIEWER" | "ADMIN"
  ) {
    const inv = await request(app)
      .post(`/api/rooms/${roomId}/invitations`)
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ role });
    expect(inv.status).toBe(201);

    const acc = await request(app)
      .post(`/api/invitations/${inv.body.invitation.token}/accept`)
      .set("Authorization", `Bearer ${inviteeToken}`);
    expect(acc.status).toBe(200);
  }

  async function getFiles(roomId: string, token: string) {
    const res = await request(app)
      .get(`/api/rooms/${roomId}/files`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    return res.body.files as Array<{ id: string; path: string; language: string }>;
  }

  async function getTicket(
    roomId: string,
    token: string,
    purpose: "yjs" | "socket",
    fileId?: string
  ) {
    const res = await request(app)
      .post(`/api/rooms/${roomId}/collab/ticket`)
      .set("Authorization", `Bearer ${token}`)
      .send({ purpose, fileId });
    return res;
  }

  beforeAll(async () => {
    app = createApp();
    httpServer = createServer(app);
    ioServer = createSocketServer(httpServer);
    yjsServer = new YjsCollabServer(httpServer, {
      debounceMs: 80,
      maxWaitMs: 250,
      compactionThreshold: 3,
      idleEvictMs: 5000
    });

    await new Promise<void>((resolve) => {
      httpServer.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
    wsBaseUrl = `ws://127.0.0.1:${addr.port}/ws/yjs`;

    owner = await registerUser("owner");
    editor = await registerUser("editor");
    viewer = await registerUser("viewer");
    outsider = await registerUser("outsider");
  });

  beforeEach(() => {
    CollabTicketService.clearStoreForTests();
  });

  afterAll(async () => {
    await yjsServer.shutdown();
    ioServer.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));

    await prisma.user.deleteMany({
      where: { username: { startsWith: TEST_PREFIX } }
    });
    await prisma.user.deleteMany({
      where: { displayName: { startsWith: "M4Guest" } }
    });
  });

  describe("1. Security & Isolation", () => {
    it("rejects unauthenticated, invalid, expired, and reused single-use Yjs tickets", async () => {
      const room = await createTestRoom(owner.accessToken, { name: "Ticket Security Room" });
      const files = await getFiles(room.id, owner.accessToken);
      const fileId = files[0]!.id;
      const docPath = `room:${room.id}:file:${fileId}`;

      // 1. Missing ticket
      const missing = await expectWsRejected(`${wsBaseUrl}/${docPath}`);
      expect(missing.statusCode).toBe(401);

      // 2. Invalid ticket
      const invalid = await expectWsRejected(`${wsBaseUrl}/${docPath}?ticket=deadbeefdeadbeefdeadbeefdeadbeef`);
      expect(invalid.statusCode).toBe(401);

      // 3. Expired ticket (issue directly with 1ms TTL)
      const ownerRecord = await prisma.user.findUniqueOrThrow({ where: { id: owner.id } });
      const expiredTicket = await CollabTicketService.issueTicket(ownerRecord, room.id, "yjs", fileId, 1);
      await new Promise((r) => setTimeout(r, 25));
      const expired = await expectWsRejected(`${wsBaseUrl}/${docPath}?ticket=${expiredTicket.ticket}`);
      expect(expired.statusCode).toBe(401);

      // 4. Single-use ticket succeeds once, then replay is rejected
      const fresh = await getTicket(room.id, owner.accessToken, "yjs", fileId);
      expect(fresh.status).toBe(201);
      const client = await connectYjsClient(`${wsBaseUrl}/${docPath}?ticket=${fresh.body.ticket}`);
      await client.syncedPromise;

      const replay = await expectWsRejected(`${wsBaseUrl}/${docPath}?ticket=${fresh.body.ticket}`);
      expect(replay.statusCode).toBe(401);

      client.close();
    });

    it("rejects non-members from private rooms, file APIs, and cross-room/cross-file tickets", async () => {
      const roomA = await createTestRoom(owner.accessToken, { name: "Private A", visibility: "PRIVATE" });
      const roomB = await createTestRoom(owner.accessToken, { name: "Private B", visibility: "PRIVATE" });
      const filesA = await getFiles(roomA.id, owner.accessToken);
      const filesB = await getFiles(roomB.id, owner.accessToken);

      // Create second file in Room A
      const secondFileRes = await request(app)
        .post(`/api/rooms/${roomA.id}/files`)
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ path: "helper.ts", language: "typescript" });
      expect(secondFileRes.status).toBe(201);
      const fileA1 = filesA[0]!.id;
      const fileA2 = secondFileRes.body.file.id;
      const fileB1 = filesB[0]!.id;

      // Outsider cannot list files or obtain a ticket for Private Room A
      const outsiderFiles = await request(app)
        .get(`/api/rooms/${roomA.id}/files`)
        .set("Authorization", `Bearer ${outsider.accessToken}`);
      expect(outsiderFiles.status).toBe(403);

      const outsiderTicket = await getTicket(roomA.id, outsider.accessToken, "yjs", fileA1);
      expect(outsiderTicket.status).toBe(403);

      // Cross-room isolation: ticket issued for Room A cannot connect to Room B
      const ticketA = await getTicket(roomA.id, owner.accessToken, "yjs", fileA1);
      const crossRoom = await expectWsRejected(
        `${wsBaseUrl}/room:${roomB.id}:file:${fileB1}?ticket=${ticketA.body.ticket}`
      );
      expect(crossRoom.statusCode).toBe(403);

      // Cross-file isolation: ticket issued for File A1 cannot connect to File A2
      const ticketA1 = await getTicket(roomA.id, owner.accessToken, "yjs", fileA1);
      const crossFile = await expectWsRejected(
        `${wsBaseUrl}/room:${roomA.id}:file:${fileA2}?ticket=${ticketA1.body.ticket}`
      );
      expect(crossFile.statusCode).toBe(403);
    });

    it("enforces file RBAC and rejects unsafe path traversal filenames", async () => {
      const room = await createTestRoom(owner.accessToken, { name: "File RBAC Room" });
      await inviteAndJoin(room.id, owner.accessToken, viewer.accessToken, "VIEWER");
      const files = await getFiles(room.id, owner.accessToken);

      // Viewer can list files
      const viewerList = await request(app)
        .get(`/api/rooms/${room.id}/files`)
        .set("Authorization", `Bearer ${viewer.accessToken}`);
      expect(viewerList.status).toBe(200);

      // Viewer cannot create, rename, or delete files
      const viewerCreate = await request(app)
        .post(`/api/rooms/${room.id}/files`)
        .set("Authorization", `Bearer ${viewer.accessToken}`)
        .send({ path: "hack.ts" });
      expect(viewerCreate.status).toBe(403);

      const viewerRename = await request(app)
        .patch(`/api/rooms/${room.id}/files/${files[0]!.id}`)
        .set("Authorization", `Bearer ${viewer.accessToken}`)
        .send({ path: "renamed.ts" });
      expect(viewerRename.status).toBe(403);

      const viewerDelete = await request(app)
        .delete(`/api/rooms/${room.id}/files/${files[0]!.id}`)
        .set("Authorization", `Bearer ${viewer.accessToken}`);
      expect(viewerDelete.status).toBe(403);

      // Unsafe path traversal rejected with 400
      const traversal = await request(app)
        .post(`/api/rooms/${room.id}/files`)
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ path: "../../etc/passwd" });
      expect(traversal.status).toBe(400);
    });

    it("enforces guest session expiration on ticket issuance and WebSocket connect", async () => {
      const guestRes = await request(app)
        .post("/api/auth/guest")
        .send({ displayName: "M4Guest_Expiring" });
      expect(guestRes.status).toBe(201);
      const guestToken = guestRes.body.accessToken as string;
      const guestId = guestRes.body.user.id as string;

      const room = await createTestRoom(owner.accessToken, { name: "Guest Expiry Room", visibility: "PUBLIC" });
      await request(app)
        .post(`/api/rooms/${room.id}/join`)
        .set("Authorization", `Bearer ${guestToken}`);
      const files = await getFiles(room.id, guestToken);
      const fileId = files[0]!.id;

      // Issue ticket while guest is valid, then expire guest in DB before upgrade
      const ticketRes = await getTicket(room.id, guestToken, "yjs", fileId);
      expect(ticketRes.status).toBe(201);

      await prisma.user.update({
        where: { id: guestId },
        data: { guestExpiresAt: new Date(Date.now() - 10_000) }
      });

      const rejected = await expectWsRejected(
        `${wsBaseUrl}/room:${room.id}:file:${fileId}?ticket=${ticketRes.body.ticket}`
      );
      expect(rejected.statusCode).toBe(401);

      // Also rejected on new ticket request
      const newTicket = await getTicket(room.id, guestToken, "yjs", fileId);
      expect(newTicket.status).toBe(401);
    });

    it("rejects VIEWER Yjs document updates server-side and immediately terminates revoked members", async () => {
      const room = await createTestRoom(owner.accessToken, { name: "Viewer & Revoke Room" });
      await inviteAndJoin(room.id, owner.accessToken, editor.accessToken, "EDITOR");
      await inviteAndJoin(room.id, owner.accessToken, viewer.accessToken, "VIEWER");
      const files = await getFiles(room.id, owner.accessToken);
      const fileId = files[0]!.id;
      const docPath = `room:${room.id}:file:${fileId}`;

      const [tEditor, tViewer] = await Promise.all([
        getTicket(room.id, editor.accessToken, "yjs", fileId),
        getTicket(room.id, viewer.accessToken, "yjs", fileId)
      ]);

      const editorClient = await connectYjsClient(`${wsBaseUrl}/${docPath}?ticket=${tEditor.body.ticket}`);
      const viewerClient = await connectYjsClient(`${wsBaseUrl}/${docPath}?ticket=${tViewer.body.ticket}`);
      await Promise.all([editorClient.syncedPromise, viewerClient.syncedPromise]);

      const initialText = editorClient.yText.toString();

      // Editor mutation succeeds and reaches Viewer
      editorClient.yText.insert(0, "// editor-ok\n");
      await waitFor(() => viewerClient.yText.toString().startsWith("// editor-ok\n"));

      // Viewer manually attempts to mutate its local Y.Doc and transmit update frame
      viewerClient.yText.insert(0, "// HACKED_BY_VIEWER\n");

      // Server MUST reply with PermissionDenied and MUST NOT propagate to Editor
      await waitFor(() => viewerClient.permissionDeniedMessages.length > 0);
      expect(viewerClient.permissionDeniedMessages[0]).toContain("READ_ONLY_VIEWER");
      await new Promise((r) => setTimeout(r, 100));
      expect(editorClient.yText.toString()).toBe(`// editor-ok\n${initialText}`);
      expect(editorClient.yText.toString()).not.toContain("HACKED_BY_VIEWER");

      // Demote Editor -> Viewer live and verify subsequent writes are immediately rejected
      const membersRes = await request(app)
        .get(`/api/rooms/${room.id}/members`)
        .set("Authorization", `Bearer ${owner.accessToken}`);
      const editorMember = membersRes.body.members.find((m: any) => m.userId === editor.id);
      const demoteRes = await request(app)
        .patch(`/api/rooms/${room.id}/members/${editorMember.id}/role`)
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ role: "VIEWER" });
      expect(demoteRes.status).toBe(200);

      editorClient.yText.insert(0, "// AFTER_DEMOTION\n");
      await waitFor(() => editorClient.permissionDeniedMessages.length > 0);
      expect(editorClient.permissionDeniedMessages[0]).toContain("READ_ONLY_VIEWER");

      // Remove member -> active WebSocket connection MUST be immediately terminated with 4403
      const removeRes = await request(app)
        .delete(`/api/rooms/${room.id}/members/${editorMember.id}`)
        .set("Authorization", `Bearer ${owner.accessToken}`);
      expect(removeRes.status).toBe(200);

      const closeInfo = await editorClient.closePromise;
      expect(closeInfo.code).toBe(4403);

      viewerClient.close();
    });
  });

  describe("2. Real-Time Collaboration, Awareness, Presence & Persistence", () => {
    it("synchronizes simultaneous edits, remote awareness cursors, and multi-file isolation", async () => {
      const room = await createTestRoom(owner.accessToken, { name: "Simultaneous Edit Room" });
      await inviteAndJoin(room.id, owner.accessToken, editor.accessToken, "EDITOR");

      // Create second independent file
      const file2Res = await request(app)
        .post(`/api/rooms/${room.id}/files`)
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ path: "notes.py", language: "python", content: "# file two\n" });
      expect(file2Res.status).toBe(201);

      const files = await getFiles(room.id, owner.accessToken);
      const file1 = files[0]!;
      const file2 = file2Res.body.file as { id: string };

      const [t1Owner, t1Editor, t2Owner] = await Promise.all([
        getTicket(room.id, owner.accessToken, "yjs", file1.id),
        getTicket(room.id, editor.accessToken, "yjs", file1.id),
        getTicket(room.id, owner.accessToken, "yjs", file2.id)
      ]);

      const cOwner = await connectYjsClient(`${wsBaseUrl}/room:${room.id}:file:${file1.id}?ticket=${t1Owner.body.ticket}`);
      const cEditor = await connectYjsClient(`${wsBaseUrl}/room:${room.id}:file:${file1.id}?ticket=${t1Editor.body.ticket}`);
      const cFile2 = await connectYjsClient(`${wsBaseUrl}/room:${room.id}:file:${file2.id}?ticket=${t2Owner.body.ticket}`);
      await Promise.all([cOwner.syncedPromise, cEditor.syncedPromise, cFile2.syncedPromise]);

      // Clear starter text cleanly then perform simultaneous edits
      cOwner.doc.transact(() => {
        cOwner.yText.delete(0, cOwner.yText.length);
        cOwner.yText.insert(0, "START_END");
      });
      await waitFor(() => cEditor.yText.toString() === "START_END");

      // Simultaneous edits at different positions + same position
      cOwner.yText.insert(5, "_OWNER");
      cEditor.yText.insert(cEditor.yText.length, "_EDITOR");

      await waitFor(
        () =>
          cOwner.yText.toString() === cEditor.yText.toString() &&
          cOwner.yText.toString().includes("_OWNER") &&
          cOwner.yText.toString().includes("_EDITOR")
      );

      // File 2 MUST remain completely isolated from File 1 edits
      expect(cFile2.yText.toString()).toBe("# file two\n");
      cFile2.yText.insert(cFile2.yText.length, "print('isolated')\n");
      await new Promise((r) => setTimeout(r, 80));
      expect(cOwner.yText.toString()).not.toContain("isolated");

      // Remote cursor awareness synchronization & disconnect cleanup
      cOwner.awareness.setLocalStateField("user", { name: owner.displayName, color: "#60a5fa" });
      cOwner.awareness.setLocalStateField("cursor", { anchor: 3, head: 6 });

      await waitFor(() => {
        for (const [cid, state] of cEditor.awareness.getStates().entries()) {
          if (cid !== cEditor.doc.clientID && (state as any)?.user?.name === owner.displayName) {
            return (state as any)?.cursor?.head === 6;
          }
        }
        return false;
      });

      // Disconnect owner -> awareness state must be removed cleanly from editor's awareness map
      const ownerClientId = cOwner.doc.clientID;
      cOwner.close();
      await waitFor(() => !cEditor.awareness.getStates().has(ownerClientId));

      cEditor.close();
      cFile2.close();
    });

    it("tracks live Socket.IO presence with multi-tab deduplication and rejects unauthenticated sockets", async () => {
      const room = await createTestRoom(owner.accessToken, { name: "Presence Room" });
      await inviteAndJoin(room.id, owner.accessToken, editor.accessToken, "EDITOR");

      // Unauthenticated Socket.IO connection must fail
      const unauthSocket = ioClient(baseUrl, {
        transports: ["websocket"],
        reconnection: false
      });
      const unauthErr = await new Promise<Error>((resolve) => {
        unauthSocket.on("connect_error", (err) => resolve(err));
      });
      expect(unauthErr.message).toContain("MISSING_TICKET");
      unauthSocket.disconnect();

      // Connect Owner tab 1 + Owner tab 2 + Editor tab 1
      const [s1, s2, s3] = await Promise.all([
        getTicket(room.id, owner.accessToken, "socket"),
        getTicket(room.id, owner.accessToken, "socket"),
        getTicket(room.id, editor.accessToken, "socket")
      ]);

      const connectPresence = (ticket: string): Promise<{ socket: ClientSocket; initial: any[] }> =>
        new Promise((resolve, reject) => {
          const sock = ioClient(baseUrl, {
            transports: ["websocket"],
            reconnection: false,
            auth: { ticket }
          });
          sock.on("presence:state", ({ participants }) => resolve({ socket: sock, initial: participants }));
          sock.on("connect_error", reject);
        });

      const ownerTab1 = await connectPresence(s1.body.ticket);
      expect(ownerTab1.initial).toHaveLength(1);
      expect(ownerTab1.initial[0].userId).toBe(owner.id);

      const ownerTab2 = await connectPresence(s2.body.ticket);
      // Multi-tab deduplication: still 1 unique participant with connections === 2
      expect(ownerTab2.initial).toHaveLength(1);
      expect(ownerTab2.initial[0].connections).toBe(2);

      let joinedEvent: any = null;
      ownerTab1.socket.on("presence:joined", (payload) => {
        joinedEvent = payload;
      });
      const editorTab = await connectPresence(s3.body.ticket);
      await waitFor(() => joinedEvent !== null);
      expect(joinedEvent.participant.userId).toBe(editor.id);

      let leftUserId: string | null = null;
      ownerTab1.socket.on("presence:left", ({ userId }) => {
        leftUserId = userId;
      });

      // Closing Owner tab 2 should NOT fire presence:left since tab 1 is still open
      ownerTab2.socket.disconnect();
      await new Promise((r) => setTimeout(r, 120));
      expect(leftUserId).toBeNull();

      // Closing Editor's only tab fires presence:left
      editorTab.socket.disconnect();
      await waitFor(() => leftUserId === editor.id);

      ownerTab1.socket.disconnect();
    });

    it("merges offline edits on reconnect and recovers persisted documents after full server restart", async () => {
      const room = await createTestRoom(owner.accessToken, { name: "Restart Recovery Room" });
      await inviteAndJoin(room.id, owner.accessToken, editor.accessToken, "EDITOR");
      const files = await getFiles(room.id, owner.accessToken);
      const fileId = files[0]!.id;
      const docPath = `room:${room.id}:file:${fileId}`;

      const [tOwner, tEditor] = await Promise.all([
        getTicket(room.id, owner.accessToken, "yjs", fileId),
        getTicket(room.id, editor.accessToken, "yjs", fileId)
      ]);

      const cOwner = await connectYjsClient(`${wsBaseUrl}/${docPath}?ticket=${tOwner.body.ticket}`);
      const cEditor = await connectYjsClient(`${wsBaseUrl}/${docPath}?ticket=${tEditor.body.ticket}`);
      await Promise.all([cOwner.syncedPromise, cEditor.syncedPromise]);

      cOwner.doc.transact(() => {
        cOwner.yText.delete(0, cOwner.yText.length);
        cOwner.yText.insert(0, "const v = 1;\n");
      });
      await waitFor(() => cEditor.yText.toString() === "const v = 1;\n");

      // Editor disconnects, makes offline edit to its preserved Y.Doc while Owner also edits
      const offlineDoc = cEditor.doc;
      cEditor.close();
      await cEditor.closePromise;

      cOwner.yText.insert(cOwner.yText.length, "// online-edit\n");
      offlineDoc.getText("codemirror").insert(0, "// offline-edit\n");

      // Editor reconnects with a fresh single-use ticket reusing offlineDoc
      const tReconnect = await getTicket(room.id, editor.accessToken, "yjs", fileId);
      const cEditorReconnected = await connectYjsClient(
        `${wsBaseUrl}/${docPath}?ticket=${tReconnect.body.ticket}`,
        offlineDoc
      );
      await cEditorReconnected.syncedPromise;

      await waitFor(
        () =>
          cOwner.yText.toString() === cEditorReconnected.yText.toString() &&
          cOwner.yText.toString().includes("// offline-edit\n") &&
          cOwner.yText.toString().includes("// online-edit\n")
      );

      const expectedFinalText = cOwner.yText.toString();

      // Disconnect clients and flush/restart a brand-new YjsCollabServer instance (simulating server restart)
      cOwner.close();
      cEditorReconnected.close();
      await Promise.all([cOwner.closePromise, cEditorReconnected.closePromise]);
      await yjsServer.flushAll();

      // Verify PostgreSQL persisted the exact plain text & binary Yjs state
      const persistedFile = await prisma.projectFile.findUniqueOrThrow({ where: { id: fileId } });
      expect(persistedFile.content).toBe(expectedFinalText);
      expect(persistedFile.yjsState).not.toBeNull();
      expect(persistedFile.version).toBeGreaterThanOrEqual(1);

      // Boot a brand-new HTTP + YjsCollabServer instance with zero in-memory documents
      const restartHttp = createServer(app);
      const restartYjs = new YjsCollabServer(restartHttp, { debounceMs: 50, maxWaitMs: 200 });
      await new Promise<void>((res) => restartHttp.listen(0, "127.0.0.1", () => res()));
      const restartPort = (restartHttp.address() as AddressInfo).port;
      expect(restartYjs.getActiveDocumentCount()).toBe(0);

      const tAfterRestart = await getTicket(room.id, owner.accessToken, "yjs", fileId);
      const cRecovered = await connectYjsClient(
        `ws://127.0.0.1:${restartPort}/ws/yjs/${docPath}?ticket=${tAfterRestart.body.ticket}`
      );
      await cRecovered.syncedPromise;

      expect(cRecovered.yText.toString()).toBe(expectedFinalText);

      cRecovered.close();
      await cRecovered.closePromise;
      await restartYjs.shutdown();
      await new Promise<void>((res) => restartHttp.close(() => res()));

      // Re-register primary test yjsServer with realtimeHub for safety
    });
  });
});
