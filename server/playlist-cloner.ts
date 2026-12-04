import { searchCatalog } from "../src/lib/catalog.ts";
import type { Track } from "../src/lib/types.ts";
import { getSoundCloudClientId, mapSoundCloudTrack, searchSoundCloudOne } from "./soundcloud.ts";
import { importFullSpotifyPlaylist, readAllSpotifyTracks } from "./spotify.ts";
import { getYtmCollection, searchYouTubeMusicOne } from "./ytmusic.ts";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

export type PlaylistPlatform = "spotify" | "youtube" | "soundcloud" | "deezer" | "apple";

export type DetectedPlaylist =
  | { platform: "spotify"; kind: "playlist" | "album"; id: string }
  | { platform: "youtube"; listId: string }
  | { platform: "soundcloud"; url: string }
  | { platform: "deezer"; kind: "playlist" | "album"; id: string; url: string }
  | { platform: "apple"; kind: "playlist" | "album"; id: string; url: string };

const ALLOWED_CLONE_HOSTS = new Set([
  "open.spotify.com",
  "music.youtube.com",
  "www.youtube.com",
  "youtube.com",
  "m.youtube.com",
  "youtu.be",
  "soundcloud.com",
  "www.soundcloud.com",
  "m.soundcloud.com",
  "on.soundcloud.com",
  "www.deezer.com",
  "deezer.com",
  "deezer.page.link",
  "music.apple.com",
]);

