import type { Response, NextFunction } from "express";
import { prisma } from "../config/prisma.js";
import { hasMinimumRole } from "../services/room.service.js";
import type { AuthenticatedRequest } from "./auth.js";
import type { RoomRole } from "@ccx/shared";
import type { RoomMember } from "@prisma/client";

export interface RoomAuthenticatedRequest extends AuthenticatedRequest {
  roomMember?: RoomMember;
}

export function requireRoomRole(minimumRole: RoomRole) {
  return async (req: any, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as RoomAuthenticatedRequest;
    if (!authReq.user) {
      res.status(401).json({
        error: { code: "UNAUTHORIZED", message: "Authentication required." }
      });
      return;
    }

    const paramId = req.params.roomId;
    const roomId = Array.isArray(paramId) ? paramId[0] : paramId;
    if (!roomId) {
      res.status(400).json({
        error: { code: "BAD_REQUEST", message: "Room ID is required." }
      });
      return;
    }

    const member = await prisma.roomMember.findUnique({
      where: {
        roomId_userId: {
          roomId,
          userId: authReq.user.id
        }
      }
    });

    if (!member || member.status !== "ACTIVE") {
      res.status(403).json({
        error: {
          code: "FORBIDDEN",
          message: "You are not an active member of this room."
        }
      });
      return;
    }

    if (!hasMinimumRole(member.role as RoomRole, minimumRole)) {
      res.status(403).json({
        error: {
          code: "INSUFFICIENT_PERMISSIONS",
          message: `Requires ${minimumRole} role or higher to perform this action.`
        }
      });
      return;
    }

    authReq.roomMember = member;
    next();
  };
}
