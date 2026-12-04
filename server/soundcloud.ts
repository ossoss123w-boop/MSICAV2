import crypto from "node:crypto";
import type { Track } from "../src/lib/types.ts";

const FALLBACK_CLIENT_ID = "EIaYzZALUWVfppZ7Y5MXb70vtNM4b2D3";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const HMAC_SECRET = crypto.randomBytes(32);

let cachedClientId: { value: string; at: number } | null = null;
const streamMetaCache = new Map<number, { at: number; mode: "progressive" | "hls"; cdnUrl: string }>();
const searchCache = new Map<string, { at: number; tracks: Track[] }>();
let homeCache: {
  at: number;
  sections: { id: string; title: string; subtitle: string; tracks: Track[] }[];
} | null = null;

type SCTranscoding = {
  url?: string;
  snipped?: boolean;
  preset?: string;
  format?: {
    protocol?: string;
    mime_type?: string;
  };
};

type SCTrackRaw = {
  id?: number;
  title?: string;
  duration?: number;
  full_duration?: number;
  artwork_url?: string | null;
  track_authorization?: string;
  user?: {
    username?: string;
    avatar_url?: string | null;
  };
  media?: {
    transcodings?: SCTranscoding[];
  };
};

export function signStreamToken(url: string): string {
  return crypto.createHmac("sha256", HMAC_SECRET).update(url).digest("hex");
}

export function verifyStreamToken(url: string, sig: string): boolean {
  if (!sig || sig.length !== 64) return false;
  const expected = signStreamToken(url);
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"));
  } catch {
    return false;
  }
}

export function isAllowedSoundCloudMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "playback.media-streaming.soundcloud.cloud" ||
      host.endsWith(".soundcloud.cloud") ||
      host.endsWith(".sndcdn.com")
    );
  } catch {
    return false;
  }
}

