import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { env } from "./config/env.js";
import { healthRouter } from "./routes/health.routes.js";
import { authRouter } from "./routes/auth.routes.js";
import { roomRouter, invitationRouter } from "./routes/room.routes.js";
import { notFound } from "./middleware/notFound.js";
import { errorHandler } from "./middleware/errorHandler.js";

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: env.WEB_ORIGIN,
      credentials: true
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));

  app.get("/", (_req, res) => {
    res.json({ name: "Code Collaborator X API", version: "1.0.0" });
  });

  app.use("/health", healthRouter);
  app.use("/api/auth", authRouter);
  app.use("/auth", authRouter);
  app.use("/api/rooms", roomRouter);
  app.use("/rooms", roomRouter);
  app.use("/api/invitations", invitationRouter);
  app.use("/invitations", invitationRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
