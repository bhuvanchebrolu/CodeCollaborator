import type { Request, Response, NextFunction } from "express";
import { AuthService } from "../services/auth.service.js";
import { registerSchema, loginSchema, guestSchema } from "../schemas/auth.schemas.js";
import { REFRESH_TOKEN_TTL_DAYS } from "../utils/tokens.js";
import { env } from "../config/env.js";
import type { AuthenticatedRequest } from "../middleware/auth.js";
import type { CookieOptions } from "express";

export const REFRESH_COOKIE_NAME = "ccx_refresh_token";

function getCookieOptions(): CookieOptions {
  const isProd = env.NODE_ENV === "production";
  return {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "strict" : "lax",
    path: "/",
    maxAge: REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000
  };
}

function getClientMetadata(req: Request) {
  const userAgent = req.headers["user-agent"] || undefined;
  const ipAddress =
    (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() ||
    req.ip ||
    req.socket.remoteAddress ||
    undefined;
  return { userAgent, ipAddress };
}

export class AuthController {
  static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = registerSchema.parse(req.body);
      const metadata = getClientMetadata(req);
      const result = await AuthService.register(input, metadata);

      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getCookieOptions());
      res.status(201).json({
        user: result.user,
        accessToken: result.accessToken
      });
    } catch (error) {
      next(error);
    }
  }

  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = loginSchema.parse(req.body);
      const metadata = getClientMetadata(req);
      const result = await AuthService.login(input, metadata);

      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getCookieOptions());
      res.status(200).json({
        user: result.user,
        accessToken: result.accessToken
      });
    } catch (error) {
      next(error);
    }
  }

  static async guest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const input = guestSchema.parse(req.body);
      const metadata = getClientMetadata(req);
      const result = await AuthService.createGuest(input, metadata);

      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getCookieOptions());
      res.status(201).json({
        user: result.user,
        accessToken: result.accessToken
      });
    } catch (error) {
      next(error);
    }
  }

  static async refresh(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawToken =
        req.cookies?.[REFRESH_COOKIE_NAME] ||
        req.cookies?.["refreshToken"] ||
        req.body?.refreshToken;

      const metadata = getClientMetadata(req);
      const result = await AuthService.refresh(rawToken, metadata);

      res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getCookieOptions());
      res.status(200).json({
        user: result.user,
        accessToken: result.accessToken
      });
    } catch (error) {
      next(error);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawToken =
        req.cookies?.[REFRESH_COOKIE_NAME] ||
        req.cookies?.["refreshToken"] ||
        req.body?.refreshToken;

      if (rawToken) {
        await AuthService.logout(rawToken);
      }

      res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions());
      res.clearCookie("refreshToken", getCookieOptions());

      res.status(200).json({
        ok: true,
        message: "Logged out successfully."
      });
    } catch (error) {
      next(error);
    }
  }

  static async logoutAll(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      await AuthService.logoutAll(authReq.user.id);

      res.clearCookie(REFRESH_COOKIE_NAME, getCookieOptions());
      res.clearCookie("refreshToken", getCookieOptions());

      res.status(200).json({
        ok: true,
        message: "All active sessions have been revoked."
      });
    } catch (error) {
      next(error);
    }
  }

  static async me(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const user = await AuthService.getCurrentUser(authReq.user.id);
      res.status(200).json({ user });
    } catch (error) {
      next(error);
    }
  }

  static async listSessions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const currentToken = req.cookies?.[REFRESH_COOKIE_NAME];
      const sessions = await AuthService.listSessions(authReq.user.id, currentToken);
      res.status(200).json({ sessions });
    } catch (error) {
      next(error);
    }
  }

  static async revokeSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authReq = req as AuthenticatedRequest;
      const paramId = req.params.sessionId;
      const sessionId = Array.isArray(paramId) ? paramId[0] : paramId;
      if (!sessionId) {
        res.status(400).json({
          error: {
            code: "BAD_REQUEST",
            message: "Session ID is required."
          }
        });
        return;
      }

      await AuthService.revokeSession(authReq.user.id, sessionId);
      res.status(200).json({
        ok: true,
        message: "Session successfully revoked."
      });
    } catch (error) {
      next(error);
    }
  }
}
