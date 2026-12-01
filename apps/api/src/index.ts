import { createServer } from "node:http";
import { createApp } from "./app.js";
import { createSocketServer } from "./sockets/index.js";
import { YjsCollabServer } from "./realtime/yjsServer.js";
import { env } from "./config/env.js";
import { prisma } from "./config/prisma.js";

const app = createApp();
const httpServer = createServer(app);
const io = createSocketServer(httpServer);
const yjsServer = new YjsCollabServer(httpServer);

httpServer.listen(env.PORT, () => {
  console.log(`🚀 Code Collaborator X API listening on http://localhost:${env.PORT}`);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received. Flushing documents and shutting down gracefully...`);
  try {
    await yjsServer.shutdown();
    io.close();
  } catch (err) {
    console.error("Error during realtime shutdown:", err);
  }
  httpServer.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
