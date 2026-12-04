export interface LyricLine {
  timeMs: number;
  endMs: number;
  text: string;
}

export interface LyricsPayload {
  source: string;
  syncKind: "line" | "plain";
  lines: LyricLine[];
}

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const lyricsCache = new Map<string, { at: number; data: LyricsPayload | null }>();

export function parseLrcTimestamp(tag: string): number | null {
  const m = tag.match(/^(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?$/);
  if (!m) return null;
  const min = Number(m[1]);
  const sec = Number(m[2]);
  const rawMs = m[3] ?? "0";
  const ms = rawMs.length === 1 ? Number(rawMs) * 100 : rawMs.length === 2 ? Number(rawMs) * 10 : Number(rawMs);
  return min * 60_000 + sec * 1000 + ms;
}

export function parseLrc(lrcText: string): LyricLine[] {
  const raw: { timeMs: number; text: string }[] = [];
  for (const line of lrcText.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d{1,3}:\d{2}(?:\.\d{1,3})?)\]/g)];
    if (!tags.length) continue;
    const cleanText = line
      .replace(/\[\d{1,3}:\d{2}(?:\.\d{1,3})?\]/g, "")
      .replace(/<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g, "")
      .replace(/\s+/g, " ")
      .trim();
    for (const t of tags) {
      const timeMs = t[1] ? parseLrcTimestamp(t[1]) : null;
      if (timeMs !== null) {
        raw.push({ timeMs, text: cleanText || "♪" });
      }
    }
  }
  raw.sort((a, b) => a.timeMs - b.timeMs);
  return raw.map((item, idx) => ({
    timeMs: item.timeMs,
    endMs: raw[idx + 1]?.timeMs ?? item.timeMs + 5000,
    text: item.text,
  }));
}

function cleanTrackTitle(title: string): string {
  return title
    .replace(/\([^)]*(?:official|audio|video|remix|slowed|reverb|8d|lyrics|letra|hd|4k|full)[^)]*\)/gi, "")
    .replace(/\[[^\]]*(?:official|audio|video|remix|slowed|reverb|8d|lyrics|letra|hd|4k|full)[^\]]*\]/gi, "")
    .replace(/\.mp3$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchLrcLib(title: string, artist: string, durationSec?: number): Promise<LyricsPayload | null> {
  const cleanedTitle = cleanTrackTitle(title);
  const cleanedArtist = artist === "SoundCloud" || artist === "YouTube Music" ? "" : artist.split(/[,&•]/)[0]?.trim() ?? "";

  const tryExact = async () => {
    if (!cleanedArtist || !cleanedTitle) return null;
    const url = new URL("https://lrclib.net/api/get");
    url.searchParams.set("track_name", cleanedTitle);
    url.searchParams.set("artist_name", cleanedArtist);
    if (durationSec && durationSec > 10) url.searchParams.set("duration", String(Math.round(durationSec)));
    const res = await fetch(url, { headers: { "user-agent": UA } });
    if (!res.ok) return null;
    return (await res.json()) as { syncedLyrics?: string; plainLyrics?: string };
  };

  const trySearch = async (q: string) => {
    const url = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;
    const res = await fetch(url, { headers: { "user-agent": UA } });
    if (!res.ok) return null;
    const list = (await res.json()) as Array<{ syncedLyrics?: string; plainLyrics?: string; duration?: number }>;
    if (!Array.isArray(list) || !list.length) return null;
    const synced = list.find((item) => Boolean(item.syncedLyrics));
    return synced ?? list[0] ?? null;
  };

  const hit =
    (await tryExact()) ??
    (await trySearch(`${cleanedTitle} ${cleanedArtist}`.trim())) ??
    (cleanedTitle !== title.trim() ? await trySearch(cleanedTitle) : null);

  if (!hit) return null;
  if (hit.syncedLyrics) {
    const lines = parseLrc(hit.syncedLyrics);
    if (lines.length) {
      return { source: "LRCLib (sincronizada)", syncKind: "line", lines };
    }
  }
  if (hit.plainLyrics) {
    const lines = hit.plainLyrics
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean)
      .map((text) => ({ timeMs: 0, endMs: 0, text }));
    if (lines.length) {
      return { source: "LRCLib", syncKind: "plain", lines };
    }
  }
  return null;
}

export async function getLyricsForTrack(params: {
  title: string;
  artist: string;
  duration?: number;
  ytPlainFetcher?: () => Promise<string | null>;
}): Promise<LyricsPayload | null> {
  const key = `${params.title.toLowerCase()}::${params.artist.toLowerCase()}`;
  const cached = lyricsCache.get(key);
  if (cached && Date.now() - cached.at < 30 * 60 * 1000) {
    return cached.data;
  }

  let data: LyricsPayload | null = null;
  try {
    data = await fetchLrcLib(params.title, params.artist, params.duration);
  } catch {
    data = null;
  }

  if (!data && params.ytPlainFetcher) {
    try {
      const plain = await params.ytPlainFetcher();
      if (plain) {
        const lines = plain
          .split(/\r?\n/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((text) => ({ timeMs: 0, endMs: 0, text }));
        if (lines.length) {
          data = { source: "YouTube Music", syncKind: "plain", lines };
        }
      }
    } catch {
      /* ignore fallback error */
    }
  }

  lyricsCache.set(key, { at: Date.now(), data });
  return data;
}
