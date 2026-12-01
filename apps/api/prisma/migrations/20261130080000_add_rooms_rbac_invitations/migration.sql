-- CreateEnum
CREATE TYPE "RoomStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MemberStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'REMOVED');

-- DropIndex
DROP INDEX IF EXISTS "Room_visibility_createdAt_idx";

-- AlterTable
ALTER TABLE "Room" ADD COLUMN IF NOT EXISTS "defaultLanguage" TEXT NOT NULL DEFAULT 'typescript',
ADD COLUMN IF NOT EXISTS "description" TEXT,
ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "maxParticipants" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN IF NOT EXISTS "roomCode" TEXT NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS "status" "RoomStatus" NOT NULL DEFAULT 'ACTIVE';

ALTER TABLE "Room" ALTER COLUMN "language" SET DEFAULT 'typescript';

-- AlterTable
ALTER TABLE "RoomMember" ADD COLUMN IF NOT EXISTS "lastActiveAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "status" "MemberStatus" NOT NULL DEFAULT 'ACTIVE';

-- CreateTable
CREATE TABLE IF NOT EXISTS "RoomInvitation" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "invitedBy" TEXT NOT NULL,
    "intendedEmail" TEXT,
    "role" "RoomRole" NOT NULL DEFAULT 'EDITOR',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoomInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "RoomInvitation_tokenHash_key" ON "RoomInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoomInvitation_roomId_expiresAt_revokedAt_idx" ON "RoomInvitation"("roomId", "expiresAt", "revokedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoomInvitation_tokenHash_idx" ON "RoomInvitation"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Room_roomCode_key" ON "Room"("roomCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Room_visibility_status_createdAt_idx" ON "Room"("visibility", "status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Room_roomCode_idx" ON "Room"("roomCode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "RoomMember_roomId_role_idx" ON "RoomMember"("roomId", "role");

-- AddForeignKey
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RoomInvitation_roomId_fkey') THEN
    ALTER TABLE "RoomInvitation" ADD CONSTRAINT "RoomInvitation_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RoomInvitation_invitedBy_fkey') THEN
    ALTER TABLE "RoomInvitation" ADD CONSTRAINT "RoomInvitation_invitedBy_fkey" FOREIGN KEY ("invitedBy") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
