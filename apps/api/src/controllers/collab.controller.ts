import type { Request, Response, NextFunction } from "express";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import {
  createCollabTicketSchema,
  createFileSchema,
  updateFileSchema
} from "../schemas/collab.schemas.js";
import { CollabTicketService } from "../services/collabTicket.service.js";
import { FileService } from "../services/file.service.js";

function getParam(req: Request, key: string): string {
  const value = req.params[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export class CollabController {
  static async createTicket(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req, "roomId");
      const parsed = createCollabTicketSchema.parse(req.body);

      const ticket = await CollabTicketService.issueTicket(
        authReq.user,
        roomId,
        parsed.purpose,
        parsed.fileId
      );

      res.status(201).json(ticket);
    } catch (err) {
      next(err);
    }
  }

  static async listFiles(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const roomId = getParam(req, "roomId");
      const files = await FileService.listFiles(roomId);
      res.status(200).json({ files });
    } catch (err) {
      next(err);
    }
  }

  static async createFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req, "roomId");
      const parsed = createFileSchema.parse(req.body);

      const file = await FileService.createFile(roomId, authReq.user.id, parsed);
      res.status(201).json({ file });
    } catch (err) {
      next(err);
    }
  }

  static async updateFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req, "roomId");
      const fileId = getParam(req, "fileId");
      const parsed = updateFileSchema.parse(req.body);

      const file = await FileService.updateFile(roomId, fileId, authReq.user.id, parsed);
      res.status(200).json({ file });
    } catch (err) {
      next(err);
    }
  }

  static async deleteFile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const roomId = getParam(req, "roomId");
      const fileId = getParam(req, "fileId");

      await FileService.deleteFile(roomId, fileId, authReq.user.id);
      res.status(200).json({ ok: true, message: "File deleted successfully." });
    } catch (err) {
      next(err);
    }
  }
}
