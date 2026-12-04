import type {
  HomeSection,
  JamRoomState,
  LyricsPayload,
  SearchProviderFilter,
  SearchResponse,
  Track,
  YtmHomeData,
  YtmMoodGroup,
  YtmShelf,
} from "./types";

const streamUrlCache = new Map<number, { at: number; mode: "progressive" | "hls"; url: string }>();
const scMatchCache = new Map<string, Track | null>();
const ytStreamCache = new Map<string, { at: number; available: boolean; mode?: "progressive" | "hls"; url?: string; duration?: number }>();

export async function fetchHomeSections(signal?: AbortSignal): Promise<HomeSection[]> {
  const response = await fetch("/api/home", { signal });
  if (!response.ok) return [];
  const data = (await response.json()) as { sections?: HomeSection[] };
  return Array.isArray(data.sections) ? data.sections : [];
}

export async function fetchYtmHome(params?: string | null, signal?: AbortSignal): Promise<YtmHomeData> {
  const url = params ? `/api/ytm/home?params=${encodeURIComponent(params)}` : "/api/ytm/home";
  const response = await fetch(url, { signal });
  if (!response.ok) return { chips: [], shelves: [] };
  const data = (await response.json()) as Partial<YtmHomeData>;
  return {
    chips: Array.isArray(data.chips) ? data.chips : [],
    shelves: Array.isArray(data.shelves) ? data.shelves : [],
  };
}

export async function fetchYtmExplore(signal?: AbortSignal): Promise<{ moods: YtmMoodGroup[]; shelves: YtmShelf[] }> {
  const response = await fetch("/api/ytm/explore", { signal });
  if (!response.ok) return { moods: [], shelves: [] };
  const data = (await response.json()) as { moods?: YtmMoodGroup[]; shelves?: YtmShelf[] };
  return {
    moods: Array.isArray(data.moods) ? data.moods : [],
    shelves: Array.isArray(data.shelves) ? data.shelves : [],
  };
}

export async function fetchYtmMood(params: string, signal?: AbortSignal): Promise<{ title: string; shelves: YtmShelf[] }> {
  const response = await fetch(`/api/ytm/mood?params=${encodeURIComponent(params)}`, { signal });
  if (!response.ok) throw new Error("No se pudo abrir esta categoría.");
  const data = (await response.json()) as { title?: string; shelves?: YtmShelf[] };
  return {
    title: data.title ?? "Categoría",
    shelves: Array.isArray(data.shelves) ? data.shelves : [],
  };
}

export async function fetchYtmCollection(
  id: string,
  signal?: AbortSignal,
): Promise<{ id: string; title: string; subtitle: string; artworkUrl: string; tracks: Track[] }> {
  const response = await fetch(`/api/ytm/collection?id=${encodeURIComponent(id)}`, { signal });
  if (!response.ok) throw new Error("No se pudo abrir la colección.");
  const data = (await response.json()) as {
    id?: string;
    title?: string;
    subtitle?: string;
    artworkUrl?: string;
    tracks?: Track[];
  };
  return {
    id: data.id ?? id,
    title: data.title ?? "Colección",
    subtitle: data.subtitle ?? "",
    artworkUrl: data.artworkUrl ?? "/pwa-512x512.png",
    tracks: Array.isArray(data.tracks) ? data.tracks : [],
  };
}

export async function fetchYtmSuggestions(query: string, signal?: AbortSignal): Promise<string[]> {
  if (!query.trim()) return [];
  const response = await fetch(`/api/ytm/suggest?q=${encodeURIComponent(query)}`, { signal });
  if (!response.ok) return [];
  const data = (await response.json()) as { suggestions?: string[] };
  return Array.isArray(data.suggestions) ? data.suggestions : [];
}

export async function searchTracksApi(
  q: string,
  provider: SearchProviderFilter = "all",
  signal?: AbortSignal,
): Promise<SearchResponse> {
  const response = await fetch(
    `/api/search?q=${encodeURIComponent(q)}&provider=${encodeURIComponent(provider)}`,
    { signal },
  );
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? "No se pudo completar la búsqueda.");
  }
  return (await response.json()) as SearchResponse;
}

export async function fetchLyricsApi(track: Track, signal?: AbortSignal): Promise<LyricsPayload | null> {
  const params = new URLSearchParams({
    title: track.title,
    artist: track.artist,
  });
  if (!track.id.startsWith("sc:")) params.set("videoId", track.id);
  if (track.duration > 0) params.set("duration", String(Math.round(track.duration)));

  const response = await fetch(`/api/lyrics?${params.toString()}`, { signal });
  if (!response.ok) return null;
  const body = (await response.json()) as { lyrics?: LyricsPayload | null };
  return body.lyrics ?? null;
}

