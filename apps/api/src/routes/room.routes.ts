import { Router } from "express";
import { RoomController } from "../controllers/room.controller.js";
import { CollabController } from "../controllers/collab.controller.js";
import { requireAuth } from "../middleware/auth.js";
import { requireRoomRole } from "../middleware/rbac.js";

export const roomRouter = Router();

// Room discovery & creation
roomRouter.get("/public", RoomController.getPublicRooms);
roomRouter.get("/", requireAuth, RoomController.getUserRooms);
roomRouter.post("/", requireAuth, RoomController.createRoom);

// Single room operations
roomRouter.get("/:roomId", requireAuth, RoomController.getRoom);
roomRouter.patch("/:roomId", requireAuth, requireRoomRole("ADMIN"), RoomController.updateRoom);
roomRouter.delete("/:roomId", requireAuth, requireRoomRole("OWNER"), RoomController.deleteRoom);

// Membership actions
roomRouter.post("/:roomId/join", requireAuth, RoomController.joinRoom);
roomRouter.post("/:roomId/leave", requireAuth, RoomController.leaveRoom);

// Member management
roomRouter.get("/:roomId/members", requireAuth, RoomController.getMembers);
roomRouter.patch("/:roomId/members/:memberId/role", requireAuth, requireRoomRole("ADMIN"), RoomController.updateMemberRole);
roomRouter.delete("/:roomId/members/:memberId", requireAuth, RoomController.removeMember);

// Invitations management
roomRouter.post("/:roomId/invitations", requireAuth, requireRoomRole("ADMIN"), RoomController.createInvitation);
roomRouter.get("/:roomId/invitations", requireAuth, requireRoomRole("ADMIN"), RoomController.getInvitations);
roomRouter.delete("/:roomId/invitations/:invitationId", requireAuth, requireRoomRole("ADMIN"), RoomController.revokeInvitation);

// Real-time collaboration tickets & file management (Milestone 4)
roomRouter.post("/:roomId/collab/ticket", requireAuth, CollabController.createTicket);
roomRouter.get("/:roomId/files", requireAuth, requireRoomRole("VIEWER"), CollabController.listFiles);
roomRouter.post("/:roomId/files", requireAuth, requireRoomRole("EDITOR"), CollabController.createFile);
roomRouter.patch("/:roomId/files/:fileId", requireAuth, requireRoomRole("EDITOR"), CollabController.updateFile);
roomRouter.delete("/:roomId/files/:fileId", requireAuth, requireRoomRole("EDITOR"), CollabController.deleteFile);

// Global invitation acceptance router
export const invitationRouter = Router();
invitationRouter.post("/:token/accept", requireAuth, RoomController.acceptInvitation);
