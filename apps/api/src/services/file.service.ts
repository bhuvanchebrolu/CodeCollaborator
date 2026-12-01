import { prisma } from "../config/prisma.js";
import type { CreateFileInput, ProjectFileInfo, UpdateFileInput } from "@ccx/shared";
import { RoomError } from "./room.service.js";
import {
  getDefaultFileForLanguage,
  inferLanguageFromFilename
} from "../schemas/collab.schemas.js";
import { realtimeHub } from "../realtime/realtimeHub.js";

function toFileInfo(
  file: {
    id: string;
    projectId: string;
    path: string;
    language: string;
    version: number;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
  },
  roomId: string
): ProjectFileInfo {
  return {
    id: file.id,
    projectId: file.projectId,
    roomId,
    path: file.path,
    language: file.language,
    version: file.version,
    isActive: file.isActive,
    createdAt: file.createdAt.toISOString(),
    updatedAt: file.updatedAt.toISOString()
  };
}

export class FileService {
  static async ensureRoomProject(roomId: string): Promise<{
    projectId: string;
    files: ProjectFileInfo[];
  }> {
    const room = await prisma.room.findUnique({
      where: { id: roomId },
      include: {
        projects: {
          orderBy: { createdAt: "asc" },
          include: {
            files: {
              orderBy: { createdAt: "asc" }
            }
          }
        }
      }
    });

    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }

    let project = room.projects[0];
    if (!project) {
      const starter = getDefaultFileForLanguage(room.defaultLanguage, room.name);
      project = await prisma.project.create({
        data: {
          roomId: room.id,
          name: "Workspace",
          visibility: "ROOM",
          files: {
            create: {
              path: starter.path,
              language: starter.language,
              content: starter.content,
              isActive: true
            }
          }
        },
        include: {
          files: {
            orderBy: { createdAt: "asc" }
          }
        }
      });
    } else if (project.files.length === 0) {
      const starter = getDefaultFileForLanguage(room.defaultLanguage, room.name);
      const created = await prisma.projectFile.create({
        data: {
          projectId: project.id,
          path: starter.path,
          language: starter.language,
          content: starter.content,
          isActive: true
        }
      });
      project.files = [created];
    }

    return {
      projectId: project.id,
      files: project.files.map((f) => toFileInfo(f, room.id))
    };
  }

  static async listFiles(roomId: string): Promise<ProjectFileInfo[]> {
    const { files } = await this.ensureRoomProject(roomId);
    return files;
  }

  static async createFile(
    roomId: string,
    actorId: string,
    input: CreateFileInput
  ): Promise<ProjectFileInfo> {
    const room = await prisma.room.findUnique({ where: { id: roomId } });
    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", "Room not found.", 404);
    }
    if (room.status !== "ACTIVE") {
      throw new RoomError("ROOM_ARCHIVED", "Cannot create files in an archived room.", 403);
    }

    const { projectId } = await this.ensureRoomProject(roomId);
    const normalizedPath = input.path.trim();

    const duplicate = await prisma.projectFile.findUnique({
      where: {
        projectId_path: {
          projectId,
          path: normalizedPath
        }
      }
    });

    if (duplicate) {
      throw new RoomError("FILE_EXISTS", `A file named "${normalizedPath}" already exists in this room.`, 409);
    }

    const language = input.language ?? inferLanguageFromFilename(normalizedPath, room.defaultLanguage);
    const content = input.content ?? "";

    const created = await prisma.projectFile.create({
      data: {
        projectId,
        path: normalizedPath,
        language,
        content,
        isActive: false
      }
    });

    await prisma.activityEvent
      .create({
        data: {
          roomId,
          userId: actorId,
          eventType: "FILE_CREATED",
          metadata: { fileId: created.id, path: created.path, language: created.language }
        }
      })
      .catch(() => undefined);

    const fileInfo = toFileInfo(created, roomId);
    realtimeHub.onFileCreated(roomId, fileInfo);
    return fileInfo;
  }

  static async updateFile(
    roomId: string,
    fileId: string,
    actorId: string,
    input: UpdateFileInput
  ): Promise<ProjectFileInfo> {
    const existing = await prisma.projectFile.findUnique({
      where: { id: fileId },
      include: { project: { select: { id: true, roomId: true } } }
    });

    if (!existing || existing.project.roomId !== roomId) {
      throw new RoomError("FILE_NOT_FOUND", "File not found in this room.", 404);
    }

    const nextPath = input.path ? input.path.trim() : existing.path;
    if (nextPath !== existing.path) {
      const collision = await prisma.projectFile.findUnique({
        where: {
          projectId_path: {
            projectId: existing.project.id,
            path: nextPath
          }
        }
      });
      if (collision) {
        throw new RoomError("FILE_EXISTS", `A file named "${nextPath}" already exists in this room.`, 409);
      }
    }

    const nextLanguage =
      input.language ??
      (input.path ? inferLanguageFromFilename(nextPath, existing.language) : existing.language);

    const updated = await prisma.projectFile.update({
      where: { id: fileId },
      data: {
        path: nextPath,
        language: nextLanguage
      }
    });

    await prisma.activityEvent
      .create({
        data: {
          roomId,
          userId: actorId,
          eventType: "FILE_UPDATED",
          metadata: {
            fileId: updated.id,
            previousPath: existing.path,
            path: updated.path,
            language: updated.language
          }
        }
      })
      .catch(() => undefined);

    const fileInfo = toFileInfo(updated, roomId);
    realtimeHub.onFileUpdated(roomId, fileInfo);
    return fileInfo;
  }

  static async deleteFile(roomId: string, fileId: string, actorId: string): Promise<void> {
    const existing = await prisma.projectFile.findUnique({
      where: { id: fileId },
      include: {
        project: {
          select: {
            id: true,
            roomId: true,
            _count: { select: { files: true } }
          }
        }
      }
    });

    if (!existing || existing.project.roomId !== roomId) {
      throw new RoomError("FILE_NOT_FOUND", "File not found in this room.", 404);
    }

    if (existing.project._count.files <= 1) {
      throw new RoomError(
        "LAST_FILE_CANNOT_DELETE",
        "Cannot delete the last remaining file in a room.",
        400
      );
    }

    await realtimeHub.onFileDeleted(roomId, fileId);

    await prisma.projectFile.delete({
      where: { id: fileId }
    });

    await prisma.activityEvent
      .create({
        data: {
          roomId,
          userId: actorId,
          eventType: "FILE_DELETED",
          metadata: { fileId, path: existing.path }
        }
      })
      .catch(() => undefined);
  }
}