export function detectPlaylistSource(rawInput: string): DetectedPlaylist | null {
  const raw = rawInput.trim();
  if (!raw) return null;

  const spotifyUri = raw.match(/^spotify:(playlist|album):([A-Za-z0-9]{10,})$/i);
  if (spotifyUri?.[1] && spotifyUri[2]) {
    return {
      platform: "spotify",
      kind: spotifyUri[1].toLowerCase() === "album" ? "album" : "playlist",
      id: spotifyUri[2],
    };
  }

  let url: URL;
  try {
    url = new URL(raw.startsWith("http") ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (!ALLOWED_CLONE_HOSTS.has(host)) return null;

  if (host === "open.spotify.com") {
    const m = url.pathname.match(/\/(?:intl-[a-z-]+\/)?(playlist|album)\/([A-Za-z0-9]{10,})/i);
    if (m?.[1] && m[2]) {
      return {
        platform: "spotify",
        kind: m[1].toLowerCase() === "album" ? "album" : "playlist",
        id: m[2],
      };
    }
    return null;
  }

  if (host.includes("youtube.com") || host === "youtu.be") {
    const listId = url.searchParams.get("list")?.trim();
    if (listId && /^[A-Za-z0-9_-]{8,80}$/.test(listId)) {
      return { platform: "youtube", listId };
    }
    return null;
  }

  if (host.includes("soundcloud.com")) {
    if (host === "on.soundcloud.com" || /\/sets\//i.test(url.pathname)) {
      return { platform: "soundcloud", url: `https://${host}${url.pathname}` };
    }
    return null;
  }

  if (host.includes("deezer.com") || host === "deezer.page.link") {
    const m = url.pathname.match(/\/(playlist|album)\/(\d+)/i);
    if (m?.[1] && m[2]) {
      return {
        platform: "deezer",
        kind: m[1].toLowerCase() === "album" ? "album" : "playlist",
        id: m[2],
        url: url.href,
      };
    }
    if (host === "deezer.page.link") {
      return { platform: "deezer", kind: "playlist", id: "", url: `https://${host}${url.pathname}` };
    }
    return null;
  }

  if (host === "music.apple.com") {
    const albumMatch = url.pathname.match(/\/album\/[^/]+\/(\d+)/i);
    if (albumMatch?.[1]) {
      return { platform: "apple", kind: "album", id: albumMatch[1], url: url.href };
    }
    const plMatch = url.pathname.match(/\/playlist\/[^/]+\/(pl\.[A-Za-z0-9-]+)/i);
    if (plMatch?.[1]) {
      return { platform: "apple", kind: "playlist", id: plMatch[1], url: url.href };
    }
  }

  return null;
}

type RawTrackMeta = { title: string; artist: string; duration: number; fallbackTrack?: Track };

async function resolveTracksWithSoundCloudPriority(rawList: RawTrackMeta[]): Promise<Track[]> {
  const capped = rawList.slice(0, 200);
  const resolved: Array<Track | null> = new Array(capped.length).fill(null);
  let cursor = 0;

  async function worker() {
    while (cursor < capped.length) {
      const idx = cursor;
      cursor += 1;
      const item = capped[idx];
      if (!item) continue;

      if (item.fallbackTrack?.engine === "soundcloud") {
        resolved[idx] = item.fallbackTrack;
        continue;
      }

      const query = `${item.title} ${item.artist}`.replace(/\s+/g, " ").trim().slice(0, 100);
      let hit = await searchSoundCloudOne(query);

      if (!hit && item.fallbackTrack) {
        hit = item.fallbackTrack;
      }

      if (!hit) {
        hit = await searchYouTubeMusicOne(query);
      }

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

  const concurrency = Math.min(10, Math.max(1, capped.length));
  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const seen = new Set<string>();
  const out: Track[] = [];
  for (const t of resolved) {
    if (t && !seen.has(t.id)) {
      seen.add(t.id);
      out.push(t);
    }
  }
  return out;
}

async function cloneSpotifyEntity(kind: "playlist" | "album", id: string) {
  if (kind === "playlist") {
    const res = await importFullSpotifyPlaylist(id);
    return { ...res, sourcePlatform: "Spotify" };
  }
  const response = await fetch(`https://open.spotify.com/embed/album/${encodeURIComponent(id)}`, {
    headers: { accept: "text/html", "user-agent": UA },
  });
  if (!response.ok) {
    throw new Error("Spotify no respondió para ese álbum.");
  }
  const html = await response.text();
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match?.[1]) {
    throw new Error("No se pudo leer ese álbum de Spotify.");
  }
  const payload = JSON.parse(match[1]) as unknown;
  const parsed = readAllSpotifyTracks(payload);
  const tracks = await resolveTracksWithSoundCloudPriority(parsed.tracks);
  if (!tracks.length) throw new Error("No se encontraron pistas reproducibles en ese álbum.");
  return {
    name: parsed.name,
    sourcePlatform: "Spotify",
    tracks,
    requested: parsed.tracks.length,
    soundcloudCount: tracks.filter((t) => t.engine === "soundcloud").length,
  };
}

async function cloneYouTubePlaylist(listId: string) {
  const col = await getYtmCollection(listId);
  if (!col.tracks.length) {
    throw new Error("No se encontraron canciones en esa playlist de YouTube / YT Music.");
  }
  const rawMeta: RawTrackMeta[] = col.tracks.map((t) => ({
    title: t.title,
    artist: t.artist,
    duration: t.duration,
    fallbackTrack: t,
  }));
  const tracks = await resolveTracksWithSoundCloudPriority(rawMeta);
  return {
    name: col.title || "Playlist de YouTube Music",
    sourcePlatform: "YouTube Music",
    tracks,
    requested: col.tracks.length,
    soundcloudCount: tracks.filter((t) => t.engine === "soundcloud").length,
  };
}

async function cloneSoundCloudSet(rawUrl: string) {
  let targetUrl = rawUrl;
  if (rawUrl.includes("on.soundcloud.com")) {
    const redir = await fetch(rawUrl, { method: "HEAD", redirect: "follow", headers: { "user-agent": UA } }).catch(
      () => null,
    );
    if (redir?.url && redir.url.includes("soundcloud.com")) {
      targetUrl = redir.url.split("?")[0] ?? rawUrl;
    }
  }

  let cid = await getSoundCloudClientId();
  let res = await fetch(
    `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(targetUrl)}&client_id=${encodeURIComponent(cid)}`,
    { headers: { accept: "application/json", "user-agent": UA } },
  );
  if (res.status === 401 || res.status === 403) {
    cid = await getSoundCloudClientId(true);
    res = await fetch(
      `https://api-v2.soundcloud.com/resolve?url=${encodeURIComponent(targetUrl)}&client_id=${encodeURIComponent(cid)}`,
      { headers: { accept: "application/json", "user-agent": UA } },
    );
  }
  if (!res.ok) {
    throw new Error("No se pudo abrir esa playlist de SoundCloud.");
  }
  const setObj = (await res.json()) as {
    kind?: string;
    title?: string;
    tracks?: Array<Record<string, unknown> & { id?: number; title?: string }>;
  };
  if (setObj.kind !== "playlist" || !Array.isArray(setObj.tracks) || !setObj.tracks.length) {
    throw new Error("El enlace de SoundCloud no contiene canciones visibles.");
  }

  const fullById = new Map<number, Record<string, unknown>>();
  const missingIds: number[] = [];
  for (const row of setObj.tracks) {
    if (typeof row.id !== "number") continue;
    if (typeof row.title === "string" && row.title.trim()) {
      fullById.set(row.id, row);
    } else {
      missingIds.push(row.id);
    }
  }

  for (let i = 0; i < missingIds.length; i += 45) {
    const chunk = missingIds.slice(i, i + 45);
    const batchRes = await fetch(
      `https://api-v2.soundcloud.com/tracks?ids=${chunk.join(",")}&client_id=${encodeURIComponent(cid)}`,
      { headers: { accept: "application/json", "user-agent": UA } },
    ).catch(() => null);
    if (batchRes?.ok) {
      const list = (await batchRes.json()) as Array<Record<string, unknown> & { id?: number }>;
      for (const item of list) {
        if (typeof item?.id === "number") fullById.set(item.id, item);
      }
    }
  }

  const rawMeta: RawTrackMeta[] = [];
  for (const stub of setObj.tracks) {
    if (typeof stub.id !== "number") continue;
    const row = fullById.get(stub.id) ?? stub;
    const mapped = mapSoundCloudTrack(row as Parameters<typeof mapSoundCloudTrack>[0]);
    if (mapped) {
      rawMeta.push({
        title: mapped.title,
        artist: mapped.artist,
        duration: mapped.duration,
        fallbackTrack: mapped,
      });
    } else if (typeof row.title === "string" && row.title.trim()) {
      const userObj = row.user as { username?: string } | undefined;
      rawMeta.push({
        title: row.title.trim(),
        artist: userObj?.username?.trim() || "SoundCloud",
        duration: typeof row.duration === "number" ? Math.round(row.duration / 1000) : 0,
      });
    }
  }

  const tracks = await resolveTracksWithSoundCloudPriority(rawMeta);
  if (!tracks.length) {
    throw new Error("No se pudieron clonar pistas reproducibles de esa playlist de SoundCloud.");
  }

  return {
    name: (setObj.title || "Playlist SoundCloud").trim().slice(0, 48),
    sourcePlatform: "SoundCloud",
    tracks,
    requested: setObj.tracks.length,
    soundcloudCount: tracks.filter((t) => t.engine === "soundcloud").length,
  };
}

export function readAllDeezerTracks(payload: {
  title?: unknown;
  artist?: { name?: unknown };
  tracks?: { data?: Array<{ title?: unknown; artist?: { name?: unknown }; duration?: unknown }> };
}): { name: string; tracks: RawTrackMeta[] } {
  const name = (typeof payload.title === "string" && payload.title.trim() ? payload.title : "Playlist Deezer")
    .trim()
    .slice(0, 48);
  const rows = payload.tracks?.data ?? [];
  const albumArtist = typeof payload.artist?.name === "string" ? payload.artist.name.trim() : "";
  const tracks: RawTrackMeta[] = [];
  for (const row of rows) {
    if (typeof row?.title !== "string" || !row.title.trim()) continue;
    const artist = typeof row.artist?.name === "string" && row.artist.name.trim() ? row.artist.name.trim() : albumArtist;
    const duration = typeof row.duration === "number" ? Math.round(row.duration) : 0;
    tracks.push({ title: row.title.trim(), artist, duration });
  }
  return { name, tracks };
}

async function cloneDeezerEntity(kind: "playlist" | "album", id: string, rawUrl: string) {
  let targetKind = kind;
  let targetId = id;
  if (!targetId && rawUrl.includes("deezer.page.link")) {
    const redir = await fetch(rawUrl, { redirect: "follow", headers: { "user-agent": UA } }).catch(() => null);
    const detected = redir?.url ? detectPlaylistSource(redir.url) : null;
    if (detected?.platform === "deezer" && detected.id) {
      targetKind = detected.kind;
      targetId = detected.id;
    }
  }
  if (!targetId) {
    throw new Error("Enlace de Deezer inválido.");
  }

  const endpoint = `https://api.deezer.com/${targetKind}/${encodeURIComponent(targetId)}?limit=200`;
  const res = await fetch(endpoint, { headers: { accept: "application/json", "user-agent": UA } });
  if (!res.ok) {
    throw new Error("Deezer no respondió para esa playlist.");
  }
  const data = (await res.json()) as Parameters<typeof readAllDeezerTracks>[0] & {
    error?: { message?: string };
    tracks?: { next?: string };
  };
  if (data.error) {
    throw new Error("Esa playlist de Deezer es privada o no existe.");
  }

  const parsed = readAllDeezerTracks(data);
  let nextUrl = data.tracks?.next;
  for (let page = 0; page < 2 && nextUrl && nextUrl.startsWith("https://api.deezer.com/"); page += 1) {
    const nextRes = await fetch(nextUrl, { headers: { accept: "application/json", "user-agent": UA } }).catch(() => null);
    if (!nextRes?.ok) break;
    const nextJson = (await nextRes.json()) as {
      data?: Array<{ title?: unknown; artist?: { name?: unknown }; duration?: unknown }>;
      next?: string;
    };
    const extra = readAllDeezerTracks({ title: parsed.name, tracks: { data: nextJson.data } });
    parsed.tracks.push(...extra.tracks);
    nextUrl = nextJson.next;
  }

  if (!parsed.tracks.length) {
    throw new Error("Esa playlist de Deezer no tiene canciones.");
  }

  const tracks = await resolveTracksWithSoundCloudPriority(parsed.tracks);
  if (!tracks.length) {
    throw new Error("No se encontraron pistas reproducibles para esa lista de Deezer.");
  }
  return {
    name: parsed.name,
    sourcePlatform: "Deezer",
    tracks,
    requested: parsed.tracks.length,
    soundcloudCount: tracks.filter((t) => t.engine === "soundcloud").length,
  };
}

async function cloneAppleMusicEntity(kind: "playlist" | "album", id: string, rawUrl: string) {
  if (kind === "album") {
    const res = await fetch(`https://itunes.apple.com/lookup?id=${encodeURIComponent(id)}&entity=song`, {
      headers: { accept: "application/json", "user-agent": UA },
    });
    if (res.ok) {
      const json = (await res.json()) as {
        results?: Array<{
          wrapperType?: string;
          collectionName?: string;
          trackName?: string;
          artistName?: string;
          trackTimeMillis?: number;
        }>;
      };
      const results = json.results ?? [];
      const col = results.find((r) => r.wrapperType === "collection");
      const songs = results.filter((r) => r.wrapperType === "track" && r.trackName);
      if (songs.length > 0) {
        const rawMeta: RawTrackMeta[] = songs.map((s) => ({
          title: s.trackName!.trim(),
          artist: (s.artistName || "").trim(),
          duration: s.trackTimeMillis ? Math.round(s.trackTimeMillis / 1000) : 0,
        }));
        const tracks = await resolveTracksWithSoundCloudPriority(rawMeta);
        if (tracks.length > 0) {
          return {
            name: (col?.collectionName || "Álbum Apple Music").trim().slice(0, 48),
            sourcePlatform: "Apple Music",
            tracks,
            requested: rawMeta.length,
            soundcloudCount: tracks.filter((t) => t.engine === "soundcloud").length,
          };
        }
      }
    }
  }

  // Try serialized-server-data for public Apple Music playlists when accessible
  const pageRes = await fetch(rawUrl, { headers: { accept: "text/html", "user-agent": UA } }).catch(() => null);
  if (pageRes?.ok) {
    const html = await pageRes.text();
    const m = html.match(/<script type="application\/json" id="serialized-server-data">([\s\S]*?)<\/script>/);
    if (m?.[1]) {
      try {
        const parsed = JSON.parse(m[1]) as unknown;
        const found: RawTrackMeta[] = [];
        let title = "Playlist Apple Music";
        const walk = (node: unknown) => {
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            for (const item of node) walk(item);
            return;
          }
          const rec = node as Record<string, unknown>;
          if (typeof rec.title === "string" && typeof rec.artistName === "string" && rec.durationInMillis) {
            found.push({
              title: rec.title.trim(),
              artist: rec.artistName.trim(),
              duration: Math.round(Number(rec.durationInMillis) / 1000),
            });
          } else if (typeof rec.title === "string" && rec.kind === "playlist" && title === "Playlist Apple Music") {
            title = rec.title.trim().slice(0, 48);
          }
          for (const val of Object.values(rec)) walk(val);
        };
        walk(parsed);
        if (found.length > 0) {
          const tracks = await resolveTracksWithSoundCloudPriority(found);
          if (tracks.length > 0) {
            return {
              name: title,
              sourcePlatform: "Apple Music",
              tracks,
              requested: found.length,
              soundcloudCount: tracks.filter((t) => t.engine === "soundcloud").length,
            };
          }
        }
      } catch {
        /* ignore */
      }
    }
  }

  throw new Error(
    "Apple Music protege esa playlist desde el servidor. Prueba enlaces de álbum de Apple Music, o playlists de Spotify, YouTube Music, SoundCloud o Deezer.",
  );
}

export async function cloneExternalPlaylist(rawUrl: string): Promise<{
  name: string;
  sourcePlatform: string;
  tracks: Track[];
  requested: number;
  soundcloudCount: number;
}> {
  const detected = detectPlaylistSource(rawUrl);
  if (!detected) {
    throw new Error(
      "Enlace no compatible. Pega un enlace de Spotify, YouTube / YouTube Music, SoundCloud, Deezer o álbum de Apple Music.",
    );
  }

  switch (detected.platform) {
    case "spotify":
      return cloneSpotifyEntity(detected.kind, detected.id);
    case "youtube":
      return cloneYouTubePlaylist(detected.listId);
    case "soundcloud":
      return cloneSoundCloudSet(detected.url);
    case "deezer":
      return cloneDeezerEntity(detected.kind, detected.id, detected.url);
    case "apple":
      return cloneAppleMusicEntity(detected.kind, detected.id, detected.url);
  }
}