export async function resolveYtAudioApi(videoId: string): Promise<{
  available: boolean;
  mode?: "progressive" | "hls";
  url?: string;
  duration?: number;
}> {
  const cached = ytStreamCache.get(videoId);
  if (cached && Date.now() - cached.at < 2 * 60 * 1000) {
    return cached;
  }
  try {
    const response = await fetch(`/api/yt/resolve/${encodeURIComponent(videoId)}`);
    if (!response.ok) return { available: false };
    const body = (await response.json()) as {
      available?: boolean;
      mode?: "progressive" | "hls";
      url?: string;
      duration?: number;
    };
    const entry = {
      at: Date.now(),
      available: Boolean(body.available && body.url && body.mode),
      mode: body.mode,
      url: body.url,
      duration: body.duration,
    };
    ytStreamCache.set(videoId, entry);
    return entry;
  } catch {
    return { available: false };
  }
}

export async function resolveSoundCloudStreamApi(
  scId: number,
  forceRefresh = false,
): Promise<{ mode: "progressive" | "hls"; url: string }> {
  const cached = streamUrlCache.get(scId);
  if (!forceRefresh && cached && Date.now() - cached.at < 2 * 60 * 1000) {
    return { mode: cached.mode, url: cached.url };
  }
  const response = await fetch(`/api/sc/stream/${scId}`);
  const body = (await response.json().catch(() => ({}))) as {
    mode?: "progressive" | "hls";
    url?: string;
    error?: string;
  };
  if (!response.ok || !body.url || !body.mode) {
    throw new Error(body.error ?? "No se pudo cargar el audio de SoundCloud.");
  }
  streamUrlCache.set(scId, { at: Date.now(), mode: body.mode, url: body.url });
  return { mode: body.mode, url: body.url };
}

export async function matchSoundCloudApi(query: string): Promise<Track | null> {
  const key = query.trim().toLowerCase();
  if (scMatchCache.has(key)) {
    return scMatchCache.get(key) ?? null;
  }
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3200);
    try {
      const response = await fetch(`/api/sc/match?q=${encodeURIComponent(query)}`, {
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { track?: Track | null };
      const track = body.track ?? null;
      scMatchCache.set(key, track);
      return track;
    } finally {
      window.clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

export async function importSpotifyPlaylistApi(
  url: string,
): Promise<{ name: string; tracks: Track[]; requested: number; soundcloudCount: number }> {
  const response = await fetch(`/api/spotify?url=${encodeURIComponent(url)}`);
  const body = (await response.json().catch(() => ({}))) as {
    name?: string;
    tracks?: Track[];
    requested?: number;
    soundcloudCount?: number;
    error?: string;
  };
  if (!response.ok || !body.name || !Array.isArray(body.tracks)) {
    throw new Error(body.error ?? "No se pudo importar esa playlist.");
  }
  return {
    name: body.name,
    tracks: body.tracks,
    requested: body.requested ?? body.tracks.length,
    soundcloudCount: body.soundcloudCount ?? 0,
  };
}

export async function clonePlaylistApi(
  url: string,
): Promise<{ name: string; sourcePlatform: string; tracks: Track[]; requested: number; soundcloudCount: number }> {
  const response = await fetch("/api/playlist/clone", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });
  const body = (await response.json().catch(() => ({}))) as {
    name?: string;
    sourcePlatform?: string;
    tracks?: Track[];
    requested?: number;
    soundcloudCount?: number;
    error?: string;
  };
  if (!response.ok || !body.name || !Array.isArray(body.tracks)) {
    throw new Error(body.error ?? "No se pudo clonar esa playlist.");
  }
  return {
    name: body.name,
    sourcePlatform: body.sourcePlatform ?? "Plataforma externa",
    tracks: body.tracks,
    requested: body.requested ?? body.tracks.length,
    soundcloudCount: body.soundcloudCount ?? 0,
  };
}

export async function createJamApi(payload: {
  hostName: string;
  queue: Track[];
  index: number;
  positionSec: number;
  playing: boolean;
}): Promise<{ memberId: string; room: JamRoomState }> {
  const response = await fetch("/api/jam/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("No se pudo crear la Jam.");
  return (await response.json()) as { memberId: string; room: JamRoomState };
}

export async function joinJamApi(code: string, guestName: string): Promise<{ memberId: string; room: JamRoomState }> {
  const response = await fetch(`/api/jam/${encodeURIComponent(code)}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guestName }),
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? "No existe esa sala.");
  }
  return (await response.json()) as { memberId: string; room: JamRoomState };
}

export async function updateJamStateApi(
  code: string,
  payload: {
    memberId: string;
    queue?: Track[];
    index?: number;
    positionSec?: number;
    playing?: boolean;
    addTrack?: Track;
  },
): Promise<JamRoomState | null> {
  const response = await fetch(`/api/jam/${encodeURIComponent(code)}/state`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) return null;
  const body = (await response.json()) as { room?: JamRoomState };
  return body.room ?? null;
}

export async function leaveJamApi(code: string, memberId: string): Promise<void> {
  await fetch(`/api/jam/${encodeURIComponent(code)}/leave`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ memberId }),
  }).catch(() => undefined);
}
