-- AlterTable
ALTER TABLE "ProjectFile"
ADD COLUMN IF NOT EXISTS "yjsState" BYTEA,
ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "DocumentSnapshot"
ADD COLUMN IF NOT EXISTS "fileId" TEXT,
ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN IF NOT EXISTS "yjsState" BYTEA;

-- CreateTable
CREATE TABLE IF NOT EXISTS "DocumentUpdate" (
    "id" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT,
    "update" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DocumentUpdate_fileId_createdAt_idx" ON "DocumentUpdate"("fileId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DocumentUpdate_roomId_createdAt_idx" ON "DocumentUpdate"("roomId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "DocumentSnapshot_fileId_createdAt_idx" ON "DocumentSnapshot"("fileId", "createdAt");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DocumentUpdate_fileId_fkey') THEN
    ALTER TABLE "DocumentUpdate" ADD CONSTRAINT "DocumentUpdate_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "ProjectFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DocumentUpdate_roomId_fkey') THEN
    ALTER TABLE "DocumentUpdate" ADD CONSTRAINT "DocumentUpdate_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DocumentSnapshot_fileId_fkey') THEN
    ALTER TABLE "DocumentSnapshot" ADD CONSTRAINT "DocumentSnapshot_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "ProjectFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
