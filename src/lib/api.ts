import type { SearchResponse, Track } from "./types";

export async function searchTracksApi(q: string, signal?: AbortSignal): Promise<SearchResponse> {
  const response = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? "No se pudo completar la búsqueda.");
  }
  return (await response.json()) as SearchResponse;
}

export async function fetchAudiusTrending(signal?: AbortSignal): Promise<Track[]> {
  const response = await fetch("/api/audius/trending", { signal });
  if (!response.ok) return [];
  const data = (await response.json()) as { tracks?: Track[] };
  return Array.isArray(data.tracks) ? data.tracks : [];
}

export async function importSpotifyPlaylistApi(
  url: string,
): Promise<{ name: string; tracks: Track[]; requested: number }> {
  const response = await fetch(`/api/spotify?url=${encodeURIComponent(url)}`);
  const body = (await response.json().catch(() => ({}))) as {
    name?: string;
    tracks?: Track[];
    requested?: number;
    error?: string;
  };
  if (!response.ok || !body.name || !Array.isArray(body.tracks)) {
    throw new Error(body.error ?? "No se pudo importar esa playlist.");
  }
  return {
    name: body.name,
    tracks: body.tracks,
    requested: body.requested ?? body.tracks.length,
  };
}
