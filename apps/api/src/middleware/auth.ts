import type { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../utils/tokens.js";
import { prisma } from "../config/prisma.js";
import type { User, UserKind } from "@prisma/client";

export interface AuthenticatedRequest extends Request {
  user: User;
  tokenPayload: {
    userId: string;
    kind: UserKind;
    email?: string | null;
    username?: string | null;
  };
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      error: {
        code: "UNAUTHORIZED",
        message: "Missing or invalid authorization header. Bearer token required."
      }
    });
    return;
  }

  const token = authHeader.substring(7).trim();
  try {
    const payload = verifyAccessToken(token);

    const user = await prisma.user.findUnique({
      where: { id: payload.userId }
    });

    if (!user) {
      res.status(401).json({
        error: {
          code: "USER_NOT_FOUND",
          message: "The authenticated user account no longer exists."
        }
      });
      return;
    }

    if (user.kind === "GUEST" && user.guestExpiresAt && user.guestExpiresAt < new Date()) {
      res.status(401).json({
        error: {
          code: "GUEST_EXPIRED",
          message: "Guest session has expired. Please create a new guest session or register."
        }
      });
      return;
    }

    (req as AuthenticatedRequest).user = user;
    (req as AuthenticatedRequest).tokenPayload = payload;
    next();
  } catch (err: any) {
    if (err.name === "TokenExpiredError") {
      res.status(401).json({
        error: {
          code: "TOKEN_EXPIRED",
          message: "Access token has expired."
        }
      });
      return;
    }

    res.status(401).json({
      error: {
        code: "INVALID_TOKEN",
        message: "Invalid access token."
      }
    });
  }
}

export function requireRegisteredUser(req: Request, res: Response, next: NextFunction): void {
  const authReq = req as AuthenticatedRequest;
  if (!authReq.user || authReq.user.kind !== "REGISTERED") {
    res.status(403).json({
      error: {
        code: "FORBIDDEN",
        message: "This action requires a registered account. Guests have read and collaboration-only access."
      }
    });
    return;
  }
  next();
}
