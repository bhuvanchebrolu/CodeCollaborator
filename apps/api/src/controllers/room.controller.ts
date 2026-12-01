import type { Request, Response, NextFunction } from "express";
import { RoomService } from "../services/room.service.js";
import {
  createRoomSchema,
  updateRoomSchema,
  createInvitationSchema,
  updateMemberRoleSchema,
  joinRoomSchema
} from "../schemas/room.schemas.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";

function getParam(param: string | string[] | undefined): string {
  if (Array.isArray(param)) return param[0] ?? "";
  return param ?? "";
}

export class RoomController {
  static async createRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createRoomSchema.parse(req.body);
      const room = await RoomService.createRoom(authReq.user, input);
      res.status(201).json({ room });
    } catch (error) {
      next(error);
    }
  }

  static async getUserRooms(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const rooms = await RoomService.getUserRooms(authReq.user.id);
      res.status(200).json({ rooms });
    } catch (error) {
      next(error);
    }
  }

  static async getPublicRooms(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const search = typeof req.query.search === "string" ? req.query.search : undefined;
      const language = typeof req.query.language === "string" ? req.query.language : undefined;
      const page = req.query.page ? Number(req.query.page) : undefined;
      const limit = req.query.limit ? Number(req.query.limit) : undefined;

      const result = await RoomService.getPublicRooms({ search, language, page, limit });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  static async getRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const room = await RoomService.getRoom(roomId, authReq.user.id);
      res.status(200).json({ room });
    } catch (error) {
      next(error);
    }
  }

  static async updateRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const input = updateRoomSchema.parse(req.body);
      const room = await RoomService.updateRoom(roomId, authReq.user, input);
      res.status(200).json({ room });
    } catch (error) {
      next(error);
    }
  }

  static async deleteRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      await RoomService.deleteRoom(roomId, authReq.user.id);
      res.status(200).json({ ok: true, message: "Room successfully deleted." });
    } catch (error) {
      next(error);
    }
  }

  static async joinRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const input = joinRoomSchema.parse(req.body || {});
      const room = await RoomService.joinRoom(roomId, authReq.user, {
        invitationToken: input.invitationToken
      });
      res.status(200).json({ room });
    } catch (error) {
      next(error);
    }
  }

  static async leaveRoom(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      await RoomService.leaveRoom(roomId, authReq.user);
      res.status(200).json({ ok: true, message: "You have left the room." });
    } catch (error) {
      next(error);
    }
  }

  static async getMembers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const members = await RoomService.getRoomMembers(roomId, authReq.user.id);
      res.status(200).json({ members });
    } catch (error) {
      next(error);
    }
  }

  static async updateMemberRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const memberId = getParam(req.params.memberId);
      const input = updateMemberRoleSchema.parse(req.body);
      const member = await RoomService.updateMemberRole(roomId, authReq.user.id, memberId, input.role);
      res.status(200).json({ member });
    } catch (error) {
      next(error);
    }
  }

  static async removeMember(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const memberId = getParam(req.params.memberId);
      await RoomService.removeMember(roomId, authReq.user.id, memberId);
      res.status(200).json({ ok: true, message: "Member has been removed from the room." });
    } catch (error) {
      next(error);
    }
  }

  static async createInvitation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const input = createInvitationSchema.parse(req.body);
      const invitation = await RoomService.createInvitation(roomId, authReq.user.id, input);
      res.status(201).json({ invitation });
    } catch (error) {
      next(error);
    }
  }

  static async getInvitations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const invitations = await RoomService.getRoomInvitations(roomId, authReq.user.id);
      res.status(200).json({ invitations });
    } catch (error) {
      next(error);
    }
  }

  static async acceptInvitation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const token = getParam(req.params.token);
      const room = await RoomService.acceptInvitation(token, authReq.user);
      res.status(200).json({ room });
    } catch (error) {
      next(error);
    }
  }

  static async revokeInvitation(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req.params.roomId);
      const invitationId = getParam(req.params.invitationId);
      await RoomService.revokeInvitation(roomId, authReq.user.id, invitationId);
      res.status(200).json({ ok: true, message: "Invitation has been revoked." });
    } catch (error) {
      next(error);
    }
  }
}
