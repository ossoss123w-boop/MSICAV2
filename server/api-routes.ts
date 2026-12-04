import express from "express";
import { Readable } from "node:stream";
import { searchCatalog } from "../src/lib/catalog.ts";
import type { SearchResponse, Track, YtmCollectionItem, YtmHomeData, YtmShelf } from "../src/lib/types.ts";
import {
  createJamRoom,
  joinJamRoom,
  leaveJamRoom,
  subscribeJamEvents,
  updateJamState,
} from "./jam.ts";
import { getLyricsForTrack } from "./lyrics.ts";
import {
  getSoundCloudHomeSections,
  isAllowedSoundCloudMediaUrl,
  resolveSoundCloudStream,
  rewriteM3u8ToProxy,
  searchSoundCloud,
  searchSoundCloudOne,
  verifyStreamToken,
} from "./soundcloud.ts";
import { extractSpotifyPlaylistId, importFullSpotifyPlaylist } from "./spotify.ts";
import { cloneExternalPlaylist } from "./playlist-cloner.ts";
import {
  fetchYouTubePlainLyrics,
  getYtmCollection,
  getYtmExplore,
  getYtmHome,
  getYtmMoodPage,
  getYtmSuggestions,
  isAllowedYouTubeMediaUrl,
  resolveVisionOsStream,
  searchYouTubeMusic,
  searchYouTubeMusicFull,
  signYtUrl,
  verifyYtUrl,
} from "./ytmusic.ts";

const searchCombinedCache = new Map<string, { at: number; body: SearchResponse }>();

async function runCombinedSearch(query: string, provider: string): Promise<SearchResponse> {
  const key = `${provider}::${query.trim().toLowerCase()}`;
  const cached = searchCombinedCache.get(key);
  if (cached && Date.now() - cached.at < 8 * 60 * 1000) {
    return cached.body;
  }

  let scTracks: Track[] = [];
  let ytmTracks: Track[] = [];
  let cards: YtmCollectionItem[] = [];

  if (provider === "soundcloud") {
    scTracks = await searchSoundCloud(query, 24);
  } else if (provider === "ytmusic") {
    const full = await searchYouTubeMusicFull(query);
    ytmTracks = full.tracks.length ? full.tracks : await searchYouTubeMusic(query, 20);
    cards = full.cards;
  } else {
    const [sc, full] = await Promise.all([
      searchSoundCloud(query, 16),
      searchYouTubeMusicFull(query),
    ]);
    scTracks = sc;
    ytmTracks = full.tracks.length ? full.tracks : await searchYouTubeMusic(query, 12);
    cards = full.cards;
  }

  const combined: Track[] = [];
  const seen = new Set<string>();
  for (const t of [...scTracks, ...ytmTracks]) {
    if (!seen.has(t.id)) {
      seen.add(t.id);
      combined.push(t);
    }
  }

  if (combined.length > 0 || cards.length > 0) {
    const source =
      scTracks.length > 0 && ytmTracks.length > 0
        ? "mixed"
        : scTracks.length > 0
          ? "soundcloud"
          : "ytmusic";
    const body: SearchResponse = { results: combined, cards, source };
    searchCombinedCache.set(key, { at: Date.now(), body });
    return body;
  }

  const local = searchCatalog(query);
  return {
    results: local,
    cards: [],
    source: "local",
    warning: local.length
      ? "Mostrando coincidencias del catálogo local."
      : "No se encontraron canciones para esa búsqueda.",
  };
}

