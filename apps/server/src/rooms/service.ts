import crypto from "node:crypto";
import type { Db } from "mongodb";
import {
  GAME_CONFIG,
  getDefaultTextOptions,
  pickPlayerColor,
  type Difficulty,
  type MemberRole,
  type RoomMemberView,
  type RoomSnapshot,
  type TextOptions,
} from "@neontype/shared";
import { getCollections, type RoomDoc, type RoomMemberDoc } from "../db/mongo";
import { logger } from "../lib/logger";
import { serverMetrics } from "../lib/metrics";

const SPECTATOR_COLOR = "#71717a";

export class RoomError extends Error {
  constructor(
    public readonly code: string,
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "RoomError";
  }
}

export interface RoomLookupInfo {
  snapshot: RoomSnapshot;
  activePlayerCount: number;
  spectatorCount: number;
  canJoinAsPlayer: boolean;
  canJoinAsSpectator: boolean;
  yourRole: MemberRole | null;
  joinDeniedReason: string | null;
}

function generateRoomCode(): string {
  const alphabet = GAME_CONFIG.roomCodeAlphabet;
  let code = "";
  for (let i = 0; i < GAME_CONFIG.roomCodeLength; i++) {
    code += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return code;
}

function mapMember(member: RoomMemberDoc, hostUserId: string): RoomMemberView {
  return {
    userId: member.userId,
    username: member.username,
    role: member.role,
    status: member.status,
    ready: member.ready,
    color: member.color,
    isHost: member.userId === hostUserId,
    joinedAt: member.joinedAt.toISOString(),
  };
}

export class RoomService {
  constructor(private readonly db: Db) {}

  private buildSnapshot(room: RoomDoc): RoomSnapshot {
    return {
      roomId: room._id,
      roomCode: room.code,
      name: room.name,
      hostUserId: room.hostUserId,
      difficulty: room.difficulty,
      textOptions: room.textOptions ?? getDefaultTextOptions(room.difficulty),
      visibility: room.visibility,
      status: room.status,
      maxPlayers: GAME_CONFIG.maxPlayers,
      spectatorsEnabled: GAME_CONFIG.spectatorsEnabled,
      pasteDisabled: GAME_CONFIG.pasteDisabledInRace,
      version: room.version ?? 0,
      serverTimestamp: Date.now(),
      members: room.members.map((m) => mapMember(m, room.hostUserId)),
      activeRace: null,
      lastCompletedRace: null,
    };
  }

  private async expireRoomIfNeeded(room: RoomDoc): Promise<RoomDoc> {
    if (
      (room.status === "WAITING" || room.status === "COMPLETED") &&
      room.expiresAt.getTime() <= Date.now()
    ) {
      const { rooms } = getCollections(this.db);
      const updated = await rooms.findOneAndUpdate(
        { _id: room._id, status: { $in: ["WAITING", "COMPLETED"] } },
        { $set: { status: "CLOSED", updatedAt: new Date() }, $inc: { version: 1 } },
        { returnDocument: "after" },
      );
      if (updated) {
        return updated;
      }
    }
    return room;
  }

  async createRoom(
    hostUser: { id: string; username: string },
    input: { name?: string; difficulty: Difficulty; textOptions?: TextOptions },
  ): Promise<RoomSnapshot> {
    const { rooms } = getCollections(this.db);
    const roomName = input.name?.trim() || `${hostUser.username}'s Room`;
    const textOptions = input.textOptions ?? getDefaultTextOptions(input.difficulty);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + GAME_CONFIG.idleRoomExpiryMs);

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateRoomCode();
      const doc: RoomDoc = {
        _id: crypto.randomUUID(),
        code,
        name: roomName,
        hostUserId: hostUser.id,
        difficulty: input.difficulty,
        textOptions,
        status: "WAITING",
        visibility: "PRIVATE",
        playerCount: 1,
        version: 1,
        members: [
          {
            userId: hostUser.id,
            username: hostUser.username,
            role: "PLAYER",
            status: "CONNECTED",
            ready: false,
            color: pickPlayerColor([]),
            joinedAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
        expiresAt,
      };

      try {
        await rooms.insertOne(doc);
        logger.info(
          { event: "room_created", roomId: doc._id, roomCode: doc.code, hostUserId: hostUser.id },
          "Room created",
        );
        return this.buildSnapshot(doc);
      } catch (err: unknown) {
        const mongoErr = err as { code?: number };
        if (mongoErr.code === 11000 && attempt < 4) {
          continue;
        }
        throw err;
      }
    }

    throw new RoomError("CODE_GENERATION_FAILED", 500, "Could not allocate a unique room code");
  }

  async getRoomByCode(roomCode: string, viewerUserId: string): Promise<RoomLookupInfo> {
    const { rooms } = getCollections(this.db);
    const normalized = roomCode.trim().toUpperCase();
    const found = await rooms.findOne({ code: normalized });
    if (!found) {
      throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
    }

    const room = await this.expireRoomIfNeeded(found);
    const players = room.members.filter((m) => m.role === "PLAYER");
    const spectators = room.members.filter((m) => m.role === "SPECTATOR");
    const existing = room.members.find((m) => m.userId === viewerUserId) ?? null;

    let canJoinAsPlayer = false;
    let canJoinAsSpectator = false;
    let joinDeniedReason: string | null = null;

    if (room.status === "CLOSED") {
      joinDeniedReason = "This room has expired or closed.";
    } else {
      canJoinAsSpectator = GAME_CONFIG.spectatorsEnabled;
      if (existing?.role === "PLAYER") {
        canJoinAsPlayer = true;
      } else if (room.status !== "WAITING") {
        joinDeniedReason = "Race has already started. You can still join as a spectator.";
      } else if (players.length >= GAME_CONFIG.maxPlayers) {
        joinDeniedReason = `Room is full (${players.length}/${GAME_CONFIG.maxPlayers} players). You can join as a spectator.`;
      } else {
        canJoinAsPlayer = true;
      }
    }

    return {
      snapshot: this.buildSnapshot(room),
      activePlayerCount: players.length,
      spectatorCount: spectators.length,
      canJoinAsPlayer,
      canJoinAsSpectator,
      yourRole: existing?.role ?? null,
      joinDeniedReason,
    };
  }

  async joinRoom(
    roomCode: string,
    userId: string,
    requestedRole: MemberRole,
  ): Promise<RoomSnapshot> {
    const { rooms, users } = getCollections(this.db);
    const normalized = roomCode.trim().toUpperCase();

    const userDoc = await users.findOne({ _id: userId }, { projection: { username: 1 } });
    if (!userDoc) {
      throw new RoomError("USER_NOT_FOUND", 404, "User account not found");
    }

    for (let attempt = 0; attempt < 20; attempt++) {
      const found = await rooms.findOne({ code: normalized });
      if (!found) {
        throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
      }

      const room = await this.expireRoomIfNeeded(found);
      if (room.status === "CLOSED") {
        throw new RoomError("ROOM_CLOSED", 410, "This room has expired or closed.");
      }

      if (requestedRole === "SPECTATOR" && !GAME_CONFIG.spectatorsEnabled) {
        throw new RoomError("SPECTATORS_DISABLED", 403, "Spectators are disabled in this room.");
      }

      const now = new Date();
      const nextExpiresAt = new Date(now.getTime() + GAME_CONFIG.idleRoomExpiryMs);
      const existing = room.members.find((m) => m.userId === userId);
      const activePlayers = room.members.filter((m) => m.role === "PLAYER");

      if (existing) {
        if (existing.role === requestedRole || room.status !== "WAITING") {
          if (existing.role === "SPECTATOR" && requestedRole === "PLAYER" && room.status !== "WAITING") {
            throw new RoomError(
              "RACE_IN_PROGRESS",
              409,
              "Cannot switch to player after the race has started.",
            );
          }

          const updated = await rooms.findOneAndUpdate(
            { _id: room._id, "members.userId": userId },
            {
              $set: {
                "members.$.status": "CONNECTED",
                updatedAt: now,
                expiresAt: nextExpiresAt,
              },
              $inc: { version: 1 },
            },
            { returnDocument: "after" },
          );
          if (updated) {
            logger.info(
              { event: "room_joined", roomId: updated._id, userId, role: existing.role },
              "User rejoined room",
            );
            return this.buildSnapshot(updated);
          }
          continue;
        }

        if (existing.role === "SPECTATOR" && requestedRole === "PLAYER") {
          if (room.playerCount >= GAME_CONFIG.maxPlayers) {
            serverMetrics.capacityRejections += 1;
            logger.warn(
              { event: "room_capacity_rejected", roomId: room._id, userId },
              "Rejected player join due to capacity",
            );
            throw new RoomError(
              "ROOM_FULL",
              409,
              `Room is at maximum capacity (${GAME_CONFIG.maxPlayers}/${GAME_CONFIG.maxPlayers} players). Join as a spectator instead.`,
            );
          }

          const assignedColor = pickPlayerColor(activePlayers.map((p) => p.color));
          const updated = await rooms.findOneAndUpdate(
            {
              _id: room._id,
              status: "WAITING",
              playerCount: { $lt: GAME_CONFIG.maxPlayers },
              members: { $elemMatch: { userId, role: "SPECTATOR" } },
              $nor: [{ members: { $elemMatch: { role: "PLAYER", color: assignedColor } } }],
            },
            {
              $set: {
                "members.$.role": "PLAYER",
                "members.$.status": "CONNECTED",
                "members.$.ready": false,
                "members.$.color": assignedColor,
                updatedAt: now,
                expiresAt: nextExpiresAt,
              },
              $inc: { playerCount: 1, version: 1 },
            },
            { returnDocument: "after" },
          );
          if (updated) {
            logger.info(
              { event: "room_joined", roomId: updated._id, userId, role: "PLAYER" },
              "Spectator switched to player",
            );
            return this.buildSnapshot(updated);
          }
          continue;
        }

        // PLAYER switching to SPECTATOR in WAITING lobby
        const otherPlayers = activePlayers.filter((p) => p.userId !== userId);
        if (room.hostUserId === userId && otherPlayers.length === 0) {
          throw new RoomError(
            "HOST_MUST_REMAIN_PLAYER",
            409,
            "The sole remaining player cannot become a spectator.",
          );
        }

        const nextHostUserId =
          room.hostUserId === userId && otherPlayers[0] ? otherPlayers[0].userId : room.hostUserId;

        const updated = await rooms.findOneAndUpdate(
          {
            _id: room._id,
            status: "WAITING",
            hostUserId: room.hostUserId,
            playerCount: room.playerCount,
            members: { $elemMatch: { userId, role: "PLAYER" } },
          },
          {
            $set: {
              hostUserId: nextHostUserId,
              "members.$.role": "SPECTATOR",
              "members.$.status": "CONNECTED",
              "members.$.ready": false,
              "members.$.color": SPECTATOR_COLOR,
              updatedAt: now,
              expiresAt: nextExpiresAt,
            },
            $inc: { playerCount: -1, version: 1 },
          },
          { returnDocument: "after" },
        );
        if (updated) {
          logger.info(
            { event: "room_joined", roomId: updated._id, userId, role: "SPECTATOR" },
            "Player switched to spectator",
          );
          return this.buildSnapshot(updated);
        }
        continue;
      }

      // Fresh join
      if (requestedRole === "PLAYER") {
        if (room.status !== "WAITING") {
          throw new RoomError(
            "RACE_IN_PROGRESS",
            409,
            "Race has already started. You can still join as a spectator.",
          );
        }

        if (room.playerCount >= GAME_CONFIG.maxPlayers) {
          serverMetrics.capacityRejections += 1;
          logger.warn(
            { event: "room_capacity_rejected", roomId: room._id, userId },
            "Rejected player join due to capacity",
          );
          throw new RoomError(
            "ROOM_FULL",
            409,
            `Room is at maximum capacity (${GAME_CONFIG.maxPlayers}/${GAME_CONFIG.maxPlayers} players). You can join as a spectator instead.`,
          );
        }

        const assignedColor = pickPlayerColor(activePlayers.map((p) => p.color));
        const updated = await rooms.findOneAndUpdate(
          {
            _id: room._id,
            status: "WAITING",
            expiresAt: { $gt: now },
            playerCount: { $lt: GAME_CONFIG.maxPlayers },
            "members.userId": { $ne: userId },
            $nor: [{ members: { $elemMatch: { role: "PLAYER", color: assignedColor } } }],
          },
          {
            $push: {
              members: {
                userId,
                username: userDoc.username,
                role: "PLAYER",
                status: "CONNECTED",
                ready: false,
                color: assignedColor,
                joinedAt: now,
              },
            },
            $inc: { playerCount: 1, version: 1 },
            $set: { updatedAt: now, expiresAt: nextExpiresAt },
          },
          { returnDocument: "after" },
        );

        if (updated) {
          logger.info(
            { event: "room_joined", roomId: updated._id, userId, role: "PLAYER" },
            "User joined room",
          );
          return this.buildSnapshot(updated);
        }
        continue;
      }

      // Fresh SPECTATOR join — allowed in any non-closed state, never touches playerCount
      const updated = await rooms.findOneAndUpdate(
        {
          _id: room._id,
          status: { $ne: "CLOSED" },
          expiresAt: { $gt: now },
          "members.userId": { $ne: userId },
        },
        {
          $push: {
            members: {
              userId,
              username: userDoc.username,
              role: "SPECTATOR",
              status: "CONNECTED",
              ready: false,
              color: SPECTATOR_COLOR,
              joinedAt: now,
            },
          },
          $set: { updatedAt: now, expiresAt: nextExpiresAt },
          $inc: { version: 1 },
        },
        { returnDocument: "after" },
      );

      if (updated) {
        logger.info(
          { event: "room_joined", roomId: updated._id, userId, role: "SPECTATOR" },
          "User joined room",
        );
        return this.buildSnapshot(updated);
      }
    }

    throw new RoomError("ROOM_FULL", 409, "Unable to join room due to concurrent capacity change.");
  }

  async leaveRoom(
    identifier: { roomCode?: string; roomId?: string },
    userId: string,
  ): Promise<{ snapshot: RoomSnapshot; newHostUserId?: string; roomClosed: boolean }> {
    const { rooms } = getCollections(this.db);
    const filter = identifier.roomId
      ? { _id: identifier.roomId }
      : { code: (identifier.roomCode ?? "").trim().toUpperCase() };

    for (let attempt = 0; attempt < 15; attempt++) {
      const room = await rooms.findOne(filter);
      if (!room) {
        throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
      }

      const target = room.members.find((m) => m.userId === userId);
      if (!target) {
        return {
          snapshot: this.buildSnapshot(room),
          roomClosed: room.status === "CLOSED",
        };
      }

      const remainingMembers = room.members.filter((m) => m.userId !== userId);
      const remainingPlayers = remainingMembers.filter((m) => m.role === "PLAYER");
      let newHostUserId: string | undefined;
      let nextHostUserId = room.hostUserId;
      let nextStatus = room.status;
      let roomClosed = room.status === "CLOSED";

      if (remainingPlayers.length === 0) {
        if (room.status === "WAITING" || room.status === "COMPLETED") {
          nextStatus = "CLOSED";
          roomClosed = true;
        }
      } else if (room.hostUserId === userId && remainingPlayers[0]) {
        newHostUserId = remainingPlayers[0].userId;
        nextHostUserId = newHostUserId;
      }

      const now = new Date();
      const updated = await rooms.findOneAndUpdate(
        {
          _id: room._id,
          hostUserId: room.hostUserId,
          status: room.status,
          playerCount: room.playerCount,
          "members.userId": userId,
        },
        {
          $set: {
            hostUserId: nextHostUserId,
            status: nextStatus,
            members: remainingMembers,
            playerCount: remainingPlayers.length,
            updatedAt: now,
          },
          $inc: { version: 1 },
        },
        { returnDocument: "after" },
      );

      if (updated) {
        logger.info(
          { event: "room_left", roomId: updated._id, userId, newHostUserId, roomClosed },
          "User left room",
        );
        return {
          snapshot: this.buildSnapshot(updated),
          newHostUserId,
          roomClosed,
        };
      }
    }

    throw new RoomError("LEAVE_CONFLICT", 409, "Could not leave room cleanly; retry.");
  }

  async setReady(roomId: string, userId: string, ready: boolean): Promise<RoomSnapshot> {
    const { rooms } = getCollections(this.db);
    const found = await rooms.findOne({ _id: roomId });
    if (!found) {
      throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
    }

    const room = await this.expireRoomIfNeeded(found);
    if (room.status !== "WAITING") {
      throw new RoomError("INVALID_STATE", 409, "Ready state can only be changed in the lobby.");
    }

    const member = room.members.find((m) => m.userId === userId);
    if (!member) {
      throw new RoomError("NOT_ROOM_MEMBER", 403, "You are not an active member of this room.");
    }
    if (member.role !== "PLAYER") {
      throw new RoomError("SPECTATOR_READ_ONLY", 403, "Spectators cannot toggle ready state.");
    }

    const now = new Date();
    const updated = await rooms.findOneAndUpdate(
      { _id: roomId, status: "WAITING", "members.userId": userId },
      {
        $set: {
          "members.$.ready": ready,
          updatedAt: now,
          expiresAt: new Date(now.getTime() + GAME_CONFIG.idleRoomExpiryMs),
        },
        $inc: { version: 1 },
      },
      { returnDocument: "after" },
    );

    if (!updated) {
      throw new RoomError("INVALID_STATE", 409, "Ready state can only be changed in the lobby.");
    }
    return this.buildSnapshot(updated);
  }

  async setDifficulty(
    roomId: string,
    actorUserId: string,
    difficulty: Difficulty,
  ): Promise<RoomSnapshot> {
    const { rooms } = getCollections(this.db);
    const found = await rooms.findOne({ _id: roomId });
    if (!found) {
      throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
    }

    const room = await this.expireRoomIfNeeded(found);
    if (room.hostUserId !== actorUserId) {
      throw new RoomError("HOST_ONLY", 403, "Only the room host can change difficulty.");
    }
    if (room.status !== "WAITING") {
      throw new RoomError(
        "INVALID_STATE",
        409,
        "Difficulty can only be changed before the race starts.",
      );
    }

    const now = new Date();
    const updated = await rooms.findOneAndUpdate(
      { _id: roomId, hostUserId: actorUserId, status: "WAITING" },
      {
        $set: {
          difficulty,
          updatedAt: now,
          expiresAt: new Date(now.getTime() + GAME_CONFIG.idleRoomExpiryMs),
        },
        $inc: { version: 1 },
      },
      { returnDocument: "after" },
    );
    if (!updated) {
      throw new RoomError("INVALID_STATE", 409, "Difficulty cannot be updated right now.");
    }
    return this.buildSnapshot(updated);
  }

  async setTextOptions(
    roomId: string,
    actorUserId: string,
    textOptions: TextOptions,
  ): Promise<RoomSnapshot> {
    const { rooms } = getCollections(this.db);
    const found = await rooms.findOne({ _id: roomId });
    if (!found) {
      throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
    }

    const room = await this.expireRoomIfNeeded(found);
    if (room.hostUserId !== actorUserId) {
      throw new RoomError("HOST_ONLY", 403, "Only the room host can update word options.");
    }
    if (room.status !== "WAITING") {
      throw new RoomError(
        "INVALID_STATE",
        409,
        "Word options can only be changed before the race starts.",
      );
    }

    const now = new Date();
    const updated = await rooms.findOneAndUpdate(
      { _id: roomId, hostUserId: actorUserId, status: "WAITING" },
      {
        $set: {
          textOptions,
          updatedAt: now,
          expiresAt: new Date(now.getTime() + GAME_CONFIG.idleRoomExpiryMs),
        },
        $inc: { version: 1 },
      },
      { returnDocument: "after" },
    );
    if (!updated) {
      throw new RoomError("INVALID_STATE", 409, "Word options cannot be updated right now.");
    }
    return this.buildSnapshot(updated);
  }

  async kickMember(
    roomId: string,
    actorUserId: string,
    targetUserId: string,
  ): Promise<{ snapshot: RoomSnapshot; kickedUserId: string }> {
    const { rooms } = getCollections(this.db);
    const room = await rooms.findOne({ _id: roomId });
    if (!room) {
      throw new RoomError("ROOM_NOT_FOUND", 404, "Room not found");
    }
    if (room.hostUserId !== actorUserId) {
      throw new RoomError("HOST_ONLY", 403, "Only the host can kick members.");
    }
    if (actorUserId === targetUserId) {
      throw new RoomError("CANNOT_KICK_SELF", 400, "Host cannot kick themselves.");
    }
    if (room.status === "COUNTDOWN" || room.status === "RUNNING") {
      throw new RoomError("INVALID_STATE", 409, "Cannot kick members during an active race.");
    }

    const target = room.members.find((m) => m.userId === targetUserId);
    if (!target) {
      throw new RoomError("MEMBER_NOT_FOUND", 404, "Member is not in this room.");
    }

    const remainingMembers = room.members.filter((m) => m.userId !== targetUserId);
    const nextPlayerCount = remainingMembers.filter((m) => m.role === "PLAYER").length;

    const updated = await rooms.findOneAndUpdate(
      { _id: roomId, hostUserId: actorUserId },
      {
        $set: {
          members: remainingMembers,
          playerCount: nextPlayerCount,
          updatedAt: new Date(),
        },
        $inc: { version: 1 },
      },
      { returnDocument: "after" },
    );

    if (!updated) {
      throw new RoomError("INVALID_STATE", 409, "Unable to kick member.");
    }
    return {
      snapshot: this.buildSnapshot(updated),
      kickedUserId: targetUserId,
    };
  }

  async getSnapshotForActiveMember(
    roomCode: string,
    userId: string,
  ): Promise<{ snapshot: RoomSnapshot; member: RoomMemberView } | null> {
    const { rooms } = getCollections(this.db);
    const room = await rooms.findOne({ code: roomCode.trim().toUpperCase() });
    if (!room || room.status === "CLOSED") {
      return null;
    }
    const found = room.members.find((m) => m.userId === userId);
    if (!found) {
      return null;
    }
    return {
      snapshot: this.buildSnapshot(room),
      member: mapMember(found, room.hostUserId),
    };
  }

  async getSnapshotById(roomId: string): Promise<RoomSnapshot | null> {
    const { rooms } = getCollections(this.db);
    const room = await rooms.findOne({ _id: roomId });
    if (!room) return null;
    return this.buildSnapshot(room);
  }

  async setMemberStatus(
    roomId: string,
    userId: string,
    status: "CONNECTED" | "DISCONNECTED",
  ): Promise<RoomSnapshot | null> {
    const { rooms } = getCollections(this.db);
    const updated = await rooms.findOneAndUpdate(
      { _id: roomId, "members.userId": userId },
      { $set: { "members.$.status": status, updatedAt: new Date() }, $inc: { version: 1 } },
      { returnDocument: "after" },
    );
    return updated ? this.buildSnapshot(updated) : null;
  }
}
