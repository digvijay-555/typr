import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@neontype/shared";

export const WS_URL = process.env.NEXT_PUBLIC_WS_URL ?? "http://localhost:4000";

export type NeonTypeSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export function createRoomSocket(): NeonTypeSocket {
  return io(WS_URL, {
    withCredentials: true,
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 3000,
  });
}
