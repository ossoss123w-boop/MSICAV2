import crypto from "node:crypto";
import type { Response } from "express";
import type { Track } from "../src/lib/types.ts";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export interface JamMember {
  id: string;
  name: string;
}

export interface JamRoom {
  code: string;
  hostId: string;
  hostName: string;
  members: Map<string, JamMember>;
  clients: Set<Response>;
  queue: Track[];
  index: number;
  positionSec: number;
  playing: boolean;
  updatedAt: number;
}

const rooms = new Map<string, JamRoom>();

export function normalizeJamCode(raw: string): string | null {
  const cleaned = raw.replace(/[\s-]/g, "").toUpperCase();
  const key = cleaned.length === 8 && cleaned.startsWith("JM") ? cleaned.slice(2) : cleaned;
  if (key.length !== 6) return null;
  for (const ch of key) {
    if (!ALPHABET.includes(ch)) return null;
  }
  return key;
}

export function generateJamCode(): string {
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  }
  return rooms.has(code) ? generateJamCode() : code;
}

function serializeRoom(room: JamRoom) {
  return {
    code: room.code,
    hostId: room.hostId,
    hostName: room.hostName,
    members: [...room.members.values()],
    queue: room.queue,
    index: room.index,
    positionSec: room.positionSec,
    playing: room.playing,
    updatedAt: room.updatedAt,
  };
}

function broadcastRoom(room: JamRoom, eventName = "state") {
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(serializeRoom(room))}\n\n`;
  for (const res of room.clients) {
    try {
      res.write(payload);
    } catch {
      room.clients.delete(res);
    }
  }
}

export function createJamRoom(hostName: string, queue: Track[], index: number, positionSec: number, playing: boolean) {
  const code = generateJamCode();
  const hostId = crypto.randomUUID();
  const cleanName = hostName.trim().slice(0, 24) || "Anfitrión";
  const members = new Map<string, JamMember>([[hostId, { id: hostId, name: cleanName }]]);
  const room: JamRoom = {
    code,
    hostId,
    hostName: cleanName,
    members,
    clients: new Set(),
    queue: queue.slice(0, 80),
    index: Math.max(0, index),
    positionSec: Math.max(0, positionSec),
    playing,
    updatedAt: Date.now(),
  };
  rooms.set(code, room);
  return { memberId: hostId, room: serializeRoom(room) };
}

export function joinJamRoom(rawCode: string, guestName: string) {
  const code = normalizeJamCode(rawCode);
  if (!code) return null;
  const room = rooms.get(code);
  if (!room) return null;
  const memberId = crypto.randomUUID();
  const cleanName = guestName.trim().slice(0, 24) || "Invitado";
  room.members.set(memberId, { id: memberId, name: cleanName });
  broadcastRoom(room);
  return { memberId, room: serializeRoom(room) };
}

export function updateJamState(
  rawCode: string,
  memberId: string,
  patch: { queue?: Track[]; index?: number; positionSec?: number; playing?: boolean; addTrack?: Track },
) {
  const code = normalizeJamCode(rawCode);
  if (!code) return null;
  const room = rooms.get(code);
  if (!room || !room.members.has(memberId)) return null;

  if (patch.addTrack) {
    if (!room.queue.some((t) => t.id === patch.addTrack?.id)) {
      const insertAt = Math.min(room.queue.length, room.index + 1);
      room.queue.splice(insertAt, 0, patch.addTrack);
    }
    room.updatedAt = Date.now();
    broadcastRoom(room);
    return serializeRoom(room);
  }

  if (memberId === room.hostId) {
    if (Array.isArray(patch.queue)) room.queue = patch.queue.slice(0, 80);
    if (typeof patch.index === "number" && Number.isFinite(patch.index)) room.index = Math.max(0, patch.index);
    if (typeof patch.positionSec === "number" && Number.isFinite(patch.positionSec)) {
      room.positionSec = Math.max(0, patch.positionSec);
    }
    if (typeof patch.playing === "boolean") room.playing = patch.playing;
    room.updatedAt = Date.now();
    broadcastRoom(room);
  }
  return serializeRoom(room);
}

export function leaveJamRoom(rawCode: string, memberId: string) {
  const code = normalizeJamCode(rawCode);
  if (!code) return;
  const room = rooms.get(code);
  if (!room) return;
  room.members.delete(memberId);
  if (memberId === room.hostId || room.members.size === 0) {
    for (const res of room.clients) {
      try {
        res.write(`event: closed\ndata: {"reason":"El anfitrión cerró la sala."}\n\n`);
        res.end();
      } catch {
        /* ignore */
      }
    }
    rooms.delete(code);
    return;
  }
  broadcastRoom(room);
}

export function subscribeJamEvents(rawCode: string, res: Response): boolean {
  const code = normalizeJamCode(rawCode);
  if (!code) return false;
  const room = rooms.get(code);
  if (!room) return false;

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  room.clients.add(res);
  res.write(`event: state\ndata: ${JSON.stringify(serializeRoom(room))}\n\n`);
  return true;
}
