import express from "express";
import { searchCatalog } from "../src/lib/catalog.ts";
import type { SearchResponse, Track } from "../src/lib/types.ts";

const INVIDIOUS = [
  "https://invidious.materialio.us",
  "https://inv.nadeko.net",
  "https://yt.chocolatemoo53.com",
];

const PIPED = [
  "https://api.piped.private.coffee",
  "https://pipedapi.leptons.xyz",
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
];

const AUDIUS_DISCOVERY = "https://discoveryprovider.audius.co";
const UA = "Mozilla/5.0 (compatible; BYMONTA/1.0)";
const PLAYLIST_RE = /(?:playlist\/|playlist:)([A-Za-z0-9]{10,})/;

const searchCache = new Map<string, { at: number; body: SearchResponse }>();
let trendingCache: { at: number; tracks: Track[] } | null = null;

function cleanTitle(raw: string) {
  return raw
    .replace(/\s*[([].*?(official|oficial|video|audio|lyric|lyrics|hd|4k|remaster|visualizer).*?[)\]]/gi, "")
    .replace(/\s*[-–|]?\s*(official\s+(music\s+)?(video|audio)|video oficial|audio oficial|lyric video)\s*$/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function splitCredit(title: string, author: string) {
  let artist = author
    .replace(/\s*-\s*Topic$/i, "")
    .replace(/VEVO$/i, "")
    .replace(/\s+Official$/i, "")
    .trim();
  let name = cleanTitle(title);
  const parts = name.split(/\s+[-–—]\s+/);
  if (parts.length >= 2) {
    const left = parts[0]?.trim() ?? "";
    const right = parts.slice(1).join(" - ").trim();
    const loose = artist.toLowerCase();
    const head = left.toLowerCase();
    if (head && loose && (loose.includes(head.slice(0, 8)) || head.includes(loose.slice(0, 8)))) {
      artist = left;
      name = right;
    }
  }
  return {
    title: name || title,
    artist: artist || "YouTube",
  };
}

async function readJson(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal,
    headers: { accept: "application/json", "user-agent": UA },
  });
  if (!response.ok) throw new Error(String(response.status));
  const type = response.headers.get("content-type") ?? "";
  if (!type.includes("json")) throw new Error("not-json");
  return response.json();
}

function take(tracks: Track[], limit = 20) {
  const seen = new Set<string>();
  const next: Track[] = [];
  for (const item of tracks) {
    if (!item.id || seen.has(item.id)) continue;
    if (item.duration > 0 && (item.duration < 30 || item.duration > 900)) continue;
    if (/#shorts/i.test(item.title)) continue;
    seen.add(item.id);
    next.push(item);
    if (next.length >= limit) break;
  }
  return next;
}

function mapAudiusRows(rows: unknown): Track[] {
  if (!Array.isArray(rows)) return [];
  const tracks: Track[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const rawId = typeof item.id === "string" ? item.id.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!rawId || !title) continue;
    const user = (item.user && typeof item.user === "object" ? item.user : {}) as Record<string, unknown>;
    const artist =
      typeof user.name === "string" && user.name.trim()
        ? user.name.trim()
        : typeof user.handle === "string"
          ? user.handle.trim()
          : "Audius";
    const duration = typeof item.duration === "number" ? item.duration : 0;
    const artwork = (item.artwork && typeof item.artwork === "object" ? item.artwork : {}) as Record<string, unknown>;
    const artworkUrl =
      (typeof artwork["480x480"] === "string" && artwork["480x480"]) ||
      (typeof artwork["150x150"] === "string" && artwork["150x150"]) ||
      undefined;

    tracks.push({
      id: `audius:${rawId}`,
      title,
      artist,
      duration,
      engine: "stream",
      streamUrl: `${AUDIUS_DISCOVERY}/v1/tracks/${encodeURIComponent(rawId)}/stream?app_name=BY_MONTA`,
      artworkUrl,
    });
  }
  return take(tracks, 16);
}

