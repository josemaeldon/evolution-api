import { io, Socket } from "socket.io-client";
import { getToken, TOKEN_ID } from "@/lib/queries/token";

type SocketEntry = {
  socket: Socket;
  users: number;
  pending?: Promise<void>;
  timer?: ReturnType<typeof setTimeout>;
  retryDelay: number;
  connect: () => void;
};
const activeSockets = new Map<string, SocketEntry>();

export interface WebSocketConnection {
  _socket?: Socket;
  on: (event: string, callback: (data: any) => void) => void;
  off: (event: string) => void;
  connect: () => void;
  disconnect: () => void;
}

export const connectSocket = (serverUrl: string, token?: string, instanceName?: string): WebSocketConnection => {
  const apiKey = token || getToken(TOKEN_ID.INSTANCE_TOKEN) || getToken(TOKEN_ID.TOKEN) || "";
  const companyMode = localStorage.getItem("managerSaas") === "company";
  const socketUrl = companyMode ? window.location.origin : serverUrl;
  const key = `${socketUrl}\0${companyMode ? "manager-ticket" : apiKey}\0${instanceName || ""}`;
  const existing = activeSockets.get(key);
  if (existing) {
    existing.users += 1;
    return createSocketWrapper(existing);
  }

  const socket = io(socketUrl, {
    // Start with proxy-compatible polling and upgrade to a persistent WebSocket.
    transports: ["polling", "websocket"],
    query: companyMode ? { instanceName } : { apikey: apiKey },
    withCredentials: true,
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    timeout: 20000,
  });
  const entry: SocketEntry = { socket, users: 1, retryDelay: 1000, connect };
  activeSockets.set(key, entry);
  const alive = () => activeSockets.get(key) === entry && entry.users > 0;

  function scheduleRetry() {
    if (!alive() || entry.timer || socket.connected) return;
    entry.timer = setTimeout(() => {
      entry.timer = undefined;
      connect();
    }, entry.retryDelay);
    entry.retryDelay = Math.min(entry.retryDelay * 2, 30000);
  }

  function connect() {
    if (!alive() || socket.connected || socket.active || entry.pending || entry.timer) return;
    if (!companyMode) {
      socket.connect();
      return;
    }
    entry.pending = (async () => {
      try {
        const response = await fetch(`${socketUrl}/saas/socket-ticket?instanceName=${encodeURIComponent(instanceName || "")}`, {
          credentials: "include",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error(`Manager socket ticket request failed (${response.status})`);
        const { ticket } = await response.json();
        if (!ticket) throw new Error("Manager socket ticket missing");
        if (!alive()) return;
        socket.io.opts.query = { instanceName, ticket };
        socket.connect();
      } catch (error) {
        console.warn("Could not authorize manager Socket.IO connection:", error);
        scheduleRetry();
      } finally {
        entry.pending = undefined;
      }
    })();
  }

  socket.on("connect", () => {
    entry.retryDelay = 1000;
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = undefined;
  });
  socket.on("disconnect", (reason) => {
    if (reason === "io server disconnect") scheduleRetry();
  });
  socket.on("connect_error", (error) => {
    const context = (error as Error & { context?: { status?: number; target?: { status?: number } } }).context;
    const status = context?.status ?? context?.target?.status;
    // An expired ticket or namespace rejection needs a fresh handshake.
    // Never permanently disable a connection because a proxy returned an error.
    if (!socket.active || status === 401 || status === 403 || status === 404) {
      socket.disconnect();
      scheduleRetry();
    }
  });
  return createSocketWrapper(entry);
};

export const disconnectSocket = (connection: WebSocketConnection | Socket): void => {
  for (const [key, entry] of activeSockets.entries()) {
    if (entry.socket === connection || (connection as WebSocketConnection)._socket === entry.socket) {
      entry.users -= 1;
      if (entry.users <= 0) {
        activeSockets.delete(key);
        if (entry.timer) clearTimeout(entry.timer);
        entry.socket.disconnect();
      }
      break;
    }
  }
};

const createSocketWrapper = (entry: SocketEntry): WebSocketConnection => {
  const { socket } = entry;
  const listeners = new Map<string, Set<(data: any) => void>>();
  return {
    _socket: socket,
    on: (event, callback) => {
      socket.on(event, callback);
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(callback);
    },
    off: (event) => {
      listeners.get(event)?.forEach((callback) => socket.off(event, callback));
      listeners.delete(event);
    },
    connect: entry.connect,
    disconnect: () => socket.disconnect(),
  };
};

export const disconnectAllSockets = (): void => {
  for (const [key, entry] of activeSockets) {
    activeSockets.delete(key);
    if (entry.timer) clearTimeout(entry.timer);
    entry.socket.disconnect();
  }
};

export const getActiveSockets = () => activeSockets;
