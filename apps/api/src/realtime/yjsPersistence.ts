import * as Y from "yjs";
import { prisma } from "../config/prisma.js";

export const YJS_TEXT_KEY = "codemirror";

export interface LoadedYjsDocument {
  doc: Y.Doc;
  projectId: string;
  version: number;
  uncompactedCount: number;
}

export class YjsPersistence {
  /**
   * Loads a file's persisted Yjs state + any uncompacted append-only DocumentUpdate rows
   * into a fresh Y.Doc. Falls back to ProjectFile.content for newly created starter files.
   */
  static async loadDocument(roomId: string, fileId: string): Promise<LoadedYjsDocument> {
    const file = await prisma.projectFile.findUnique({
      where: { id: fileId },
      include: {
        project: { select: { id: true, roomId: true } },
        documentUpdates: {
          orderBy: { createdAt: "asc" }
        }
      }
    });

    if (!file || file.project.roomId !== roomId) {
      throw new Error(`File ${fileId} not found in room ${roomId}`);
    }

    const doc = new Y.Doc();

    if (file.yjsState && file.yjsState.length > 0) {
      Y.applyUpdate(doc, new Uint8Array(file.yjsState), "persistence-load");
    }

    if (file.documentUpdates.length > 0) {
      for (const row of file.documentUpdates) {
        if (row.update && row.update.length > 0) {
          Y.applyUpdate(doc, new Uint8Array(row.update), "persistence-load");
        }
      }
    } else if (!file.yjsState && file.content) {
      // Seed initial Y.Text from starter content once and store initial yjsState
      doc.transact(() => {
        const yText = doc.getText(YJS_TEXT_KEY);
        if (yText.length === 0) {
          yText.insert(0, file.content);
        }
      }, "persistence-seed");

      const initialState = Buffer.from(Y.encodeStateAsUpdate(doc));
      await prisma.projectFile
        .update({
          where: { id: fileId },
          data: {
            yjsState: initialState,
            version: Math.max(file.version, 1)
          }
        })
        .catch(() => undefined);
    }

    return {
      doc,
      projectId: file.project.id,
      version: file.version,
      uncompactedCount: file.documentUpdates.length
    };
  }

  /**
   * Appends a merged binary Yjs update delta to PostgreSQL.
   */
  static async appendUpdate(
    roomId: string,
    fileId: string,
    mergedUpdate: Uint8Array,
    userId?: string | null
  ): Promise<void> {
    await prisma.documentUpdate.create({
      data: {
        roomId,
        fileId,
        userId: userId ?? null,
        update: Buffer.from(mergedUpdate)
      }
    });
  }

  /**
   * Compacts the current Y.Doc state into ProjectFile.yjsState + ProjectFile.content,
   * increments ProjectFile.version, and prunes already-compacted DocumentUpdate rows
   * created at or before the snapshot cutoff so concurrent writes are never lost.
   */
  static async compactDocument(
    roomId: string,
    fileId: string,
    projectId: string,
    doc: Y.Doc,
    actorId?: string | null,
    createSnapshot: boolean = false
  ): Promise<number | null> {
    const cutoff = new Date();
    const stateBuffer = Buffer.from(Y.encodeStateAsUpdate(doc));
    const plainText = doc.getText(YJS_TEXT_KEY).toString();

    const exists = await prisma.projectFile.findUnique({
      where: { id: fileId },
      select: { id: true, version: true }
    });
    if (!exists) return null;

    const nextVersion = exists.version + 1;

    await prisma.$transaction(async (tx) => {
      await tx.projectFile.update({
        where: { id: fileId },
        data: {
          yjsState: stateBuffer,
          content: plainText,
          version: nextVersion
        }
      });

      await tx.documentUpdate.deleteMany({
        where: {
          fileId,
          createdAt: { lte: cutoff }
        }
      });

      if (createSnapshot) {
        await tx.documentSnapshot.create({
          data: {
            roomId,
            projectId,
            fileId,
            userId: actorId ?? null,
            reason: "AUTOSAVE",
            version: nextVersion,
            content: { text: plainText, length: plainText.length },
            yjsState: stateBuffer
          }
        });
      }
    });

    return nextVersion;
  }
}
