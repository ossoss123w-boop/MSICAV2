import { searchCatalog } from "../src/lib/catalog.ts";
import type { Track } from "../src/lib/types.ts";
import { searchSoundCloudOne } from "./soundcloud.ts";
import { searchYouTubeMusicOne } from "./ytmusic.ts";

const PLAYLIST_RE = /(?:playlist\/|playlist:)([A-Za-z0-9]{10,})/;
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

export type SpotifyRawTrack = { title: string; artist: string; duration: number };

export function extractSpotifyPlaylistId(url: string): string | null {
  const match = url.trim().match(PLAYLIST_RE);
  return match?.[1] ?? null;
}

export function readAllSpotifyTracks(payload: unknown): { name: string; tracks: SpotifyRawTrack[] } {
  const entity = (
    payload as {
      props?: {
        pageProps?: {
          state?: {
            data?: {
              entity?: {
                name?: unknown;
                title?: unknown;
                trackList?: unknown;
              };
            };
          };
        };
      };
    }
  )?.props?.pageProps?.state?.data?.entity;

  if (!entity || !Array.isArray(entity.trackList)) {
    throw new Error("No se pudo leer esa playlist. Si es privada, hazla pública en Spotify.");
  }

  const rawName = typeof entity.name === "string" && entity.name.trim() ? entity.name : entity.title;
  const name = (typeof rawName === "string" && rawName.trim() ? rawName : "Playlist").trim().slice(0, 48);

  const tracks: SpotifyRawTrack[] = [];
  for (const row of entity.trackList) {
    if (!row || typeof row !== "object") continue;
    const item = row as { title?: unknown; subtitle?: unknown; duration?: unknown };
    if (typeof item.title !== "string" || !item.title.trim()) continue;
    const artist =
      typeof item.subtitle === "string"
        ? item.subtitle.replace(/\u00a0/g, " ").split(",")[0]?.trim() ?? ""
        : "";
    const duration = typeof item.duration === "number" ? Math.round(item.duration / 1000) : 0;
    tracks.push({ title: item.title.trim(), artist, duration });
  }

  if (!tracks.length) {
    throw new Error("Esa playlist no tiene canciones visibles.");
  }

  return { name, tracks };
}

export async function importFullSpotifyPlaylist(playlistId: string): Promise<{
  name: string;
  tracks: Track[];
  requested: number;
  soundcloudCount: number;
}> {
  const response = await fetch(`https://open.spotify.com/embed/playlist/${encodeURIComponent(playlistId)}`, {
    headers: { accept: "text/html", "user-agent": UA },
  });
  if (!response.ok) {
    throw new Error("Spotify no respondió. Prueba de nuevo en un momento.");
  }
  const html = await response.text();
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match?.[1]) {
    throw new Error("No se pudo leer esa playlist de Spotify.");
  }

  let payload: unknown;
  try {
    payload = JSON.parse(match[1]);
  } catch {
    throw new Error("No se pudo procesar esa playlist de Spotify.");
  }

  const parsed = readAllSpotifyTracks(payload);
  const resolved: Array<Track | null> = new Array(parsed.tracks.length).fill(null);
  let cursor = 0;

  async function worker() {
    while (cursor < parsed.tracks.length) {
      const idx = cursor;
      cursor += 1;
      const item = parsed.tracks[idx];
      if (!item) continue;

      const query = `${item.title} ${item.artist}`.replace(/\s+/g, " ").trim().slice(0, 100);

      // 1. Priority #1: SoundCloud playable non-DRM stream (background safe!)
      let hit = await searchSoundCloudOne(query);

      // 2. Fallback: YouTube Music song match
      if (!hit) {
        hit = await searchYouTubeMusicOne(query);
      }

      // 3. Fallback: local catalog match
      if (!hit) {
        const local = searchCatalog(item.title);
        hit = local[0] ?? null;
      }

      if (hit) {
        resolved[idx] = {
          ...hit,
          title: item.title || hit.title,
          artist: item.artist || hit.artist,
          duration: item.duration || hit.duration,
        };
      }
    }
  }

  const concurrency = Math.min(10, Math.max(1, parsed.tracks.length));
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const seen = new Set<string>();
  const tracks: Track[] = [];
  for (const item of resolved) {
    if (item && !seen.has(item.id)) {
      seen.add(item.id);
      tracks.push(item);
    }
  }

  if (!tracks.length) {
    throw new Error("No encontré esas canciones para reproducirlas aquí.");
  }

  const soundcloudCount = tracks.filter((t) => t.engine === "soundcloud").length;
  return {
    name: parsed.name,
    tracks,
    requested: parsed.tracks.length,
    soundcloudCount,
  };
}
