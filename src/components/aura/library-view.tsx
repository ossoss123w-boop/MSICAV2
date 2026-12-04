import { useEffect, useState } from "react";
import { ArrowLeft, Copy, Heart, History, ListMusic, Radio, Trash2 } from "lucide-react";
import { searchTracksApi } from "@/lib/api";
import { searchCatalog, tracksFrom } from "@/lib/catalog";
import { artwork, formatTime, handleArtworkError } from "@/lib/media";
import { playTrack } from "@/lib/playback";
import { isNativeAudioTrack } from "@/lib/playback-logic";
import { usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";
import type { Track } from "@/lib/types";
import { NewPlaylistButton } from "@/components/aura/playlist-dialog";

function TrackRows({
  tracks,
  onRemove,
}: {
  tracks: Track[];
  onRemove?: (track: Track) => void;
}) {
  if (!tracks.length) return <p className="note">Todavía no hay canciones aquí.</p>;
  return (
    <ul className="track-list">
      {tracks.map((track) => {
        const isSc = track.id.startsWith("sc:");
        return (
          <li key={track.id}>
            <div className="track-line glass">
              <button type="button" className="result-row bare" onClick={() => void playTrack(track, tracks)}>
                <img src={artwork(track)} alt="" onError={handleArtworkError(track)} />
                <span>
                  <span className="result-title clamp-2">{track.title}</span>
                  <span className="result-artist">
                    {track.artist} · {isSc ? "SoundCloud · 2º plano" : isNativeAudioTrack(track) ? "Audio directo" : "YouTube Music"}
                  </span>
                </span>
                <span className="result-artist">{formatTime(track.duration)}</span>
              </button>
              {onRemove ? (
                <button type="button" className="danger" aria-label={`Quitar ${track.title}`} onClick={() => onRemove(track)}>
                  <Trash2 />
                </button>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function HistoryView() {
  const recents = usePrefs((state) => state.recents);
  const known = usePrefs((state) => state.known);
  const tracks = tracksFrom(recents, known);

  return (
    <div>
      <h2>Historial</h2>
      <p className="note">Lo último que sonó en este dispositivo.</p>
      <TrackRows tracks={tracks} />
    </div>
  );
}

export function LikesView() {
  const liked = usePrefs((state) => state.liked);
  const known = usePrefs((state) => state.known);
  const toggleLike = usePrefs((state) => state.toggleLike);
  const tracks = tracksFrom(liked, known);

  return (
    <div>
      <div className="library-head">
        <div>
          <h2>Me gusta</h2>
          <p className="note">{tracks.length} canciones</p>
        </div>
        {tracks[0] ? (
          <button type="button" className="solid-btn" onClick={() => void playTrack(tracks[0] as Track, tracks)}>
            Reproducir
          </button>
        ) : null}
      </div>
      <TrackRows tracks={tracks} onRemove={(track) => toggleLike(track)} />
    </div>
  );
}

export function PlaylistsView() {
  const playlists = usePrefs((state) => state.userPlaylists);
  const known = usePrefs((state) => state.known);
  const setFocus = usePlayer((state) => state.setLibraryFocus);
  const setView = usePlayer((state) => state.setView);

  return (
    <div>
      <div className="library-head">
        <div>
          <h2>Playlists</h2>
          <p className="note">Crea listas o clona playlists enteras desde Spotify, YouTube Music, SoundCloud, Deezer o Apple Music.</p>
        </div>
        <NewPlaylistButton className="solid-btn" label="Nueva / Clonar" />
      </div>
      {playlists.length === 0 ? <p className="note">Pulsa "Nueva / Clonar" para empezar.</p> : null}
      <div className="tile-grid">
        {playlists.map((playlist) => {
          const coverId = playlist.trackIds[0];
          const cover = coverId ? known[coverId] ?? coverId : null;
          return (
            <button
              key={playlist.id}
              type="button"
              className="tile glass"
              onClick={() => {
                setFocus(playlist.id);
                setView("playlist");
              }}
            >
              {cover ? (
                <img className="tile-cover" src={artwork(cover)} alt="" onError={handleArtworkError(cover)} />
              ) : (
                <span className="tile-mark">{playlist.name.slice(0, 1)}</span>
              )}
              <span>
                <strong>{playlist.name}</strong>
                <p>{playlist.trackIds.length} canciones</p>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function PlaylistDetail() {
  const focus = usePlayer((state) => state.libraryFocus);
  const setView = usePlayer((state) => state.setView);
  const playlists = usePrefs((state) => state.userPlaylists);
  const known = usePrefs((state) => state.known);
  const duplicatePlaylist = usePrefs((state) => state.duplicatePlaylist);
  const deletePlaylist = usePrefs((state) => state.deletePlaylist);
  const removeTrack = usePrefs((state) => state.removeTrack);
  const addTrack = usePrefs((state) => state.addTrack);
  const owned = playlists.find((playlist) => playlist.id === focus) ?? null;
  const tracks = tracksFrom(owned?.trackIds ?? [], known);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Track[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "done">("idle");

  useEffect(() => {
    const q = query.trim();
    if (!owned || q.length < 2) {
      setResults([]);
      setStatus("idle");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setStatus("loading");
      searchTracksApi(q, "all", controller.signal)
        .then((response) => {
          if (controller.signal.aborted) return;
          setResults(response.results);
          setStatus("done");
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setResults(searchCatalog(q));
          setStatus("done");
        });
    }, 360);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [owned, query]);

  if (!owned) {
    return (
      <div>
        <button type="button" className="back-btn" onClick={() => setView("playlists")}>
          <ArrowLeft />
          Playlists
        </button>
        <p className="note">Esa playlist ya no está.</p>
      </div>
    );
  }

  return (
    <div>
      <button type="button" className="back-btn" onClick={() => setView("playlists")}>
        <ArrowLeft />
        Playlists
      </button>
      <div className="library-head">
        <div>
          <h2>{owned.name}</h2>
          <p className="note">{tracks.length} canciones</p>
        </div>
        <div className="row-actions">
          {tracks[0] ? (
            <button type="button" className="solid-btn" onClick={() => void playTrack(tracks[0] as Track, tracks)}>
              Reproducir
            </button>
          ) : null}
          <button
            type="button"
            className="text-btn"
            aria-label="Duplicar playlist"
            onClick={() => {
              const copyId = duplicatePlaylist(owned.id);
              if (copyId) usePlayer.getState().setLibraryFocus(copyId);
            }}
          >
            <Copy size={14} />
            Duplicar
          </button>
          <button
            type="button"
            className="danger"
            aria-label="Eliminar playlist"
            onClick={() => {
              deletePlaylist(owned.id);
              setView("playlists");
            }}
          >
            <Trash2 />
          </button>
        </div>
      </div>
      <label className="search-field glass">
        <input
          value={query}
          placeholder="Añadir canciones de SoundCloud o YouTube Music"
          aria-label="Buscar canciones para añadir"
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      {status === "loading" ? <p className="note">Buscando…</p> : null}
      {results.length > 0 ? (
        <ul className="result-list">
          {results.map((track) => {
            const saved = owned.trackIds.includes(track.id);
            const isSc = isNativeAudioTrack(track);
            return (
              <li key={track.id}>
                <div className="track-line glass">
                  <button type="button" className="result-row bare" onClick={() => void playTrack(track, results)}>
                    <img src={artwork(track)} alt="" onError={handleArtworkError(track)} />
                    <span>
                      <span className="result-title clamp-2">{track.title}</span>
                      <span className="result-artist">
                        {track.artist} · {isSc ? "SoundCloud · 2º plano" : "YouTube Music"}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="text-btn"
                    disabled={saved}
                    onClick={() => addTrack(owned.id, track)}
                  >
                    {saved ? "Añadida" : "Añadir"}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      <TrackRows tracks={tracks} onRemove={(track) => removeTrack(owned.id, track.id)} />
    </div>
  );
}

export function LibraryView() {
  const liked = usePrefs((state) => state.liked.length);
  const recents = usePrefs((state) => state.recents.length);
  const playlists = usePrefs((state) => state.userPlaylists.length);
  const jam = usePlayer((state) => state.jam);
  const setView = usePlayer((state) => state.setView);

  const cards = [
    { id: "likes" as const, label: "Me gusta", detail: `${liked} canciones`, icon: Heart },
    { id: "history" as const, label: "Historial", detail: `${recents} recientes`, icon: History },
    { id: "playlists" as const, label: "Playlists", detail: `${playlists} listas`, icon: ListMusic },
    {
      id: "jam" as const,
      label: "Jams en grupo",
      detail: jam ? `Sala ${jam.room.code}` : "Escucha sincronizada",
      icon: Radio,
    },
  ];

  return (
    <div>
      <div className="library-head">
        <div>
          <h2>Mi Biblioteca</h2>
          <p className="note">Tus playlists, me gusta e historial se guardan en este dispositivo.</p>
        </div>
        <NewPlaylistButton className="solid-btn" label="Nueva / Clonar" />
      </div>
      <div className="tile-grid">
        {cards.map((card) => (
          <button key={card.id} type="button" className="tile glass" onClick={() => setView(card.id)}>
            <span className="tile-mark" aria-hidden="true">
              <card.icon />
            </span>
            <span>
              <strong>{card.label}</strong>
              <p>{card.detail}</p>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
