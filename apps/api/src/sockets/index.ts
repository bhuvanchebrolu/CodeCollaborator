import crypto from "node:crypto";
import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import type {
  ClientToServerEvents,
  InterServerEvents,
  PresenceParticipant,
  ProjectFileInfo,
  RoomRole,
  ServerToClientEvents,
  SocketData
} from "@ccx/shared";
import { env } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import {
  CollabTicketService,
  TicketAuthError
} from "../services/collabTicket.service.js";
import { realtimeHub } from "../realtime/realtimeHub.js";

interface RoomUserPresence {
  participant: PresenceParticipant;
  socketIds: Set<string>;
}

function socketRoomChannel(roomId: string): string {
  return `room:${roomId}`;
}

export function createSocketServer(httpServer: HttpServer) {
  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer, {
    cors: {
      origin: env.WEB_ORIGIN,
      credentials: true
    },
    destroyUpgrade: false,
    transports: ["websocket", "polling"]
  });

  // roomId -> (userId -> RoomUserPresence)
  const roomPresence = new Map<string, Map<string, RoomUserPresence>>();

  function getRoomParticipants(roomId: string): PresenceParticipant[] {
    const users = roomPresence.get(roomId);
    if (!users) return [];
    return Array.from(users.values()).map((entry) => ({
      ...entry.participant,
      connections: entry.socketIds.size,
      online: entry.socketIds.size > 0
    }));
  }

  // Authenticate every Socket.IO handshake using a single-use ticket (never trust client userId/roomId)
  io.use(async (socket, next) => {
    try {
      const authTicket =
        typeof socket.handshake.auth?.ticket === "string"
          ? socket.handshake.auth.ticket
          : typeof socket.handshake.query?.ticket === "string"
          ? socket.handshake.query.ticket
          : null;

      const session = await CollabTicketService.consumeAndVerifyTicket(authTicket, {
        purpose: "socket"
      });

      socket.data.userId = session.userId;
      socket.data.roomId = session.roomId;
      socket.data.role = session.role;
      socket.data.color = session.color;
      socket.data.user = session.user;
      socket.data.activeFileId = null;

      next();
    } catch (err) {
      if (err instanceof TicketAuthError) {
        const error = new Error(`${err.code}: ${err.message}`);
        next(error);
        return;
      }
      next(new Error("UNAUTHORIZED: Failed to authenticate collaboration socket."));
    }
  });

  io.on("connection", async (socket) => {
    const { userId, roomId, role, color, user } = socket.data;
    const channel = socketRoomChannel(roomId);

    await socket.join(channel);

    let usersMap = roomPresence.get(roomId);
    if (!usersMap) {
      usersMap = new Map();
      roomPresence.set(roomId, usersMap);
    }

    let entry = usersMap.get(userId);
    const isFirstConnectionForUser = !entry;

    if (!entry) {
      entry = {
        participant: {
          userId,
          displayName: user.displayName,
          username: user.username,
          avatarUrl: user.avatarUrl,
          kind: user.kind,
          role,
          color,
          online: true,
          connections: 1,
          activeFileId: null,
          joinedAt: new Date().toISOString()
        },
        socketIds: new Set([socket.id])
      };
      usersMap.set(userId, entry);
    } else {
      entry.socketIds.add(socket.id);
      entry.participant.role = role;
      entry.participant.connections = entry.socketIds.size;
      entry.participant.online = true;
    }

    // Update lastActiveAt in DB (non-blocking, never removes membership)
    void prisma.roomMember
      .update({
        where: { roomId_userId: { roomId, userId } },
        data: { lastActiveAt: new Date(), lastSeenAt: new Date() }
      })
      .catch(() => undefined);

    if (isFirstConnectionForUser) {
      void prisma.activityEvent
        .create({
          data: {
            roomId,
            userId,
            eventType: "COLLAB_JOINED",
            metadata: { role }
          }
        })
        .catch(() => undefined);
    }

    socket.emit("system:ready", {
      socketId: socket.id,
      serverTime: new Date().toISOString()
    });

    // Send full live participant snapshot to newly connected socket
    socket.emit("presence:state", {
      roomId,
      participants: getRoomParticipants(roomId)
    });

    // Broadcast join or connection-count update to other room peers
    const snapshot: PresenceParticipant = {
      ...entry.participant,
      connections: entry.socketIds.size,
      online: true
    };
    if (isFirstConnectionForUser) {
      socket.to(channel).emit("presence:joined", { roomId, participant: snapshot });
    } else {
      socket.to(channel).emit("presence:updated", { roomId, participant: snapshot });
    }

    socket.on("presence:setFile", async ({ fileId }) => {
      if (fileId !== null && typeof fileId === "string" && fileId.trim().length > 0) {
        const file = await prisma.projectFile
          .findUnique({
            where: { id: fileId },
            include: { project: { select: { roomId: true } } }
          })
          .catch(() => null);
        if (!file || file.project.roomId !== roomId) return;
      }

      socket.data.activeFileId = fileId;
      const currentEntry = roomPresence.get(roomId)?.get(userId);
      if (currentEntry) {
        currentEntry.participant.activeFileId = fileId;
        io.to(channel).emit("presence:updated", {
          roomId,
          participant: {
            ...currentEntry.participant,
            connections: currentEntry.socketIds.size,
            online: true
          }
        });
      }
    });

    socket.on("chat:send", ({ roomId: targetRoomId, message }, ack) => {
      if (targetRoomId !== roomId) {
        ack({ ok: false, error: "Cannot send messages to another room." });
        return;
      }

      const normalizedMessage = typeof message === "string" ? message.trim() : "";
      if (!normalizedMessage || normalizedMessage.length > 2000) {
        ack({ ok: false, error: "Message must contain 1–2000 characters." });
        return;
      }

      io.to(channel).emit("chat:message", {
        id: crypto.randomUUID(),
        roomId,
        user,
        message: normalizedMessage,
        createdAt: new Date().toISOString()
      });

      ack({ ok: true });
    });

    socket.on("disconnect", () => {
      const map = roomPresence.get(roomId);
      const current = map?.get(userId);
      if (!current) return;

      current.socketIds.delete(socket.id);

      void prisma.roomMember
        .update({
          where: { roomId_userId: { roomId, userId } },
          data: { lastSeenAt: new Date() }
        })
        .catch(() => undefined);

      if (current.socketIds.size === 0) {
        map!.delete(userId);
        if (map!.size === 0) {
          roomPresence.delete(roomId);
        }

        io.to(channel).emit("presence:left", { roomId, userId });

        void prisma.activityEvent
          .create({
            data: {
              roomId,
              userId,
              eventType: "COLLAB_LEFT"
            }
          })
          .catch(() => undefined);
      } else {
        current.participant.connections = current.socketIds.size;
        io.to(channel).emit("presence:updated", {
          roomId,
          participant: { ...current.participant }
        });
      }
    });
  });

  realtimeHub.registerSocket({
    emitMemberRoleChanged: (roomId: string, userId: string, newRole: RoomRole) => {
      const channel = socketRoomChannel(roomId);
      const entry = roomPresence.get(roomId)?.get(userId);
      if (entry) {
        entry.participant.role = newRole;
        for (const sid of entry.socketIds) {
          const sock = io.sockets.sockets.get(sid);
          if (sock) sock.data.role = newRole;
        }
        io.to(channel).emit("presence:updated", {
          roomId,
          participant: {
            ...entry.participant,
            connections: entry.socketIds.size,
            online: true
          }
        });
      }
      io.to(channel).emit("member:roleChanged", { roomId, userId, role: newRole });
    },

    disconnectUserFromRoom: (roomId: string, userId: string, reason: string) => {
      const channel = socketRoomChannel(roomId);
      io.to(channel).emit("member:removed", { roomId, userId, reason });

      const entry = roomPresence.get(roomId)?.get(userId);
      if (entry) {
        for (const sid of Array.from(entry.socketIds)) {
          const sock = io.sockets.sockets.get(sid);
          if (sock) {
            sock.disconnect(true);
          }
        }
      }
    },

    emitRoomClosed: (roomId: string, reason: string) => {
      const channel = socketRoomChannel(roomId);
      io.to(channel).emit("room:closed", { roomId, reason });
      const users = roomPresence.get(roomId);
      if (users) {
        for (const entry of users.values()) {
          for (const sid of Array.from(entry.socketIds)) {
            io.sockets.sockets.get(sid)?.disconnect(true);
          }
        }
        roomPresence.delete(roomId);
      }
    },

    emitRoomUpdated: (roomId: string) => {
      io.to(socketRoomChannel(roomId)).emit("room:updated", { roomId });
    },

    emitFileCreated: (roomId: string, file: ProjectFileInfo) => {
      io.to(socketRoomChannel(roomId)).emit("file:created", { roomId, file });
    },

    emitFileUpdated: (roomId: string, file: ProjectFileInfo) => {
      io.to(socketRoomChannel(roomId)).emit("file:updated", { roomId, file });
    },

    emitFileDeleted: (roomId: string, fileId: string) => {
      io.to(socketRoomChannel(roomId)).emit("file:deleted", { roomId, fileId });
    }
  });

  return io;
}
