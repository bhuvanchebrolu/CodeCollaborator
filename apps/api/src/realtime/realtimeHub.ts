import type { ProjectFileInfo, RoomRole } from "@ccx/shared";

export interface YjsHubAdapter {
  updateUserRole(roomId: string, userId: string, newRole: RoomRole): void;
  disconnectUserFromRoom(roomId: string, userId: string, reason: string): void;
  closeRoomDocuments(roomId: string, reason: string): Promise<void>;
  closeFileDocument(roomId: string, fileId: string, reason: string): Promise<void>;
}

export interface SocketHubAdapter {
  emitMemberRoleChanged(roomId: string, userId: string, newRole: RoomRole): void;
  disconnectUserFromRoom(roomId: string, userId: string, reason: string): void;
  emitRoomClosed(roomId: string, reason: string): void;
  emitRoomUpdated(roomId: string): void;
  emitFileCreated(roomId: string, file: ProjectFileInfo): void;
  emitFileUpdated(roomId: string, file: ProjectFileInfo): void;
  emitFileDeleted(roomId: string, fileId: string): void;
}

class RealtimeHub {
  private yjsAdapter: YjsHubAdapter | null = null;
  private socketAdapter: SocketHubAdapter | null = null;

  registerYjs(adapter: YjsHubAdapter | null): void {
    this.yjsAdapter = adapter;
  }

  registerSocket(adapter: SocketHubAdapter | null): void {
    this.socketAdapter = adapter;
  }

  onMemberRoleChanged(roomId: string, userId: string, newRole: RoomRole): void {
    this.yjsAdapter?.updateUserRole(roomId, userId, newRole);
    this.socketAdapter?.emitMemberRoleChanged(roomId, userId, newRole);
  }

  onMemberRemoved(roomId: string, userId: string, reason: string = "Membership revoked"): void {
    this.yjsAdapter?.disconnectUserFromRoom(roomId, userId, reason);
    this.socketAdapter?.disconnectUserFromRoom(roomId, userId, reason);
  }

  async onRoomClosed(roomId: string, reason: string = "Room closed"): Promise<void> {
    this.socketAdapter?.emitRoomClosed(roomId, reason);
    if (this.yjsAdapter) {
      await this.yjsAdapter.closeRoomDocuments(roomId, reason);
    }
  }

  onRoomUpdated(roomId: string): void {
    this.socketAdapter?.emitRoomUpdated(roomId);
  }

  onFileCreated(roomId: string, file: ProjectFileInfo): void {
    this.socketAdapter?.emitFileCreated(roomId, file);
  }

  onFileUpdated(roomId: string, file: ProjectFileInfo): void {
    this.socketAdapter?.emitFileUpdated(roomId, file);
  }

  async onFileDeleted(roomId: string, fileId: string): Promise<void> {
    this.socketAdapter?.emitFileDeleted(roomId, fileId);
    if (this.yjsAdapter) {
      await this.yjsAdapter.closeFileDocument(roomId, fileId, "File deleted");
    }
  }
}

export const realtimeHub = new RealtimeHub();
