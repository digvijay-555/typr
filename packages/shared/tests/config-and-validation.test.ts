import { describe, expect, it } from "vitest";
import {
  GAME_CONFIG,
  PLAYER_COLORS,
  pickPlayerColor,
  raceInputPayloadSchema,
  registerSchema,
  roomCodeSchema,
} from "../src";

describe("shared config & validation", () => {
  it("enforces MVP defaults matching specification", () => {
    expect(GAME_CONFIG.maxPlayers).toBe(10);
    expect(GAME_CONFIG.minPlayersToStart).toBe(2);
    expect(GAME_CONFIG.countdownSeconds).toBe(3);
    expect(GAME_CONFIG.reconnectGraceMs).toBe(30_000);
    expect(GAME_CONFIG.progressBroadcastHz).toBeGreaterThanOrEqual(5);
    expect(GAME_CONFIG.progressBroadcastHz).toBeLessThanOrEqual(10);
    expect(PLAYER_COLORS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(PLAYER_COLORS).size).toBe(PLAYER_COLORS.length);
  });

  it("assigns distinct player colors deterministically before wrapping", () => {
    const used: string[] = [];
    for (let i = 0; i < 10; i++) {
      const color = pickPlayerColor(used);
      expect(used).not.toContain(color);
      used.push(color);
    }
    expect(used).toHaveLength(10);
  });

  it("validates registration confirmPassword matching", () => {
    const bad = registerSchema.safeParse({
      username: "racer_one",
      email: "Racer@Example.com",
      password: "Password123!",
      confirmPassword: "DifferentPassword!",
    });
    expect(bad.success).toBe(false);

    const good = registerSchema.safeParse({
      username: "racer_one",
      email: "Racer@Example.com",
      password: "Password123!",
      confirmPassword: "Password123!",
    });
    expect(good.success).toBe(true);
    if (good.success) {
      expect(good.data.email).toBe("racer@example.com");
    }
  });

  it("normalizes room codes and bounds race input length", () => {
    expect(roomCodeSchema.parse(" a7k2pq ")).toBe("A7K2PQ");

    const oversized = raceInputPayloadSchema.safeParse({
      roomId: "11111111-1111-4111-8111-111111111111",
      raceId: "22222222-2222-4222-8222-222222222222",
      eventId: "evt-1",
      clientSequence: 0,
      input: "x".repeat(GAME_CONFIG.maxInputLength + 1),
    });
    expect(oversized.success).toBe(false);
  });
});
