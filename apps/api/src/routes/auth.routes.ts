import { Router } from "express";
import { AuthController } from "../controllers/auth.controller.js";
import { requireAuth } from "../middleware/auth.js";
import { authRateLimiter, registerRateLimiter } from "../middleware/rateLimiter.js";

export const authRouter = Router();

// Public routes
authRouter.post("/register", registerRateLimiter, AuthController.register);
authRouter.post("/login", authRateLimiter, AuthController.login);
authRouter.post("/guest", AuthController.guest);
authRouter.post("/refresh", AuthController.refresh);
authRouter.post("/logout", AuthController.logout);

// Protected routes (require valid access token)
authRouter.post("/logout-all", requireAuth, AuthController.logoutAll);
authRouter.get("/me", requireAuth, AuthController.me);
authRouter.get("/sessions", requireAuth, AuthController.listSessions);
authRouter.delete("/sessions/:sessionId", requireAuth, AuthController.revokeSession);
