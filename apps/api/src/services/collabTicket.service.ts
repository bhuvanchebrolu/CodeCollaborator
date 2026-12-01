import crypto from "node:crypto";
import type { User } from "@prisma/client";
import type { CollabTicketResponse, PublicUser, RoomRole } from "@ccx/shared";
import { prisma } from "../config/prisma.js";
import { RoomError } from "./room.service.js";
import { getParticipantColor } from "../utils/userColor.js";

export type TicketPurpose = "yjs" | "socket";

export interface StoredCollabTicket {
  ticketHash: string;
  userId: string;
  roomId: string;
  fileId?: string;
  role: RoomRole;
  purpose: TicketPurpose;
  expiresAt: number;
  consumed: boolean;
}

export interface VerifiedCollabSession {
  userId: string;
  roomId: string;
  fileId?: string;
  role: RoomRole;
  color: string;
  guestExpiresAt: Date | null;
  user: PublicUser;
}

export class TicketAuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 401
  ) {
    super(message);
    this.name = "TicketAuthError";
  }
}

const DEFAULT_TICKET_TTL_MS = 30_000; // 30 seconds, single-use

function hashTicket(rawTicket: string): string {
  return crypto.createHash("sha256").update(rawTicket).digest("hex");
}

export function buildDocName(roomId: string, fileId: string): string {
  return `room:${roomId}:file:${fileId}`;
}

export function parseDocName(docName: string): { roomId: string; fileId: string } | null {
  const decoded = decodeURIComponent(docName);
  const match = /^room:([a-zA-Z0-9_-]+):file:([a-zA-Z0-9_-]+)$/.exec(decoded);
  if (!match || !match[1] || !match[2]) return null;
  return { roomId: match[1], fileId: match[2] };
}

class CollabTicketStore {
  private readonly tickets = new Map<string, StoredCollabTicket>();
  private cleanupInterval: NodeJS.Timeout | null = null;

  constructor() {
    this.cleanupInterval = setInterval(() => this.pruneExpired(), 60_000);
    this.cleanupInterval.unref();
  }

  save(ticket: StoredCollabTicket): void {
    this.tickets.set(ticket.ticketHash, ticket);
  }

  take(rawTicket: string): { record: StoredCollabTicket; alreadyUsed: boolean } | null {
    const hash = hashTicket(rawTicket);
    const record = this.tickets.get(hash);
    if (!record) return null;

    if (record.consumed) {
      return { record, alreadyUsed: true };
    }

    record.consumed = true;
    return { record, alreadyUsed: false };
  }

  pruneExpired(): void {
    const now = Date.now();
    for (const [hash, record] of this.tickets.entries()) {
      if (record.expiresAt + 60_000 < now) {
        this.tickets.delete(hash);
      }
    }
  }

  clear(): void {
    this.tickets.clear();
  }
}

const ticketStore = new CollabTicketStore();