export function createApiRouter() {
  const router = express.Router();
  router.use(express.json({ limit: "2mb" }));

  router.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  router.get("/home", async (_req, res) => {
    try {
      const sections = await getSoundCloudHomeSections();
      res.json({ sections });
    } catch {
      res.json({ sections: [] });
    }
  });

  router.get("/ytm/home", async (req, res) => {
    const params = typeof req.query.params === "string" && req.query.params.trim()
      ? req.query.params.trim().slice(0, 120)
      : undefined;

    try {
      const [ytmHome, scSections] = await Promise.all([
        getYtmHome(params).catch((): YtmHomeData => ({ chips: [], shelves: [] })),
        !params ? getSoundCloudHomeSections().catch(() => []) : Promise.resolve([]),
      ]);

      const scShelves: YtmShelf[] = scSections.slice(0, 2).map((sec) => ({
        id: `sc-${sec.id}`,
        title: sec.title.includes("SoundCloud") ? sec.title : `${sec.title} · SoundCloud 2º plano`,
        subtitle: sec.subtitle,
        kind: "carousel",
        tracks: sec.tracks,
        cards: [],
      }));

      const quickIdx = ytmHome.shelves.findIndex((s) => s.kind === "quickPicks");
      const shelves: YtmShelf[] = [...ytmHome.shelves];
      if (scShelves.length > 0) {
        shelves.splice(quickIdx >= 0 ? quickIdx + 1 : 0, 0, ...scShelves);
      }

      res.json({
        chips: ytmHome.chips,
        shelves,
      });
    } catch {
      const scSections = await getSoundCloudHomeSections().catch(() => []);
      res.json({
        chips: [],
        shelves: scSections.map((sec) => ({
          id: sec.id,
          title: sec.title,
          subtitle: sec.subtitle,
          kind: "carousel",
          tracks: sec.tracks,
          cards: [],
        })),
      });
    }
  });

  router.get("/ytm/explore", async (_req, res) => {
    try {
      const data = await getYtmExplore();
      res.json(data);
    } catch {
      res.json({ moods: [], shelves: [] });
    }
  });

  router.get("/ytm/mood", async (req, res) => {
    const params = typeof req.query.params === "string" ? req.query.params.trim().slice(0, 120) : "";
    if (!params) {
      res.status(400).json({ error: "Falta el parámetro de categoría." });
      return;
    }
    try {
      const data = await getYtmMoodPage(params);
      res.json(data);
    } catch {
      res.status(502).json({ error: "No se pudo cargar la categoría." });
    }
  });

  router.get("/ytm/collection", async (req, res) => {
    const id = typeof req.query.id === "string" ? req.query.id.trim().slice(0, 120) : "";
    if (!id) {
      res.status(400).json({ error: "ID de colección inválido." });
      return;
    }
    try {
      const data = await getYtmCollection(id);
      res.json(data);
    } catch {
      res.status(502).json({ error: "No se pudo abrir la colección." });
    }
  });

  router.get("/ytm/suggest", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 80) : "";
    if (!q) {
      res.json({ suggestions: [] });
      return;
    }
    const suggestions = await getYtmSuggestions(q);
    res.json({ suggestions });
  });

  router.get("/search", async (req, res) => {
    const rawQ = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 120) : "";
    const provider = typeof req.query.provider === "string" ? req.query.provider : "all";
    if (rawQ.length < 2) {
      res.status(400).json({ error: "Escribe al menos 2 caracteres." });
      return;
    }
    try {
      const response = await runCombinedSearch(rawQ, provider);
      res.json(response);
    } catch {
      const local = searchCatalog(rawQ);
      res.json({
        results: local,
        cards: [],
        source: "local",
        warning: "Mostrando coincidencias del catálogo local.",
      });
    }
  });

  router.get("/lyrics", async (req, res) => {
    const title = typeof req.query.title === "string" ? req.query.title.trim().slice(0, 140) : "";
    const artist = typeof req.query.artist === "string" ? req.query.artist.trim().slice(0, 140) : "";
    const videoId = typeof req.query.videoId === "string" ? req.query.videoId.trim().slice(0, 32) : "";
    const duration = typeof req.query.duration === "string" ? Number(req.query.duration) : undefined;
    if (!title) {
      res.status(400).json({ error: "Falta el título de la canción." });
      return;
    }
    try {
      const payload = await getLyricsForTrack({
        title,
        artist,
        duration: Number.isFinite(duration) ? duration : undefined,
        ytPlainFetcher:
          /^[a-zA-Z0-9_-]{11}$/.test(videoId) ? () => fetchYouTubePlainLyrics(videoId) : undefined,
      });
      res.json({ lyrics: payload });
    } catch {
      res.json({ lyrics: null });
    }
  });

  router.get("/yt/resolve/:id", async (req, res) => {
    const videoId = String(req.params.id || "").trim();
    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      res.status(400).json({ error: "Video ID inválido." });
      return;
    }
    const stream = await resolveVisionOsStream(videoId);
    if (!stream) {
      res.json({ available: false });
      return;
    }
    const sig = signYtUrl(stream.url);
    const proxyUrl = `/api/yt/media?u=${encodeURIComponent(stream.url)}&sig=${sig}`;
    res.json({
      available: true,
      mode: stream.mode,
      url: proxyUrl,
      duration: stream.duration,
      loudnessDb: stream.loudnessDb,
    });
  });

  router.get("/yt/media", async (req, res) => {
    const rawUrl = typeof req.query.u === "string" ? req.query.u : "";
    const sig = typeof req.query.sig === "string" ? req.query.sig : "";
    if (!rawUrl || !isAllowedYouTubeMediaUrl(rawUrl) || !verifyYtUrl(rawUrl, sig)) {
      res.status(403).send("Forbidden media url");
      return;
    }
    try {
      const reqHeaders: Record<string, string> = {};
      if (typeof req.headers.range === "string") {
        reqHeaders.range = req.headers.range;
      }
      const upstream = await fetch(rawUrl, { headers: reqHeaders });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send("YouTube stream unavailable");
        return;
      }
      res.status(upstream.status);
      const ct = upstream.headers.get("content-type") ?? "audio/mp4";
      res.setHeader("Content-Type", ct);
      for (const h of ["content-length", "content-range", "accept-ranges"]) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.headers.get("accept-ranges")) {
        res.setHeader("Accept-Ranges", "bytes");
      }
      res.setHeader("Cache-Control", "no-store");
      if (!upstream.body) {
        res.end();
        return;
      }
      Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
    } catch {
      res.status(502).send("YouTube media proxy error");
    }
  });

  router.get("/sc/match", async (req, res) => {
    const rawQ = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 140) : "";
    if (rawQ.length < 2) {
      res.status(400).json({ error: "Consulta inválida." });
      return;
    }
    try {
      const track = await searchSoundCloudOne(rawQ);
      res.json({ track });
    } catch {
      res.json({ track: null });
    }
  });

  router.get("/sc/stream/:id", async (req, res) => {
    const scId = Number(req.params.id);
    if (!Number.isInteger(scId) || scId <= 0) {
      res.status(400).json({ error: "ID de pista inválido." });
      return;
    }
    try {
      const resolved = await resolveSoundCloudStream(scId);
      const url =
        resolved.mode === "progressive" ? `/api/sc/prog/${scId}` : `/api/sc/hls/${scId}.m3u8`;
      res.json({ mode: resolved.mode, url });
    } catch (error) {
      res.status(502).json({
        error: error instanceof Error ? error.message : "No se pudo resolver el audio de SoundCloud.",
      });
    }
  });

  router.get("/sc/hls/:file", async (req, res) => {
    const scId = Number(String(req.params.file).replace(/\.m3u8$/i, ""));
    if (!Number.isInteger(scId) || scId <= 0) {
      res.status(400).send("Invalid track id");
      return;
    }
    try {
      let resolved = await resolveSoundCloudStream(scId);
      let upstream = await fetch(resolved.cdnUrl);
      if (upstream.status === 401 || upstream.status === 403) {
        resolved = await resolveSoundCloudStream(scId, true);
        upstream = await fetch(resolved.cdnUrl);
      }
      if (!upstream.ok) {
        res.status(502).send("SoundCloud stream unavailable");
        return;
      }
      const m3u8 = await upstream.text();
      const rewritten = rewriteM3u8ToProxy(m3u8, resolved.cdnUrl);
      res.setHeader("Content-Type", "application/vnd.apple.mpegurl; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.send(rewritten);
    } catch {
      res.status(502).send("SoundCloud HLS proxy error");
    }
  });

  router.get("/sc/prog/:id", async (req, res) => {
    const scId = Number(req.params.id);
    if (!Number.isInteger(scId) || scId <= 0) {
      res.status(400).send("Invalid track id");
      return;
    }
    try {
      let resolved = await resolveSoundCloudStream(scId);
      const headers: Record<string, string> = {};
      if (typeof req.headers.range === "string") {
        headers.range = req.headers.range;
      }
      let upstream = await fetch(resolved.cdnUrl, { headers });
      if (upstream.status === 401 || upstream.status === 403) {
        resolved = await resolveSoundCloudStream(scId, true);
        upstream = await fetch(resolved.cdnUrl, { headers });
      }
      if (!upstream.ok && upstream.status !== 206) {
        res.status(502).send("SoundCloud progressive stream unavailable");
        return;
      }
      res.status(upstream.status);
      for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (!upstream.headers.get("accept-ranges")) {
        res.setHeader("Accept-Ranges", "bytes");
      }
      if (!upstream.body) {
        res.end();
        return;
      }
      Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
    } catch {
      res.status(502).send("SoundCloud progressive proxy error");
    }
  });

  router.get("/sc/seg", async (req, res) => {
    const rawUrl = typeof req.query.u === "string" ? req.query.u : "";
    const sig = typeof req.query.sig === "string" ? req.query.sig : "";
    if (!rawUrl || !isAllowedSoundCloudMediaUrl(rawUrl) || !verifyStreamToken(rawUrl, sig)) {
      res.status(403).send("Forbidden media segment");
      return;
    }
    try {
      const reqHeaders: Record<string, string> = {};
      if (typeof req.headers.range === "string") {
        reqHeaders.range = req.headers.range;
      }
      const upstream = await fetch(rawUrl, { headers: reqHeaders });
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send("Upstream error");
        return;
      }
      res.status(upstream.status);
      const contentType = upstream.headers.get("content-type") ?? "audio/mp4";
      res.setHeader("Content-Type", contentType);
      for (const h of ["content-length", "content-range", "accept-ranges"]) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      res.setHeader("Cache-Control", "public, max-age=300");
      if (!upstream.body) {
        res.end();
        return;
      }
      Readable.fromWeb(upstream.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res);
    } catch {
      res.status(502).send("Segment proxy error");
    }
  });

  router.post("/jam/create", (req, res) => {
    const body = (req.body ?? {}) as {
      hostName?: string;
      queue?: Track[];
      index?: number;
      positionSec?: number;
      playing?: boolean;
    };
    const hostName = typeof body.hostName === "string" ? body.hostName : "Anfitrión";
    const queue = Array.isArray(body.queue) ? body.queue : [];
    const index = typeof body.index === "number" ? body.index : 0;
    const positionSec = typeof body.positionSec === "number" ? body.positionSec : 0;
    const playing = Boolean(body.playing);
    res.json(createJamRoom(hostName, queue, index, positionSec, playing));
  });

  router.post("/jam/:code/join", (req, res) => {
    const body = (req.body ?? {}) as { guestName?: string };
    const joined = joinJamRoom(req.params.code, typeof body.guestName === "string" ? body.guestName : "Invitado");
    if (!joined) {
      res.status(404).json({ error: "No existe ninguna Jam con ese código." });
      return;
    }
    res.json(joined);
  });

  router.post("/jam/:code/state", (req, res) => {
    const body = (req.body ?? {}) as {
      memberId?: string;
      queue?: Track[];
      index?: number;
      positionSec?: number;
      playing?: boolean;
      addTrack?: Track;
    };
    if (typeof body.memberId !== "string" || !body.memberId) {
      res.status(400).json({ error: "memberId requerido." });
      return;
    }
    const updated = updateJamState(req.params.code, body.memberId, body);
    if (!updated) {
      res.status(404).json({ error: "Sala no encontrada." });
      return;
    }
    res.json({ room: updated });
  });

  router.get("/jam/:code/events", (req, res) => {
    const ok = subscribeJamEvents(req.params.code, res);
    if (!ok) {
      res.status(404).json({ error: "Sala no encontrada." });
      return;
    }
    const keepAlive = setInterval(() => {
      try {
        res.write(": ping\n\n");
      } catch {
        clearInterval(keepAlive);
      }
    }, 20000);
    req.on("close", () => clearInterval(keepAlive));
  });

  router.post("/jam/:code/leave", (req, res) => {
    const body = (req.body ?? {}) as { memberId?: string };
    if (typeof body.memberId === "string" && body.memberId) {
      leaveJamRoom(req.params.code, body.memberId);
    }
    res.json({ ok: true });
  });

  router.get("/spotify", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim().slice(0, 300) : "";
    const id = extractSpotifyPlaylistId(rawUrl);
    if (!id) {
      res.status(400).json({ error: "Pega un enlace de playlist de Spotify." });
      return;
    }
    try {
      const result = await importFullSpotifyPlaylist(id);
      res.json(result);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "No se pudo importar esa playlist.",
      });
    }
  });

  const handleClonePlaylist = async (rawUrl: string, res: express.Response) => {
    const clean = rawUrl.trim().slice(0, 500);
    if (!clean) {
      res.status(400).json({ error: "Pega un enlace válido de playlist o álbum." });
      return;
    }
    try {
      const result = await cloneExternalPlaylist(clean);
      res.json(result);
    } catch (error) {
      res.status(400).json({
        error: error instanceof Error ? error.message : "No se pudo clonar esa playlist.",
      });
    }
  };

  router.get("/playlist/clone", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url : "";
    await handleClonePlaylist(rawUrl, res);
  });

  router.post("/playlist/clone", async (req, res) => {
    const body = (req.body ?? {}) as { url?: unknown };
    const rawUrl = typeof body.url === "string" ? body.url : "";
    await handleClonePlaylist(rawUrl, res);
  });

  return router;
}
