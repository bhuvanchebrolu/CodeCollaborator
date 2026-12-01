import { useEffect, useState, useCallback, useRef } from "react";
import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import { Awareness } from "y-protocols/awareness";
import type { CollabConnectionState, RoomRole } from "@ccx/shared";
import { collabApi, getYjsWsBaseUrl } from "../services/collabApi";

export interface YjsDocumentHandle {
  doc: Y.Doc;
  yText: Y.Text;
  awareness: Awareness;
  undoManager: Y.UndoManager;
}

export interface UseYjsFileOptions {
  roomId: string | undefined;
  fileId: string | null;
  user: {
    id: string;
    displayName: string;
  } | null;
  role: RoomRole | null;
}

const FATAL_WS_CODES = new Set([4401, 4403, 4404, 4410]);

export function useYjsFile({ roomId, fileId, user, role }: UseYjsFileOptions) {
  const [handle, setHandle] = useState<YjsDocumentHandle | null>(null);
  const [connectionState, setConnectionState] = useState<CollabConnectionState>("disconnected");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const awarenessRef = useRef<Awareness | null>(null);
  const userColorRef = useRef<string>("#60a5fa");

  // Keep local awareness metadata updated when role or display name changes without recreating Y.Doc
  useEffect(() => {
    if (!awarenessRef.current || !user) return;
    awarenessRef.current.setLocalStateField("user", {
      id: user.id,
      name: user.displayName,
      role: role ?? "VIEWER",
      color: userColorRef.current,
      colorLight: `${userColorRef.current}38`
    });
  }, [user?.id, user?.displayName, role]);

  const retryConnection = useCallback(() => {
    setRetryToken((prev) => prev + 1);
  }, []);

  useEffect(() => {
    if (!roomId || !fileId || !user) {
      setHandle(null);
      setConnectionState("disconnected");
      setErrorMessage(null);
      return;
    }

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const doc = new Y.Doc();
    const yText = doc.getText("codemirror");
    const awareness = new Awareness(doc);
    const undoManager = new Y.UndoManager(yText);
    awarenessRef.current = awareness;

    const docName = `room:${roomId}:file:${fileId}`;
    const provider = new WebsocketProvider(getYjsWsBaseUrl(), docName, doc, {
      connect: false,
      disableBc: true, // Enforce server-side auth & RBAC; never bypass via local BroadcastChannel
      awareness
    });

    setHandle({ doc, yText, awareness, undoManager });
    setConnectionState("connecting");
    setErrorMessage(null);

    const scheduleReconnect = () => {
      if (cancelled || reconnectTimer !== null) return;
      attempt += 1;
      const delay = Math.min(5000, 400 * Math.pow(2, Math.min(attempt - 1, 4)));
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        void connectWithFreshTicket();
      }, delay);
    };

    const connectWithFreshTicket = async () => {
      if (cancelled) return;
      setConnectionState("connecting");
      setErrorMessage(null);

      try {
        const ticketRes = await collabApi.requestTicket(roomId, {
          purpose: "yjs",
          fileId
        });
        if (cancelled) return;

        userColorRef.current = ticketRes.color;
        awareness.setLocalStateField("user", {
          id: user.id,
          name: user.displayName,
          role: ticketRes.role,
          color: ticketRes.color,
          colorLight: `${ticketRes.color}38`
        });

        provider.params = { ticket: ticketRes.ticket };
        provider.connect();
      } catch (err: any) {
        if (cancelled) return;
        const status = err?.statusCode;
        if (status === 401 || status === 403 || status === 404 || status === 410) {
          setConnectionState("error");
          setErrorMessage(err?.message || "Access denied to collaborative document.");
          return;
        }
        setConnectionState("disconnected");
        scheduleReconnect();
      }
    };

    provider.on("status", ({ status }: { status: "connecting" | "connected" | "disconnected" }) => {
      if (cancelled) return;
      if (status === "connecting") {
        setConnectionState("connecting");
      } else if (status === "connected") {
        attempt = 0;
        // Distinguish connected vs synced: do not claim "synced" until SyncStep2 completes!
        setConnectionState(provider.synced ? "synced" : "synchronizing");
      } else if (status === "disconnected") {
        setConnectionState((prev) => (prev === "error" ? "error" : "disconnected"));
      }
    });

    provider.on("sync", (isSynced: boolean) => {
      if (cancelled) return;
      if (isSynced) {
        setConnectionState("synced");
        setErrorMessage(null);
      } else if (provider.wsconnected) {
        setConnectionState("synchronizing");
      }
    });

    provider.on("connection-close", (event: CloseEvent | null) => {
      if (cancelled) return;
      // Stop y-websocket's internal auto-reconnect so it never replays a single-use ticket
      provider.disconnect();

      if (event && FATAL_WS_CODES.has(event.code)) {
        setConnectionState("error");
        setErrorMessage(event.reason || "Connection rejected by server.");
        return;
      }

      setConnectionState("disconnected");
      scheduleReconnect();
    });

    provider.on("connection-error", () => {
      if (cancelled) return;
      provider.disconnect();
      setConnectionState("disconnected");
      scheduleReconnect();
    });

    void connectWithFreshTicket();

    return () => {
      cancelled = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      awarenessRef.current = null;
      try {
        awareness.setLocalState(null);
      } catch {
        // ignore
      }
      provider.destroy();
      undoManager.destroy();
      doc.destroy();
    };
  }, [roomId, fileId, user?.id, retryToken]);

  return {
    handle,
    connectionState,
    errorMessage,
    retryConnection
  };
}
