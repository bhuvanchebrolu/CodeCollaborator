export type UserKind = "registered" | "guest";
export type RoomVisibility = "PUBLIC" | "PRIVATE";
export type RoomRole = "OWNER" | "ADMIN" | "EDITOR" | "VIEWER";
export type RoomStatus = "ACTIVE" | "ARCHIVED";
export type MemberStatus = "ACTIVE" | "INACTIVE" | "REMOVED";

export interface PublicUser {
  id: string;
  displayName: string;
  avatarUrl?: string | null;
  kind: UserKind;
  username?: string | null;
}

export interface AuthUser {
  id: string;
  email: string | null;
  username: string | null;
  fullName: string | null;
  displayName: string;
  avatarUrl?: string | null;
  kind: UserKind;
  guestExpiresAt?: string | null;
  createdAt: string;
}

export interface SessionInfo {
  id: string;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface AuthResponse {
  user: AuthUser;
  accessToken: string;
}

export interface RoomMemberInfo {
  id: string;
  roomId: string;
  userId: string;
  role: RoomRole;
  joinedAt: string;
  lastActiveAt: string | null;
  status: MemberStatus;
  user: PublicUser;
}

export interface RoomListItem {
  id: string;
  roomCode: string;
  name: string;
  description: string | null;
  visibility: RoomVisibility;
  defaultLanguage: string;
  maxParticipants: number;
  status: RoomStatus;
  expiresAt: string | null;
  owner: PublicUser;
  participantCount: number;
  myRole: RoomRole | null;
  createdAt: string;
  updatedAt: string;
}

export interface RoomDetail {
  id: string;
  roomCode: string;
  name: string;
  description: string | null;
  visibility: RoomVisibility;
  defaultLanguage: string;
  maxParticipants: number;
  status: RoomStatus;
  expiresAt: string | null;
  ownerId: string;
  owner: PublicUser;
  members: RoomMemberInfo[];
  currentMemberRole: RoomRole | null;
  participantCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface RoomInvitationInfo {
  id: string;
  roomId: string;
  token?: string; // only returned when newly generated
  role: RoomRole;
  intendedEmail: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  inviter: PublicUser;
}

export interface CreateRoomInput {
  name: string;
  description?: string;
  visibility?: RoomVisibility;
  defaultLanguage?: string;
  maxParticipants?: number;
}

export interface UpdateRoomInput {
  name?: string;
  description?: string;
  visibility?: RoomVisibility;
  defaultLanguage?: string;
  maxParticipants?: number;
  status?: RoomStatus;
}

export interface CreateInvitationInput {
  role?: RoomRole;
  intendedEmail?: string;
  expiresInHours?: number;
}

export interface RoomSummary {
  id: string;
  name: string;
  slug: string;
  visibility: RoomVisibility;
  language: string;
  memberCount: number;
}

export type SupportedLanguage =
  | "javascript"
  | "typescript"
  | "python"
  | "html"
  | "css"
  | "json";

export type CollabConnectionState =
  | "connecting"
  | "connected"
  | "synchronizing"
  | "synced"
  | "disconnected"
  | "error";

export interface ProjectFileInfo {
  id: string;
  projectId: string;
  roomId: string;
  path: string;
  language: string;
  version: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateFileInput {
  path: string;
  language?: string;
  content?: string;
}

export interface UpdateFileInput {
  path?: string;
  language?: string;
}

export interface CollabTicketRequest {
  purpose: "yjs" | "socket";
  fileId?: string;
}

export interface CollabTicketResponse {
  ticket: string;
  expiresAt: string;
  roomId: string;
  fileId?: string;
  role: RoomRole;
  docName?: string;
  color: string;
}

export interface PresenceParticipant {
  userId: string;
  displayName: string;
  username?: string | null;
  avatarUrl?: string | null;
  kind: UserKind;
  role: RoomRole;
  color: string;
  online: boolean;
  connections: number;
  activeFileId: string | null;
  joinedAt: string;
}

export interface ServerToClientEvents {
  "system:ready": (payload: { socketId: string; serverTime: string }) => void;
  "presence:state": (payload: { roomId: string; participants: PresenceParticipant[] }) => void;
  "presence:joined": (payload: { roomId: string; participant: PresenceParticipant }) => void;
  "presence:left": (payload: { roomId: string; userId: string }) => void;
  "presence:updated": (payload: { roomId: string; participant: PresenceParticipant }) => void;
  "file:created": (payload: { roomId: string; file: ProjectFileInfo }) => void;
  "file:updated": (payload: { roomId: string; file: ProjectFileInfo }) => void;
  "file:deleted": (payload: { roomId: string; fileId: string }) => void;
  "chat:message": (payload: {
    id: string;
    roomId: string;
    user: PublicUser;
    message: string;
    createdAt: string;
  }) => void;
  "room:updated": (payload: { roomId: string }) => void;
  "room:closed": (payload: { roomId: string; reason: string }) => void;
  "member:roleChanged": (payload: { roomId: string; userId: string; role: RoomRole }) => void;
  "member:removed": (payload: { roomId: string; userId: string; reason?: string }) => void;
}

export interface ClientToServerEvents {
  "presence:setFile": (payload: { fileId: string | null }) => void;
  "chat:send": (
    payload: { roomId: string; message: string },
    ack: (result: { ok: boolean; error?: string }) => void
  ) => void;
}

export interface InterServerEvents {}

export interface SocketData {
  userId: string;
  roomId: string;
  role: RoomRole;
  color: string;
  user: PublicUser;
  activeFileId: string | null;
}