export async function getSoundCloudClientId(forceRefresh = false): Promise<string> {
  if (!forceRefresh && cachedClientId && Date.now() - cachedClientId.at < 6 * 60 * 60 * 1000) {
    return cachedClientId.value;
  }
  try {
    const res = await fetch("https://soundcloud.com", { headers: { "user-agent": UA } });
    if (res.ok) {
      const html = await res.text();
      const scripts = [...html.matchAll(/src="(https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
      for (const scriptUrl of scripts.slice(-8).reverse()) {
        if (!scriptUrl) continue;
        try {
          const js = await (await fetch(scriptUrl, { headers: { "user-agent": UA } })).text();
          const m = js.match(/client_id\s*[:=]\s*"([a-zA-Z0-9]{20,40})"/);
          if (m?.[1]) {
            cachedClientId = { value: m[1], at: Date.now() };
            return m[1];
          }
        } catch {
          /* try next bundle */
        }
      }
    }
  } catch {
    /* fallback below */
  }
  const fallback = cachedClientId?.value ?? FALLBACK_CLIENT_ID;
  cachedClientId = { value: fallback, at: Date.now() };
  return fallback;
}

export function pickPlayableTranscoding(transcodings: SCTranscoding[] | undefined): {
  mode: "progressive" | "hls";
  url: string;
} | null {
  if (!Array.isArray(transcodings)) return null;
  const playable = transcodings.filter(
    (t) =>
      !t.snipped &&
      typeof t.url === "string" &&
      t.url.startsWith("https://") &&
      (t.format?.protocol === "progressive" || t.format?.protocol === "hls"),
  );
  if (!playable.length) return null;

  const prog = playable.find((t) => t.format?.protocol === "progressive");
  if (prog?.url) return { mode: "progressive", url: prog.url };

  const hlsAacHigh = playable.find(
    (t) => t.format?.protocol === "hls" && t.format?.mime_type?.includes("audio/mp4") && t.preset?.includes("160"),
  );
  if (hlsAacHigh?.url) return { mode: "hls", url: hlsAacHigh.url };

  const hlsAac = playable.find((t) => t.format?.protocol === "hls" && t.format?.mime_type?.includes("audio/mp4"));
  if (hlsAac?.url) return { mode: "hls", url: hlsAac.url };

  const hlsAny = playable.find((t) => t.format?.protocol === "hls");
  if (hlsAny?.url) return { mode: "hls", url: hlsAny.url };

  return null;
}

function upgradeArtwork(raw: string | null | undefined): string | undefined {
  if (!raw || typeof raw !== "string") return undefined;
  return raw.replace(/-large(\.[a-z]+)$/i, "-t500x500$1");
}

export function mapSoundCloudTrack(raw: SCTrackRaw): Track | null {
  if (typeof raw.id !== "number" || typeof raw.title !== "string" || !raw.title.trim()) return null;
  const picked = pickPlayableTranscoding(raw.media?.transcodings);
  if (!picked) return null;
  const durMs = typeof raw.duration === "number" ? raw.duration : typeof raw.full_duration === "number" ? raw.full_duration : 0;
  const duration = Math.round(durMs / 1000);
  if (duration > 0 && (duration < 25 || duration > 1800)) return null;

  const cleanUser = raw.user?.username?.replace(/[\u200B-\u200D\uFEFF\u00A0]/g, " ").trim();
  const artist = cleanUser || "SoundCloud";
  const artworkUrl = upgradeArtwork(raw.artwork_url) ?? upgradeArtwork(raw.user?.avatar_url) ?? "/pwa-512x512.png";

  return {
    id: `sc:${raw.id}`,
    scId: raw.id,
    title: raw.title.trim(),
    artist,
    duration,
    engine: "soundcloud",
    artworkUrl,
    sourceLabel: "SoundCloud",
  };
}

async function fetchScSearchPage(query: string, limit: number, offset = 0): Promise<Track[]> {
  let clientId = await getSoundCloudClientId();
  const buildUrl = (cid: string) =>
    `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(query)}&client_id=${encodeURIComponent(cid)}&limit=${limit}&offset=${offset}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    let res = await fetch(buildUrl(clientId), {
      signal: controller.signal,
      headers: { accept: "application/json", "user-agent": UA },
    });
    if (res.status === 401 || res.status === 403) {
      clientId = await getSoundCloudClientId(true);
      res = await fetch(buildUrl(clientId), {
        signal: controller.signal,
        headers: { accept: "application/json", "user-agent": UA },
      });
    }
    if (!res.ok) return [];
    const data = (await res.json()) as { collection?: SCTrackRaw[] };
    const out: Track[] = [];
    const seen = new Set<string>();
    for (const row of data.collection ?? []) {
      const mapped = mapSoundCloudTrack(row);
      if (mapped && !seen.has(mapped.id)) {
        seen.add(mapped.id);
        out.push(mapped);
      }
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function searchSoundCloud(query: string, limit = 18): Promise<Track[]> {
  const key = `${query.trim().toLowerCase()}::${limit}`;
  const cached = searchCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
    return cached.tracks;
  }

  let tracks = await fetchScSearchPage(query, 30, 0);

  // Many major-label tracks on SC only have DRM on the top exact matches;
  // searching "<query> audio" and "<query> full" surfaces playable non-DRM streams.
  if (tracks.length < 6) {
    const [audioHits, fullHits] = await Promise.all([
      fetchScSearchPage(`${query} audio`, 25, 0),
      fetchScSearchPage(`${query} full`, 20, 0),
    ]);
    const seen = new Set(tracks.map((t) => t.id));
    for (const item of [...audioHits, ...fullHits]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        tracks.push(item);
      }
    }
  }

  const sliced = tracks.slice(0, limit);
  if (sliced.length > 0) {
    searchCache.set(key, { at: Date.now(), tracks: sliced });
  }
  return sliced;
}

export async function searchSoundCloudOne(query: string): Promise<Track | null> {
  const tracks = await searchSoundCloud(query, 5);
  return tracks[0] ?? null;
}

export async function resolveSoundCloudStream(
  scId: number,
  forceRefresh = false,
): Promise<{ mode: "progressive" | "hls"; cdnUrl: string }> {
  const cached = streamMetaCache.get(scId);
  if (!forceRefresh && cached && Date.now() - cached.at < 3 * 60 * 1000) {
    return { mode: cached.mode, cdnUrl: cached.cdnUrl };
  }

  let clientId = await getSoundCloudClientId();
  const fetchTrack = async (cid: string) =>
    fetch(`https://api-v2.soundcloud.com/tracks/${scId}?client_id=${encodeURIComponent(cid)}`, {
      headers: { accept: "application/json", "user-agent": UA },
    });

  let res = await fetchTrack(clientId);
  if (res.status === 401 || res.status === 403) {
    clientId = await getSoundCloudClientId(true);
    res = await fetchTrack(clientId);
  }
  if (!res.ok) {
    throw new Error(`SoundCloud no pudo cargar esta pista (${res.status}).`);
  }
  const raw = (await res.json()) as SCTrackRaw;
  const picked = pickPlayableTranscoding(raw.media?.transcodings);
  if (!picked) {
    throw new Error("Esta pista de SoundCloud está protegida por DRM y no permite reproducción externa.");
  }

  const authParam = raw.track_authorization ? `&track_authorization=${encodeURIComponent(raw.track_authorization)}` : "";
  const streamInfoRes = await fetch(`${picked.url}?client_id=${encodeURIComponent(clientId)}${authParam}`, {
    headers: { accept: "application/json", "user-agent": UA },
  });
  if (!streamInfoRes.ok) {
    throw new Error("No se pudo obtener la URL de audio de SoundCloud.");
  }
  const streamInfo = (await streamInfoRes.json()) as { url?: string };
  if (!streamInfo.url || !isAllowedSoundCloudMediaUrl(streamInfo.url)) {
    throw new Error("URL de stream de SoundCloud inválida.");
  }

  streamMetaCache.set(scId, { at: Date.now(), mode: picked.mode, cdnUrl: streamInfo.url });
  return { mode: picked.mode, cdnUrl: streamInfo.url };
}

