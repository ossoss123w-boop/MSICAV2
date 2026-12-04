import { Play } from "lucide-react";
import { artwork, handleArtworkError } from "@/lib/media";
import { playTrack } from "@/lib/playback";
import { isNativeAudioTrack } from "@/lib/playback-logic";
import { useCurrentTrack, usePlayer } from "@/lib/player";
import type { Track, YtmCollectionItem } from "@/lib/types";

export function TrackCard({
  track,
  queue,
  variant = "card",
}: {
  track: Track;
  queue: Track[];
  variant?: "card" | "row";
}) {
  const current = useCurrentTrack();
  const active = current?.id === track.id;
  const isSc = track.id.startsWith("sc:") || isNativeAudioTrack(track);

  if (variant === "row") {
    return (
      <button
        type="button"
        className={active ? "qp-row is-active" : "qp-row"}
        onClick={() => void playTrack(track, queue)}
      >
        <img className="qp-art" src={artwork(track)} alt="" loading="lazy" onError={handleArtworkError(track)} />
        <span className="qp-meta">
          <span className="qp-title">{track.title}</span>
          <span className="qp-artist">
            {track.artist} · {track.id.startsWith("sc:") ? "SoundCloud" : "YTM"}
          </span>
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={active ? "card-tile is-active" : "card-tile"}
      onClick={() => void playTrack(track, queue)}
    >
      <div className="card-art-wrap">
        <img src={artwork(track)} alt="" loading="lazy" onError={handleArtworkError(track)} />
        <span className="card-play-badge" aria-hidden="true">
          <Play size={16} fill="currentColor" />
        </span>
      </div>
      <span className="card-title">{track.title}</span>
      <span className="card-sub">{track.artist}</span>
      <span className={isSc ? "src-pill is-sc" : "src-pill"}>
        {track.id.startsWith("sc:") ? "SoundCloud · 2º plano" : "YouTube Music"}
      </span>
    </button>
  );
}

export function CollectionCard({ item }: { item: YtmCollectionItem }) {
  const openCollection = usePlayer((state) => state.openCollection);
  const isArtist = item.kind === "artist";

  return (
    <button
      type="button"
      className="card-tile"
      onClick={() => {
        if (item.track) {
          void playTrack(item.track, [item.track]);
        } else {
          openCollection(item.id);
        }
      }}
    >
      <div className={isArtist ? "card-art-wrap is-artist" : "card-art-wrap"}>
        <img
          src={item.artworkUrl || "/pwa-512x512.png"}
          alt=""
          loading="lazy"
          onError={handleArtworkError(item.track ?? item.id)}
        />
        <span className="card-play-badge" aria-hidden="true">
          <Play size={16} fill="currentColor" />
        </span>
      </div>
      <span className="card-title">{item.title}</span>
      <span className="card-sub">{item.subtitle || (isArtist ? "Artista" : "Colección")}</span>
    </button>
  );
}
