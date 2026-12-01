import crypto from "node:crypto";
import { prisma } from "../config/prisma.js";
import { AuthError } from "./auth.service.js";
import { getDefaultFileForLanguage } from "../schemas/collab.schemas.js";
import { realtimeHub } from "../realtime/realtimeHub.js";
import type {
  CreateRoomInput,
  UpdateRoomInput,
  CreateInvitationInput,
  RoomRole,
  RoomDetail,
  RoomListItem,
  RoomMemberInfo,
  RoomInvitationInfo,
  PublicUser
} from "@ccx/shared";
import type { User } from "@prisma/client";

export class RoomError extends AuthError {
  constructor(code: string, message: string, statusCode: number = 400) {
    super(code, message, statusCode);
    this.name = "RoomError";
  }
}

export const ROLE_HIERARCHY: Record<RoomRole, number> = {
  OWNER: 4,
  ADMIN: 3,
  EDITOR: 2,
  VIEWER: 1
};

export function hasMinimumRole(userRole: RoomRole | null | undefined, requiredRole: RoomRole): boolean {
  if (!userRole) return false;
  return ROLE_HIERARCHY[userRole] >= ROLE_HIERARCHY[requiredRole];
}

function generateRoomCode(): string {
  // e.g. ccx-7f9a2b
  const rand = crypto.randomBytes(3).toString("hex");
  return `ccx-${rand}`;
}

function generateInvitationToken(): { rawToken: string; tokenHash: string } {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
  return { rawToken, tokenHash };
}

function toPublicUser(user: {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  kind: "REGISTERED" | "GUEST";
  username?: string | null;
}): PublicUser {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    kind: user.kind === "REGISTERED" ? "registered" : "guest",
    username: user.username
  };
}

export class RoomService {
  static async createRoom(user: User, input: CreateRoomInput): Promise<RoomDetail> {
    const isGuest = user.kind === "GUEST";
    const expiresAt = isGuest && user.guestExpiresAt ? user.guestExpiresAt : null;

    let roomCode = generateRoomCode();
    let collisionCheck = await prisma.room.findUnique({ where: { roomCode } });
    while (collisionCheck) {
      roomCode = generateRoomCode();
      collisionCheck = await prisma.room.findUnique({ where: { roomCode } });
    }

    const slug = `${roomCode}-${Date.now().toString(36)}`;
    const defaultLanguage = input.defaultLanguage ?? "typescript";
    const starterFile = getDefaultFileForLanguage(defaultLanguage, input.name);

    const room = await prisma.room.create({
      data: {
        roomCode,
        slug,
        name: input.name,
        description: input.description,
        visibility: input.visibility ?? "PRIVATE",
        defaultLanguage,
        language: defaultLanguage,
        maxParticipants: input.maxParticipants ?? 10,
        status: "ACTIVE",
        expiresAt,
        ownerId: user.id,
        members: {
          create: {
            userId: user.id,
            role: "OWNER",
            status: "ACTIVE"
          }
        },
        projects: {
          create: {
            name: "Workspace",
            visibility: "ROOM",
            files: {
              create: {
                path: starterFile.path,
                language: starterFile.language,
                content: starterFile.content,
                isActive: true
              }
            }
          }
        }
      },
      include: {
        owner: true,
        members: {
          include: { user: true }
        }
      }
    });

    return this.formatRoomDetail(room, user.id);
  }

  static async getUserRooms(userId: string): Promise<RoomListItem[]> {
    const rooms = await prisma.room.findMany({
      where: {
        status: "ACTIVE",
        members: {
          some: {
            userId,
            status: "ACTIVE"
          }
        }
      },
      include: {
        owner: true,
        members: {
          where: { status: "ACTIVE" },
          select: { userId: true, role: true }
        }
      },
      orderBy: { updatedAt: "desc" }
    });

    return rooms.map((room) => {
      const myMembership = room.members.find((m) => m.userId === userId);
      return {
        id: room.id,
        roomCode: room.roomCode,
        name: room.name,
        description: room.description,
        visibility: room.visibility,
        defaultLanguage: room.defaultLanguage,
        maxParticipants: room.maxParticipants,
        status: room.status,
        expiresAt: room.expiresAt ? room.expiresAt.toISOString() : null,
        owner: toPublicUser(room.owner),
        participantCount: room.members.length,
        myRole: myMembership?.role ?? null,
        createdAt: room.createdAt.toISOString(),
        updatedAt: room.updatedAt.toISOString()
      };
    });
  }