export class CollabTicketService {
  static async issueTicket(
    user: User,
    roomId: string,
    purpose: TicketPurpose,
    fileId?: string,
    ttlMs: number = DEFAULT_TICKET_TTL_MS
  ): Promise<CollabTicketResponse> {
    if (user.kind === "GUEST" && user.guestExpiresAt && user.guestExpiresAt < new Date()) {
      throw new RoomError("GUEST_EXPIRED", "Guest session has expired.", 401);
    }

    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        members: {
          where: { userId: user.id, status: "ACTIVE" }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    if (room.status !== "ACTIVE") {
      throw new RoomError("ROOM_ARCHIVED", "This room is archived and cannot accept connections.", 403);
    }

    if (room.expiresAt && room.expiresAt < new Date()) {
      throw new RoomError("ROOM_EXPIRED", "This collaborative room has expired.", 410);
    }

    const membership = room.members[0];
    if (!membership) {
      throw new RoomError("FORBIDDEN", "You must be an active member of this room to connect.", 403);
    }

    if (purpose === "yjs") {
      if (!fileId) {
        throw new RoomError("BAD_REQUEST", "fileId is required for a Yjs connection ticket.", 400);
      }

      const file = await prisma.projectFile.findUnique({
        where: { id: fileId },
        include: { project: { select: { roomId: true } } }
      });

      if (!file || file.project.roomId !== room.id) {
        throw new RoomError("FILE_NOT_FOUND", "File does not exist in this room.", 404);
      }
    }

    const rawTicket = crypto.randomBytes(32).toString("hex");
    const expiresAtMs = Date.now() + ttlMs;

    ticketStore.save({
      ticketHash: hashTicket(rawTicket),
      userId: user.id,
      roomId: room.id,
      fileId: purpose === "yjs" ? fileId : undefined,
      role: membership.role as RoomRole,
      purpose,
      expiresAt: expiresAtMs,
      consumed: false
    });

    return {
      ticket: rawTicket,
      expiresAt: new Date(expiresAtMs).toISOString(),
      roomId: room.id,
      fileId: purpose === "yjs" ? fileId : undefined,
      role: membership.role as RoomRole,
      docName: purpose === "yjs" && fileId ? buildDocName(room.id, fileId) : undefined,
      color: getParticipantColor(user.id)
    };
  }

  static async consumeAndVerifyTicket(
    rawTicket: string | null | undefined,
    expected: { purpose: TicketPurpose; roomId?: string; fileId?: string }
  ): Promise<VerifiedCollabSession> {
    if (!rawTicket || typeof rawTicket !== "string" || rawTicket.trim().length < 16) {
      throw new TicketAuthError("MISSING_TICKET", "Authentication ticket is required.", 401);
    }

    const taken = ticketStore.take(rawTicket.trim());
    if (!taken) {
      throw new TicketAuthError("INVALID_TICKET", "Invalid or unknown connection ticket.", 401);
    }

    if (taken.alreadyUsed) {
      throw new TicketAuthError("TICKET_REUSED", "Connection ticket has already been used.", 401);
    }

    const { record } = taken;

    if (record.expiresAt < Date.now()) {
      throw new TicketAuthError("TICKET_EXPIRED", "Connection ticket has expired.", 401);
    }

    if (record.purpose !== expected.purpose) {
      throw new TicketAuthError("TICKET_PURPOSE_MISMATCH", "Ticket is not valid for this channel.", 403);
    }

    if (expected.roomId && record.roomId !== expected.roomId) {
      throw new TicketAuthError("TICKET_ROOM_MISMATCH", "Ticket is not scoped to this room.", 403);
    }

    if (expected.purpose === "yjs" && expected.fileId && record.fileId !== expected.fileId) {
      throw new TicketAuthError("TICKET_FILE_MISMATCH", "Ticket is not scoped to this file.", 403);
    }

    // Re-verify live DB state (user, guest expiry, room status/expiry, active membership, file ownership)
    const [user, room, membership] = await Promise.all([
      prisma.user.findUnique({ where: { id: record.userId } }),
      prisma.room.findUnique({ where: { id: record.roomId } }),
      prisma.roomMember.findUnique({
        where: {
          roomId_userId: {
            roomId: record.roomId,
            userId: record.userId
          }
        }
      })
    ]);

    if (!user) {
      throw new TicketAuthError("USER_NOT_FOUND", "Authenticated user no longer exists.", 401);
    }

    if (user.kind === "GUEST" && user.guestExpiresAt && user.guestExpiresAt < new Date()) {
      throw new TicketAuthError("GUEST_EXPIRED", "Guest session has expired.", 401);
    }

    if (!room || room.status !== "ACTIVE") {
      throw new TicketAuthError("ROOM_UNAVAILABLE", "Room is unavailable or archived.", 403);
    }

    if (room.expiresAt && room.expiresAt < new Date()) {
      throw new TicketAuthError("ROOM_EXPIRED", "Room has expired.", 410);
    }

    if (!membership || membership.status !== "ACTIVE") {
      throw new TicketAuthError("MEMBERSHIP_REVOKED", "You are no longer an active member of this room.", 403);
    }

    if (record.purpose === "yjs" && record.fileId) {
      const file = await prisma.projectFile.findUnique({
        where: { id: record.fileId },
        include: { project: { select: { roomId: true } } }
      });

      if (!file || file.project.roomId !== room.id) {
        throw new TicketAuthError("FILE_NOT_FOUND", "Target file does not exist in this room.", 404);
      }
    }

    return {
      userId: user.id,
      roomId: room.id,
      fileId: record.fileId,
      role: membership.role as RoomRole, // Always derive latest role from DB!
      color: getParticipantColor(user.id),
      guestExpiresAt: user.guestExpiresAt,
      user: {
        id: user.id,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
        kind: user.kind === "REGISTERED" ? "registered" : "guest",
        username: user.username
      }
    };
  }

  static clearStoreForTests(): void {
    ticketStore.clear();
  }
}
