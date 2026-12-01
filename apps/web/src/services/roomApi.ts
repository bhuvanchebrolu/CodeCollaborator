import { fetchWithAuth } from "./authApi";
import type {
  RoomDetail,
  RoomListItem,
  RoomMemberInfo,
  RoomInvitationInfo,
  CreateRoomInput,
  UpdateRoomInput,
  CreateInvitationInput,
  RoomRole
} from "@ccx/shared";

export const roomApi = {
  async createRoom(data: CreateRoomInput): Promise<{ room: RoomDetail }> {
    return fetchWithAuth<{ room: RoomDetail }>("/api/rooms", {
      method: "POST",
      body: JSON.stringify(data)
    });
  },

  async getUserRooms(): Promise<{ rooms: RoomListItem[] }> {
    return fetchWithAuth<{ rooms: RoomListItem[] }>("/api/rooms");
  },

  async getPublicRooms(params?: {
    search?: string;
    language?: string;
    page?: number;
    limit?: number;
  }): Promise<{ rooms: RoomListItem[]; total: number; page: number; totalPages: number }> {
    const query = new URLSearchParams();
    if (params?.search) query.set("search", params.search);
    if (params?.language) query.set("language", params.language);
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));

    const qs = query.toString();
    const endpoint = qs ? `/api/rooms/public?${qs}` : "/api/rooms/public";
    return fetchWithAuth<{ rooms: RoomListItem[]; total: number; page: number; totalPages: number }>(endpoint);
  },

  async getRoom(roomIdOrCode: string): Promise<{ room: RoomDetail }> {
    return fetchWithAuth<{ room: RoomDetail }>(`/api/rooms/${roomIdOrCode}`);
  },

  async updateRoom(roomId: string, data: UpdateRoomInput): Promise<{ room: RoomDetail }> {
    return fetchWithAuth<{ room: RoomDetail }>(`/api/rooms/${roomId}`, {
      method: "PATCH",
      body: JSON.stringify(data)
    });
  },

  async deleteRoom(roomId: string): Promise<{ ok: boolean; message: string }> {
    return fetchWithAuth<{ ok: boolean; message: string }>(`/api/rooms/${roomId}`, {
      method: "DELETE"
    });
  },

  async joinRoom(roomIdOrCode: string, invitationToken?: string): Promise<{ room: RoomDetail }> {
    return fetchWithAuth<{ room: RoomDetail }>(`/api/rooms/${roomIdOrCode}/join`, {
      method: "POST",
      body: JSON.stringify({ invitationToken })
    });
  },

  async leaveRoom(roomId: string): Promise<{ ok: boolean; message: string }> {
    return fetchWithAuth<{ ok: boolean; message: string }>(`/api/rooms/${roomId}/leave`, {
      method: "POST"
    });
  },

  async getMembers(roomId: string): Promise<{ members: RoomMemberInfo[] }> {
    return fetchWithAuth<{ members: RoomMemberInfo[] }>(`/api/rooms/${roomId}/members`);
  },

  async updateMemberRole(
    roomId: string,
    memberId: string,
    role: RoomRole
  ): Promise<{ member: RoomMemberInfo }> {
    return fetchWithAuth<{ member: RoomMemberInfo }>(`/api/rooms/${roomId}/members/${memberId}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role })
    });
  },

  async removeMember(roomId: string, memberId: string): Promise<{ ok: boolean; message: string }> {
    return fetchWithAuth<{ ok: boolean; message: string }>(`/api/rooms/${roomId}/members/${memberId}`, {
      method: "DELETE"
    });
  },

  async createInvitation(
    roomId: string,
    data: CreateInvitationInput
  ): Promise<{ invitation: RoomInvitationInfo }> {
    return fetchWithAuth<{ invitation: RoomInvitationInfo }>(`/api/rooms/${roomId}/invitations`, {
      method: "POST",
      body: JSON.stringify(data)
    });
  },

  async getInvitations(roomId: string): Promise<{ invitations: RoomInvitationInfo[] }> {
    return fetchWithAuth<{ invitations: RoomInvitationInfo[] }>(`/api/rooms/${roomId}/invitations`);
  },

  async revokeInvitation(roomId: string, invitationId: string): Promise<{ ok: boolean; message: string }> {
    return fetchWithAuth<{ ok: boolean; message: string }>(`/api/rooms/${roomId}/invitations/${invitationId}`, {
      method: "DELETE"
    });
  },

  async acceptInvitation(token: string): Promise<{ room: RoomDetail }> {
    return fetchWithAuth<{ room: RoomDetail }>(`/api/invitations/${token}/accept`, {
      method: "POST"
    });
  }
};
