import type { RepeatMode, Track } from "./types.ts";

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function extractSoundCloudId(track: Track | null | undefined): number | null {
  if (!track) return null;
  if (typeof track.scId === "number" && track.scId > 0) return track.scId;
  if (track.id.startsWith("sc:")) {
    const parsed = Number(track.id.slice(3));
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
}

export function isNativeAudioTrack(track: Track | null | undefined): boolean {
  if (!track) return false;
  return track.engine === "soundcloud" || track.engine === "yt-native" || extractSoundCloudId(track) !== null;
}

export function clampSeekPosition(seconds: number, duration: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  if (Number.isFinite(duration) && duration > 0) {
    return Math.min(seconds, duration);
  }
  return seconds;
}

export function computeNextIndex(
  index: number,
  queueLength: number,
  repeat: RepeatMode,
): { action: "play"; nextIndex: number } | { action: "stop" } {
  if (queueLength <= 0) return { action: "stop" };
  if (index + 1 < queueLength) {
    return { action: "play", nextIndex: index + 1 };
  }
  if (repeat === "all") {
    return { action: "play", nextIndex: 0 };
  }
  return { action: "stop" };
}

export function computePrevAction(
  progress: number,
  index: number,
  queueLength: number,
): { action: "restart" } | { action: "play"; prevIndex: number } | { action: "none" } {
  if (queueLength <= 0) return { action: "none" };
  if (progress > 3) return { action: "restart" };
  const prevIndex = index <= 0 ? queueLength - 1 : index - 1;
  return { action: "play", prevIndex };
}

export function shuffleQueuePreservingCurrent(
  queue: Track[],
  index: number,
  randomFn: () => number = Math.random,
): { queue: Track[]; index: number } {
  if (queue.length <= 1) return { queue: [...queue], index: 0 };
  const current = queue[index];
  const rest = queue.filter((_, i) => i !== index);
  for (let cursor = rest.length - 1; cursor > 0; cursor -= 1) {
    const swap = Math.floor(randomFn() * (cursor + 1));
    const left = rest[cursor];
    const right = rest[swap];
    if (left && right) {
      rest[cursor] = right;
      rest[swap] = left;
    }
  }
  return {
    queue: current ? [current, ...rest] : rest,
    index: 0,
  };
}

export function buildMediaPositionState(
  progress: number,
  duration: number,
): { duration: number; playbackRate: number; position: number } | null {
  if (!Number.isFinite(duration) || duration <= 0) return null;
  const safeProgress = Number.isFinite(progress) ? progress : 0;
  const position = Math.min(Math.max(safeProgress, 0), Math.max(duration - 0.05, 0));
  return {
    duration,
    playbackRate: 1,
    position,
  };
}

export function toAbsoluteArtworkUrl(src: string, origin = "https://bymonta.app"): string {
  try {
    return new URL(src, origin).href;
  } catch {
    return src;
  }
}