  static async getPublicRooms(options: {
    search?: string;
    language?: string;
    page?: number;
    limit?: number;
  }): Promise<{ rooms: RoomListItem[]; total: number; page: number; totalPages: number }> {
    const page = Math.max(1, options.page ?? 1);
    const limit = Math.min(50, Math.max(1, options.limit ?? 10));
    const skip = (page - 1) * limit;

    const whereClause: any = {
      visibility: "PUBLIC",
      status: "ACTIVE",
      OR: [
        { expiresAt: null },
        { expiresAt: { gt: new Date() } }
      ]
    };

    if (options.search) {
      whereClause.AND = [
        {
          OR: [
            { name: { contains: options.search, mode: "insensitive" } },
            { description: { contains: options.search, mode: "insensitive" } },
            { roomCode: { contains: options.search, mode: "insensitive" } }
          ]
        }
      ];
    }

    if (options.language) {
      whereClause.defaultLanguage = options.language;
    }

    const [rooms, total] = await Promise.all([
      prisma.room.findMany({
        where: whereClause,
        include: {
          owner: true,
          members: {
            where: { status: "ACTIVE" },
            select: { userId: true, role: true }
          }
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit
      }),
      prisma.room.count({ where: whereClause })
    ]);

    return {
      rooms: rooms.map((room) => ({
        id: room.id,
        roomCode: room.roomCode,
        name: room.name,
        description: room.description,
        visibility: room.visibility,
        defaultLanguage: room.defaultLanguage,
        maxParticipants: room.maxParticipants,
        status: room.status,
        expiresAt: room.expiresAt ? room.expiresAt.toISOString() : null,
        owner: toPublicUser(room.owner),
        participantCount: room.members.length,
        myRole: null,
        createdAt: room.createdAt.toISOString(),
        updatedAt: room.updatedAt.toISOString()
      })),
      total,
      page,
      totalPages: Math.ceil(total / limit)
    };
  }

  static async getRoom(roomIdOrCode: string, userId: string): Promise<RoomDetail> {
    const room = await prisma.room.findFirst({
      where: {
        OR: [{ id: roomIdOrCode }, { roomCode: roomIdOrCode }]
      },
      include: {
        owner: true,
        members: {
          where: { status: "ACTIVE" },
          include: { user: true }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    if (room.expiresAt && room.expiresAt < new Date()) {
      throw new RoomError("ROOM_EXPIRED", "This collaborative room has expired.", 410);
    }

    const currentMember = room.members.find((m) => m.userId === userId);

    // Private rooms can only be viewed by current members
    if (room.visibility === "PRIVATE" && !currentMember) {
      throw new RoomError("PRIVATE_ROOM", "This is a private room. An invitation is required.", 403);
    }

    return this.formatRoomDetail(room, userId);
  }

  static async updateRoom(roomId: string, actor: User, input: UpdateRoomInput): Promise<RoomDetail> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        members: { where: { userId: actor.id, status: "ACTIVE" } }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    const actorMembership = room.members[0];
    if (!actorMembership || !hasMinimumRole(actorMembership.role, "ADMIN")) {
      throw new RoomError("FORBIDDEN", "Only room OWNER or ADMIN can modify room settings.", 403);
    }

    // Only OWNER can archive room or change visibility
    if (input.status && actorMembership.role !== "OWNER") {
      throw new RoomError("FORBIDDEN", "Only room OWNER can archive this room.", 403);
    }
    if (input.visibility && actorMembership.role !== "OWNER") {
      throw new RoomError("FORBIDDEN", "Only room OWNER can change visibility settings.", 403);
    }

    const updated = await prisma.room.update({
      where: { id: roomId },
      data: {
        name: input.name,
        description: input.description,
        visibility: input.visibility,
        defaultLanguage: input.defaultLanguage,
        language: input.defaultLanguage,
        maxParticipants: input.maxParticipants,
        status: input.status
      },
      include: {
        owner: true,
        members: {
          where: { status: "ACTIVE" },
          include: { user: true }
        }
      }
    });

    if (input.status === "ARCHIVED") {
      await realtimeHub.onRoomClosed(roomId, "Room archived by owner");
    } else {
      realtimeHub.onRoomUpdated(roomId);
    }

    return this.formatRoomDetail(updated, actor.id);
  }

  static async deleteRoom(roomId: string, actorId: string): Promise<void> {
    const room = await prisma.room.findUnique({
      where: { id: roomId }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    if (room.ownerId !== actorId) {
      throw new RoomError("FORBIDDEN", "Only the room OWNER can delete this room.", 403);
    }

    await realtimeHub.onRoomClosed(roomId, "Room deleted by owner");

    await prisma.room.delete({
      where: { id: roomId }
    });
  }

  static async joinRoom(
    roomIdOrCode: string,
    user: User,
    options?: { invitationToken?: string }
  ): Promise<RoomDetail> {
    const room = await prisma.room.findFirst({
      where: {
        OR: [{ id: roomIdOrCode }, { roomCode: roomIdOrCode }]
      },
      include: {
        members: { where: { status: "ACTIVE" } }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    if (room.status === "ARCHIVED") {
      throw new RoomError("ROOM_ARCHIVED", "This room has been archived.", 400);
    }

    if (room.expiresAt && room.expiresAt < new Date()) {
      throw new RoomError("ROOM_EXPIRED", "This room has expired.", 410);
    }

    // Check if already an active member
    const existingMembership = room.members.find((m) => m.userId === user.id);
    if (existingMembership) {
      return this.getRoom(room.id, user.id);
    }

    // Check participant limit
    if (room.members.length >= room.maxParticipants) {
      throw new RoomError(
        "ROOM_FULL",
        `This room has reached its maximum capacity of ${room.maxParticipants} participants.`,
        409
      );
    }

    let assignedRole: RoomRole = "EDITOR";

    // If private room, require valid invitation
    if (room.visibility === "PRIVATE") {
      if (!options?.invitationToken) {
        throw new RoomError(
          "INVITATION_REQUIRED",
          "This is a private room. A valid invitation link or token is required to join.",
          403
        );
      }

      const tokenHash = crypto.createHash("sha256").update(options.invitationToken).digest("hex");
      const invitation = await prisma.roomInvitation.findUnique({
        where: { tokenHash }
      });

      if (!invitation || invitation.roomId !== room.id) {
        throw new RoomError("INVALID_INVITATION", "Invalid invitation token.", 403);
      }

      if (invitation.revokedAt) {
        throw new RoomError("INVITATION_REVOKED", "This invitation has been revoked.", 403);
      }

      if (invitation.expiresAt < new Date()) {
        throw new RoomError("INVITATION_EXPIRED", "This invitation link has expired.", 403);
      }

      if (invitation.intendedEmail && user.email && invitation.intendedEmail !== user.email.toLowerCase()) {
        throw new RoomError(
          "INVITATION_EMAIL_MISMATCH",
          `This invitation was created specifically for ${invitation.intendedEmail}.`,
          403
        );
      }

      assignedRole = invitation.role;

      // Mark invitation accepted
      await prisma.roomInvitation.update({
        where: { id: invitation.id },
        data: { acceptedAt: new Date() }
      });
    }

    // Join room
    await prisma.roomMember.upsert({
      where: {
        roomId_userId: {
          roomId: room.id,
          userId: user.id
        }
      },
      update: {
        role: assignedRole,
        status: "ACTIVE",
        joinedAt: new Date()
      },
      create: {
        roomId: room.id,
        userId: user.id,
        role: assignedRole,
        status: "ACTIVE"
      }
    });

    return this.getRoom(room.id, user.id);
  }

  static async leaveRoom(roomId: string, user: User): Promise<void> {
    const room = await prisma.room.findUnique({
      where: { id: roomId }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    if (room.ownerId === user.id) {
      throw new RoomError(
        "OWNER_CANNOT_LEAVE",
        "As the OWNER, you cannot leave the room directly. Please transfer ownership or delete the room.",
        400
      );
    }

    const membership = await prisma.roomMember.findUnique({
      where: {
        roomId_userId: {
          roomId,
          userId: user.id
        }
      }
    });

    if (!membership || membership.status !== "ACTIVE") {
      throw new RoomError("NOT_A_MEMBER", "You are not an active member of this room.", 400);
    }

    await prisma.roomMember.delete({
      where: {
        roomId_userId: {
          roomId,
          userId: user.id
        }
      }
    });

    realtimeHub.onMemberRemoved(roomId, user.id, "Left room");
  }

  static async getRoomMembers(roomId: string, actorId: string): Promise<RoomMemberInfo[]> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        members: {
          where: { status: "ACTIVE" },
          include: { user: true },
          orderBy: { joinedAt: "asc" }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    const isMember = room.members.some((m) => m.userId === actorId);
    if (room.visibility === "PRIVATE" && !isMember) {
      throw new RoomError("FORBIDDEN", "Must be a room member to view participants.", 403);
    }

    return room.members.map((m) => ({
      id: m.id,
      roomId: m.roomId,
      userId: m.userId,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
      lastActiveAt: m.lastActiveAt ? m.lastActiveAt.toISOString() : null,
      status: m.status,
      user: toPublicUser(m.user)
    }));
  }

  static async updateMemberRole(
    roomId: string,
    actorId: string,
    targetMemberId: string,
    newRole: RoomRole
  ): Promise<RoomMemberInfo> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        members: {
          where: { status: "ACTIVE" },
          include: { user: true }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    const actorMembership = room.members.find((m) => m.userId === actorId);
    if (!actorMembership || !hasMinimumRole(actorMembership.role, "ADMIN")) {
      throw new RoomError("FORBIDDEN", "Only OWNER or ADMIN can modify member roles.", 403);
    }

    const target = room.members.find((m) => m.id === targetMemberId || m.userId === targetMemberId);
    if (!target) {
      throw new RoomError("MEMBER_NOT_FOUND", "Target member not found in this room.", 404);
    }

    // Role Escalation & Boundary checks:
    // 1. ADMIN cannot modify OWNER's role
    if (target.role === "OWNER") {
      throw new RoomError("FORBIDDEN", "The room OWNER cannot be demoted or modified.", 403);
    }

    // 2. ADMIN cannot promote anyone to OWNER
    if (newRole === "OWNER" && actorMembership.role !== "OWNER") {
      throw new RoomError("FORBIDDEN", "Only the current OWNER can transfer ownership.", 403);
    }

    // 3. ADMIN cannot modify another ADMIN
    if (actorMembership.role === "ADMIN" && target.role === "ADMIN") {
      throw new RoomError("FORBIDDEN", "ADMINs cannot alter other ADMIN members.", 403);
    }

    // 4. ADMIN cannot promote to ADMIN (only OWNER can appoint ADMINs)
    if (actorMembership.role === "ADMIN" && newRole === "ADMIN") {
      throw new RoomError("FORBIDDEN", "Only the room OWNER can appoint new ADMINs.", 403);
    }

    // If transferring ownership:
    if (newRole === "OWNER") {
      // Demote current owner to ADMIN and promote target to OWNER
      await prisma.$transaction([
        prisma.room.update({
          where: { id: roomId },
          data: { ownerId: target.userId }
        }),
        prisma.roomMember.update({
          where: { id: actorMembership.id },
          data: { role: "ADMIN" }
        }),
        prisma.roomMember.update({
          where: { id: target.id },
          data: { role: "OWNER" }
        })
      ]);
      realtimeHub.onMemberRoleChanged(roomId, actorMembership.userId, "ADMIN");
      realtimeHub.onMemberRoleChanged(roomId, target.userId, "OWNER");
    } else {
      await prisma.roomMember.update({
        where: { id: target.id },
        data: { role: newRole }
      });
      realtimeHub.onMemberRoleChanged(roomId, target.userId, newRole);
    }

    const updated = await prisma.roomMember.findUnique({
      where: { id: target.id },
      include: { user: true }
    });

    if (!updated) {
      throw new RoomError("NOT_FOUND", "Failed to retrieve updated member.", 500);
    }

    return {
      id: updated.id,
      roomId: updated.roomId,
      userId: updated.userId,
      role: updated.role,
      joinedAt: updated.joinedAt.toISOString(),
      lastActiveAt: updated.lastActiveAt ? updated.lastActiveAt.toISOString() : null,
      status: updated.status,
      user: toPublicUser(updated.user)
    };
  }

  static async removeMember(roomId: string, actorId: string, targetMemberId: string): Promise<void> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        members: {
          where: { status: "ACTIVE" }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    const actorMembership = room.members.find((m) => m.userId === actorId);
    if (!actorMembership) {
      throw new RoomError("FORBIDDEN", "You are not a member of this room.", 403);
    }

    const target = room.members.find((m) => m.id === targetMemberId || m.userId === targetMemberId);
    if (!target) {
      throw new RoomError("MEMBER_NOT_FOUND", "Target member not found in this room.", 404);
    }

    // Self-removal is leaving
    if (target.userId === actorId) {
      return this.leaveRoom(roomId, await prisma.user.findUniqueOrThrow({ where: { id: actorId } }));
    }

    // Role checks:
    if (!hasMinimumRole(actorMembership.role, "ADMIN")) {
      throw new RoomError("FORBIDDEN", "Insufficient permissions to remove members.", 403);
    }

    if (target.role === "OWNER") {
      throw new RoomError("FORBIDDEN", "The room OWNER cannot be removed from the room.", 403);
    }

    if (actorMembership.role === "ADMIN" && target.role === "ADMIN") {
      throw new RoomError("FORBIDDEN", "ADMINs cannot remove other ADMINs.", 403);
    }

    await prisma.roomMember.delete({
      where: { id: target.id }
    });

    realtimeHub.onMemberRemoved(roomId, target.userId, "Removed from room");
  }

  static async createInvitation(
    roomId: string,
    actorId: string,
    input: CreateInvitationInput
  ): Promise<RoomInvitationInfo> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        members: {
          where: { userId: actorId, status: "ACTIVE" }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    const actorMembership = room.members[0];
    if (!actorMembership || !hasMinimumRole(actorMembership.role, "ADMIN")) {
      throw new RoomError("FORBIDDEN", "Only OWNER or ADMIN can create room invitations.", 403);
    }

    const roleToAssign = input.role ?? "EDITOR";
    // Cannot invite as OWNER
    if ((roleToAssign as string) === "OWNER") {
      throw new RoomError("INVALID_ROLE", "Cannot create an invitation with the OWNER role.", 400);
    }
    // ADMIN can only invite EDITOR or VIEWER
    if (actorMembership.role === "ADMIN" && roleToAssign === "ADMIN") {
      throw new RoomError("FORBIDDEN", "ADMINs can only invite members as EDITOR or VIEWER.", 403);
    }

    const { rawToken, tokenHash } = generateInvitationToken();
    const expiresInHours = input.expiresInHours ?? 48;
    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + expiresInHours);

    const invitation = await prisma.roomInvitation.create({
      data: {
        roomId,
        tokenHash,
        invitedBy: actorId,
        role: roleToAssign,
        intendedEmail: input.intendedEmail?.trim() || null,
        expiresAt
      },
      include: {
        inviter: true
      }
    });

    return {
      id: invitation.id,
      roomId: invitation.roomId,
      token: rawToken, // Return raw token ONLY upon creation
      role: invitation.role,
      intendedEmail: invitation.intendedEmail,
      expiresAt: invitation.expiresAt.toISOString(),
      acceptedAt: invitation.acceptedAt ? invitation.acceptedAt.toISOString() : null,
      revokedAt: invitation.revokedAt ? invitation.revokedAt.toISOString() : null,
      createdAt: invitation.createdAt.toISOString(),
      inviter: toPublicUser(invitation.inviter)
    };
  }

  static async getRoomInvitations(roomId: string, actorId: string): Promise<RoomInvitationInfo[]> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        members: {
          where: { userId: actorId, status: "ACTIVE" }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    const actorMembership = room.members[0];
    if (!actorMembership || !hasMinimumRole(actorMembership.role, "ADMIN")) {
      throw new RoomError("FORBIDDEN", "Only room OWNER or ADMIN can view invitations.", 403);
    }

    const invitations = await prisma.roomInvitation.findMany({
      where: {
        roomId,
        revokedAt: null,
        expiresAt: { gt: new Date() }
      },
      include: { inviter: true },
      orderBy: { createdAt: "desc" }
    });

    return invitations.map((inv) => ({
      id: inv.id,
      roomId: inv.roomId,
      role: inv.role,
      intendedEmail: inv.intendedEmail,
      expiresAt: inv.expiresAt.toISOString(),
      acceptedAt: inv.acceptedAt ? inv.acceptedAt.toISOString() : null,
      revokedAt: inv.revokedAt ? inv.revokedAt.toISOString() : null,
      createdAt: inv.createdAt.toISOString(),
      inviter: toPublicUser(inv.inviter)
    }));
  }

  static async revokeInvitation(roomId: string, actorId: string, invitationId: string): Promise<void> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        members: {
          where: { userId: actorId, status: "ACTIVE" }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    const actorMembership = room.members[0];
    if (!actorMembership || !hasMinimumRole(actorMembership.role, "ADMIN")) {
      throw new RoomError("FORBIDDEN", "Only room OWNER or ADMIN can revoke invitations.", 403);
    }

    const invitation = await prisma.roomInvitation.findFirst({
      where: { id: invitationId, roomId }
    });

    if (!invitation) {
      throw new RoomError("NOT_FOUND", "Invitation not found.", 404);
    }

    await prisma.roomInvitation.update({
      where: { id: invitationId },
      data: { revokedAt: new Date() }
    });
  }

  static async acceptInvitation(token: string, user: User): Promise<RoomDetail> {
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const invitation = await prisma.roomInvitation.findUnique({
      where: { tokenHash },
      include: { room: true }
    });

    if (!invitation) {
      throw new RoomError("INVALID_INVITATION", "Invitation not found or invalid.", 404);
    }

    if (invitation.revokedAt) {
      throw new RoomError("INVITATION_REVOKED", "This invitation link has been revoked.", 403);
    }

    if (invitation.expiresAt < new Date()) {
      throw new RoomError("INVITATION_EXPIRED", "This invitation link has expired.", 403);
    }

    if (invitation.intendedEmail && user.email && invitation.intendedEmail !== user.email.toLowerCase()) {
      throw new RoomError(
        "INVITATION_EMAIL_MISMATCH",
        `This invitation was created for ${invitation.intendedEmail}.`,
        403
      );
    }

    return this.joinRoom(invitation.roomId, user, { invitationToken: token });
  }

  private static formatRoomDetail(room: any, currentUserId?: string): RoomDetail {
    const currentMember = room.members?.find((m: any) => m.userId === currentUserId && m.status === "ACTIVE");

    return {
      id: room.id,
      roomCode: room.roomCode,
      name: room.name,
      description: room.description,
      visibility: room.visibility,
      defaultLanguage: room.defaultLanguage,
      maxParticipants: room.maxParticipants,
      status: room.status,
      expiresAt: room.expiresAt ? room.expiresAt.toISOString() : null,
      ownerId: room.ownerId,
      owner: toPublicUser(room.owner),
      members: (room.members || []).map((m: any) => ({
        id: m.id,
        roomId: m.roomId,
        userId: m.userId,
        role: m.role,
        joinedAt: m.joinedAt.toISOString(),
        lastActiveAt: m.lastActiveAt ? m.lastActiveAt.toISOString() : null,
        status: m.status,
        user: toPublicUser(m.user)
      })),
      currentMemberRole: currentMember?.role ?? null,
      participantCount: (room.members || []).length,
      createdAt: room.createdAt.toISOString(),
      updatedAt: room.updatedAt.toISOString()
    };
  }
}
