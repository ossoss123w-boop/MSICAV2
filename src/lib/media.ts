import type { SyntheticEvent } from "react";
import { formatTime, toAbsoluteArtworkUrl } from "./playback-logic";
import type { Track } from "./types";

export { formatTime };

export function artwork(
  idOrTrack: string | Track,
  quality: "hqdefault" | "mqdefault" | "default" = "hqdefault",
): string {
  if (typeof idOrTrack !== "string") {
    if (idOrTrack.artworkUrl) return idOrTrack.artworkUrl;
    if (idOrTrack.id.startsWith("sc:")) {
      return "/pwa-512x512.png";
    }
    return `https://i.ytimg.com/vi/${encodeURIComponent(idOrTrack.id)}/${quality}.jpg`;
  }
  if (idOrTrack.startsWith("sc:")) {
    return "/pwa-512x512.png";
  }
  return `https://i.ytimg.com/vi/${encodeURIComponent(idOrTrack)}/${quality}.jpg`;
}

export function handleArtworkError(trackOrId: Track | string | null | undefined) {
  return (e: SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (img.dataset.fallbackApplied === "2") return;
    const id = typeof trackOrId === "string" ? trackOrId : trackOrId?.id ?? "";
    if (!img.dataset.fallbackApplied && /^[a-zA-Z0-9_-]{11}$/.test(id)) {
      img.dataset.fallbackApplied = "1";
      img.src = `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;
      return;
    }
    img.dataset.fallbackApplied = "2";
    img.src = "/pwa-512x512.png";
  };
}

export function sessionArtwork(track: Track): MediaImage[] {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://bymonta.app";
  if (track.artworkUrl) {
    const abs = toAbsoluteArtworkUrl(track.artworkUrl, origin);
    return [
      { src: abs, sizes: "192x192", type: "image/jpeg" },
      { src: abs, sizes: "500x500", type: "image/jpeg" },
      { src: abs, sizes: "512x512", type: "image/jpeg" },
    ];
  }
  if (track.id.startsWith("sc:")) {
    return [
      { src: toAbsoluteArtworkUrl("/pwa-192x192.png", origin), sizes: "192x192", type: "image/png" },
      { src: toAbsoluteArtworkUrl("/pwa-512x512.png", origin), sizes: "512x512", type: "image/png" },
    ];
  }
  return [
    { src: artwork(track, "default"), sizes: "120x90", type: "image/jpeg" },
    { src: artwork(track, "mqdefault"), sizes: "320x180", type: "image/jpeg" },
    { src: artwork(track, "hqdefault"), sizes: "480x360", type: "image/jpeg" },
  ];
}
