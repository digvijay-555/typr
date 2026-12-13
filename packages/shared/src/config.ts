export const GAME_CONFIG = {
  maxPlayers: 10,
  minPlayersToStart: 2,
  countdownSeconds: 3,
  reconnectGraceMs: 30_000,
  idleRoomExpiryMs: 30 * 60_000,
  maxRaceDurationMs: 5 * 60_000,
  progressBroadcastHz: 8,
  progressBroadcastIntervalMs: Math.round(1000 / 8),
  roomVisibility: "PRIVATE" as const,
  spectatorsEnabled: true,
  pasteDisabledInRace: true,
  theme: "dark" as const,
  roomCodeLength: 6,
  roomCodeAlphabet: "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
  maxInputLength: 4000,
  maxCharsPerInputEvent: 30,
  maxInputEventsPerSecond: 60,
  maxPlausibleSoloWpm: 320,
} as const;

export const PLAYER_COLORS = [
  "#00e5ff", // Neon Cyan
  "#b6ff00", // Neon Lime
  "#ff3cac", // Neon Pink
  "#ffe66d", // Neon Yellow
  "#a855f7", // Neon Purple
  "#ff7b00", // Neon Orange
  "#3b82f6", // Cobalt Blue
  "#10b981", // Neon Emerald
  "#f43f5e", // Neon Crimson
  "#e879f9", // Neon Orchid
] as const;

export function pickPlayerColor(usedColors: Iterable<string>): string {
  const taken = new Set(usedColors);
  for (const color of PLAYER_COLORS) {
    if (!taken.has(color)) {
      return color;
    }
  }
  return PLAYER_COLORS[taken.size % PLAYER_COLORS.length] ?? "#00e5ff";
}
