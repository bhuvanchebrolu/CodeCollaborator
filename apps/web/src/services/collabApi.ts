import { fetchWithAuth } from "./authApi";
import type {
  CollabTicketRequest,
  CollabTicketResponse,
  CreateFileInput,
  ProjectFileInfo,
  UpdateFileInput
} from "@ccx/shared";

const API_BASE = import.meta.env.VITE_API_URL ?? "http://localhost:4000";
const SOCKET_BASE = import.meta.env.VITE_SOCKET_URL ?? API_BASE;

export function getSocketBaseUrl(): string {
  return SOCKET_BASE;
}

export function getYjsWsBaseUrl(): string {
  const normalized = SOCKET_BASE.replace(/\/+$/, "");
  if (normalized.startsWith("https://")) {
    return `${normalized.replace("https://", "wss://")}/ws/yjs`;
  }
  if (normalized.startsWith("http://")) {
    return `${normalized.replace("http://", "ws://")}/ws/yjs`;
  }
  return `${normalized}/ws/yjs`;
}

export const collabApi = {
  async requestTicket(roomId: string, data: CollabTicketRequest): Promise<CollabTicketResponse> {
    return fetchWithAuth<CollabTicketResponse>(`/api/rooms/${roomId}/collab/ticket`, {
      method: "POST",
      body: JSON.stringify(data)
    });
  },

  async listFiles(roomId: string): Promise<{ files: ProjectFileInfo[] }> {
    return fetchWithAuth<{ files: ProjectFileInfo[] }>(`/api/rooms/${roomId}/files`);
  },

  async createFile(roomId: string, data: CreateFileInput): Promise<{ file: ProjectFileInfo }> {
    return fetchWithAuth<{ file: ProjectFileInfo }>(`/api/rooms/${roomId}/files`, {
      method: "POST",
      body: JSON.stringify(data)
    });
  },

  async updateFile(
    roomId: string,
    fileId: string,
    data: UpdateFileInput
  ): Promise<{ file: ProjectFileInfo }> {
    return fetchWithAuth<{ file: ProjectFileInfo }>(`/api/rooms/${roomId}/files/${fileId}`, {
      method: "PATCH",
      body: JSON.stringify(data)
    });
  },

  async deleteFile(roomId: string, fileId: string): Promise<{ ok: boolean; message: string }> {
    return fetchWithAuth<{ ok: boolean; message: string }>(`/api/rooms/${roomId}/files/${fileId}`, {
      method: "DELETE"
    });
  }
};