export function rewriteM3u8ToProxy(m3u8Text: string, baseUrl: string): string {
  const resolveUrl = (raw: string) => {
    try {
      return new URL(raw, baseUrl).href;
    } catch {
      return raw;
    }
  };

  return m3u8Text
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return line;
      if (trimmed.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_match, rawUri: string) => {
          const abs = resolveUrl(rawUri);
          if (!isAllowedSoundCloudMediaUrl(abs)) return `URI="${rawUri}"`;
          const sig = signStreamToken(abs);
          return `URI="/api/sc/seg?u=${encodeURIComponent(abs)}&sig=${sig}"`;
        });
      }
      const abs = resolveUrl(trimmed);
      if (!isAllowedSoundCloudMediaUrl(abs)) return line;
      const sig = signStreamToken(abs);
      return `/api/sc/seg?u=${encodeURIComponent(abs)}&sig=${sig}`;
    })
    .join("\n");
}

const HOME_QUERIES = [
  {
    id: "sc-tendencias",
    title: "SoundCloud · Top 2º plano",
    subtitle: "Prioridad SoundCloud: sigue sonando al salir del navegador o bloquear la pantalla.",
    query: "feid audio",
  },
  {
    id: "sc-urbano",
    title: "SoundCloud · Urbano y Español",
    subtitle: "Bad Bunny, Quevedo, Rosalía y remixes sin cortes.",
    query: "quevedo bad bunny remix full",
  },
  {
    id: "sc-electronica",
    title: "SoundCloud · Electrónica & House",
    subtitle: "Sesiones y temas directos en streaming.",
    query: "house electronic mix",
  },
  {
    id: "sc-lofi",
    title: "SoundCloud · Lofi & Nocturno",
    subtitle: "Beats continuos ideales para escuchar con la pantalla apagada.",
    query: "lofi chill beats",
  },
];

export async function getSoundCloudHomeSections() {
  if (homeCache && Date.now() - homeCache.at < 15 * 60 * 1000) {
    return homeCache.sections;
  }
  const results = await Promise.all(
    HOME_QUERIES.map(async (q) => ({
      id: q.id,
      title: q.title,
      subtitle: q.subtitle,
      tracks: await searchSoundCloud(q.query, 12),
    })),
  );
  const nonEmpty = results.filter((s) => s.tracks.length > 0);
  if (nonEmpty.length > 0) {
    homeCache = { at: Date.now(), sections: nonEmpty };
  }
  return nonEmpty;
}