async function fetchAudiusTrending(): Promise<Track[]> {
  if (trendingCache && Date.now() - trendingCache.at < 10 * 60 * 1000) {
    return trendingCache.tracks;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const payload = (await readJson(
      `${AUDIUS_DISCOVERY}/v1/tracks/trending?limit=16&app_name=BY_MONTA`,
      controller.signal,
    )) as { data?: unknown };
    const tracks = mapAudiusRows(payload.data);
    if (tracks.length > 0) {
      trendingCache = { at: Date.now(), tracks };
    }
    return tracks;
  } catch {
    return trendingCache?.tracks ?? [];
  } finally {
    clearTimeout(timer);
  }
}

async function searchAudius(query: string): Promise<Track[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const payload = (await readJson(
      `${AUDIUS_DISCOVERY}/v1/tracks/search?query=${encodeURIComponent(query)}&limit=10&app_name=BY_MONTA`,
      controller.signal,
    )) as { data?: unknown };
    return mapAudiusRows(payload.data);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fromInvidious(base: string, query: string, signal: AbortSignal) {
  const url = `${base}/api/v1/search?q=${encodeURIComponent(query)}&type=video`;
  const data: unknown = await readJson(url, signal);
  if (!Array.isArray(data)) throw new Error("shape");
  const tracks: Track[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (item.type !== "video" || item.liveNow === true) continue;
    if (typeof item.videoId !== "string" || typeof item.title !== "string") continue;
    const author = typeof item.author === "string" ? item.author : "YouTube";
    const credit = splitCredit(item.title, author);
    const duration = typeof item.lengthSeconds === "number" ? item.lengthSeconds : 0;
    tracks.push({
      id: item.videoId,
      title: credit.title,
      artist: credit.artist,
      duration,
      engine: "youtube",
    });
  }
  return take(tracks);
}

async function fromPiped(base: string, query: string, signal: AbortSignal) {
  let lastError: unknown;
  for (const filter of ["videos", "music_songs", "all"]) {
    const url = `${base}/search?q=${encodeURIComponent(query)}&filter=${filter}`;
    try {
      const data = (await readJson(url, signal)) as { items?: unknown };
      const items = Array.isArray(data.items) ? data.items : null;
      if (!items) throw new Error("shape");
      const tracks: Track[] = [];
      for (const row of items) {
        if (!row || typeof row !== "object") continue;
        const item = row as Record<string, unknown>;
        if (item.type !== "stream" || typeof item.url !== "string" || typeof item.title !== "string") continue;
        const id = new URL(item.url, "https://piped.video").searchParams.get("v");
        if (!id) continue;
        const author = typeof item.uploaderName === "string" ? item.uploaderName : "YouTube";
        const credit = splitCredit(item.title, author);
        const duration = typeof item.duration === "number" ? item.duration : 0;
        tracks.push({
          id,
          title: credit.title,
          artist: credit.artist,
          duration,
          engine: "youtube",
        });
      }
      return take(tracks);
    } catch (error) {
      lastError = error;
      if (signal.aborted) throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("piped");
}

async function firstHit(
  bases: string[],
  query: string,
  load: (base: string, query: string, signal: AbortSignal) => Promise<Track[]>,
) {
  for (const base of bases) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const results = await load(base, query, controller.signal);
      if (results.length) return results;
    } catch {
      /* prueba la siguiente instancia */
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

async function runSearch(query: string): Promise<SearchResponse> {
  const key = query.trim().toLowerCase();
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) return cached.body;

  const [audiusTracks, invidiousTracks] = await Promise.all([
    searchAudius(query),
    firstHit(INVIDIOUS, query, fromInvidious),
  ]);

  let ytTracks = invidiousTracks;
  let ytSource: "invidious" | "piped" | null = ytTracks ? "invidious" : null;
  if (!ytTracks) {
    ytTracks = await firstHit(PIPED, query, fromPiped);
    if (ytTracks) ytSource = "piped";
  }

  const combined = take([...audiusTracks.slice(0, 6), ...(ytTracks ?? [])], 24);
  if (combined.length > 0) {
    const body: SearchResponse = {
      results: combined,
      source: audiusTracks.length && ytTracks?.length ? "mixed" : audiusTracks.length ? "audius" : ytSource ?? "local",
    };
    searchCache.set(key, { at: Date.now(), body });
    return body;
  }

  const local = searchCatalog(query);
  return {
    results: local,
    source: "local",
    warning: local.length
      ? "Las instancias públicas no respondieron. Mostrando coincidencias del catálogo."
      : "No hay resultados y las instancias públicas no respondieron.",
  };
}

async function searchOne(query: string): Promise<Track | null> {
  const local = searchCatalog(query);
  const needle = query.trim().toLowerCase();
  const exact = local.find((item) => item.title.length > 3 && needle.includes(item.title.toLowerCase()));
  if (exact) return exact;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const base = INVIDIOUS[0];
    if (base) {
      const results = await fromInvidious(base, query, controller.signal);
      const hit = results[0];
      if (hit) return hit;
    }
  } catch {
    /* se usa el catálogo */
  } finally {
    clearTimeout(timer);
  }
  return local[0] ?? null;
}

type SpotifyTrack = { title: string; artist: string };

function readSpotifyTracks(payload: unknown) {
  const entity = (
    payload as {
      props?: { pageProps?: { state?: { data?: { entity?: { name?: unknown; title?: unknown; trackList?: unknown } } } } };
    }
  )?.props?.pageProps?.state?.data?.entity;
  if (!entity || !Array.isArray(entity.trackList)) {
    throw new Error("No se pudo leer esa playlist. Si es privada, hazla pública en Spotify.");
  }
  const rawName = typeof entity.name === "string" && entity.name.trim() ? entity.name : entity.title;
  const name = (typeof rawName === "string" && rawName.trim() ? rawName : "Playlist").trim().slice(0, 40);
  const tracks: SpotifyTrack[] = [];
  for (const row of entity.trackList) {
    if (!row || typeof row !== "object") continue;
    const item = row as { title?: unknown; subtitle?: unknown };
    if (typeof item.title !== "string" || !item.title.trim()) continue;
    const artist =
      typeof item.subtitle === "string" ? (item.subtitle.replace(/\u00a0/g, " ").split(",")[0]?.trim() ?? "") : "";
    tracks.push({ title: item.title.trim(), artist });
    if (tracks.length >= 12) break;
  }
  if (!tracks.length) throw new Error("Esa playlist no tiene canciones visibles.");
  return { name, tracks };
}

async function mapSpotifyTracks(items: SpotifyTrack[]) {
  const found: Track[] = [];
  const seen = new Set<string>();
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const item = items[cursor];
      cursor += 1;
      if (!item) continue;
      const query = `${item.title} ${item.artist}`.replace(/\s+/g, " ").trim().slice(0, 100);
      const hit = await searchOne(query);
      if (hit && !seen.has(hit.id)) {
        seen.add(hit.id);
        found.push(hit);
      }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  return found;
}

export function createApiRouter() {
  const router = express.Router();

  router.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  router.get("/audius/trending", async (_req, res) => {
    const tracks = await fetchAudiusTrending();
    res.json({ tracks });
  });

  router.get("/search", async (req, res) => {
    const rawQ = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    if (rawQ.length < 2) {
      res.status(400).json({ error: "Escribe al menos 2 caracteres." });
      return;
    }
    try {
      const response = await runSearch(rawQ);
      res.json(response);
    } catch {
      const local = searchCatalog(rawQ);
      res.json({
        results: local,
        source: "local",
        warning: "Mostrando coincidencias del catálogo local.",
      });
    }
  });

  router.get("/spotify", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim().slice(0, 300) : "";
    const id = rawUrl.match(PLAYLIST_RE)?.[1];
    if (!id) {
      res.status(400).json({ error: "Pega un enlace de playlist de Spotify." });
      return;
    }
    try {
      const response = await fetch(`https://open.spotify.com/embed/playlist/${id}`, {
        headers: { accept: "text/html", "user-agent": UA },
      });
      if (!response.ok) {
        res.status(502).json({ error: "Spotify no respondió. Prueba de nuevo en un momento." });
        return;
      }
      const html = await response.text();
      const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
      if (!match?.[1]) {
        res.status(422).json({ error: "No se pudo leer esa playlist." });
        return;
      }
      const payload: unknown = JSON.parse(match[1]);
      const parsed = readSpotifyTracks(payload);
      const tracks = await mapSpotifyTracks(parsed.tracks);
      if (!tracks.length) {
        res.status(404).json({ error: "No encontré esas canciones para reproducirlas aquí." });
        return;
      }
      res.json({ name: parsed.name, tracks, requested: parsed.tracks.length });
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "No se pudo importar esa playlist.",
      });
    }
  });

  return router;
}
