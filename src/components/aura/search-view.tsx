import { useEffect, useState } from "react";
import { searchTracksApi } from "@/lib/api";
import { searchCatalog } from "@/lib/catalog";
import { artwork, formatTime, handleArtworkError } from "@/lib/media";
import { addTrackToQueueOrJam, playTrack } from "@/lib/playback";
import { isNativeAudioTrack } from "@/lib/playback-logic";
import { usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";
import type { SearchProviderFilter, Track, YtmCollectionItem } from "@/lib/types";
import { CollectionCard } from "@/components/aura/track-card";

const FILTERS: Array<{ id: SearchProviderFilter; label: string }> = [
  { id: "all", label: "Todo (SC + YTM)" },
  { id: "soundcloud", label: "Solo SoundCloud 2º plano" },
  { id: "ytmusic", label: "Solo YouTube Music" },
];

export function SearchView() {
  const query = usePlayer((state) => state.query);
  const remember = usePrefs((state) => state.remember);

  const [filter, setFilter] = useState<SearchProviderFilter>("all");
  const [results, setResults] = useState<Track[]>([]);
  const [cards, setCards] = useState<YtmCollectionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setCards([]);
      setWarning(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      setWarning(null);
      void searchTracksApi(q, filter, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setResults(res.results);
          setCards(res.cards ?? []);
          setWarning(res.warning ?? null);
          if (res.results.length) remember(res.results);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setResults(searchCatalog(q));
          setCards([]);
          setWarning("Mostrando coincidencias locales.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, filter, remember]);

  return (
    <div>
      <h2>Buscar</h2>
      <p className="note">
        Prioridad automática a SoundCloud para reproducción sin cortes en móvil, combinado con YouTube Music.
      </p>

      <div className="filter-tabs" role="tablist" aria-label="Fuente de búsqueda">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={filter === item.id ? "chip-pill is-selected" : "chip-pill"}
            onClick={() => setFilter(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {!query.trim() ? (
        <p className="note">Escribe el nombre de una canción, artista o álbum en la barra superior.</p>
      ) : null}
      {loading ? <p className="note">Buscando "{query.trim()}"…</p> : null}
      {warning ? <p className="note">{warning}</p> : null}

      {cards.length > 0 ? (
        <section className="shelf-block">
          <div className="shelf-head">
            <h3>Artistas y colecciones</h3>
          </div>
          <div className="carousel-row">
            {cards.map((item) => (
              <CollectionCard key={`${item.kind}-${item.id}`} item={item} />
            ))}
          </div>
        </section>
      ) : null}

      {results.length > 0 ? (
        <section className="shelf-block">
          <div className="shelf-head">
            <h3>Canciones ({results.length})</h3>
          </div>
          <ul className="result-list">
            {results.map((track) => {
              const isSc = track.id.startsWith("sc:") || isNativeAudioTrack(track);
              return (
                <li key={track.id}>
                  <div className="track-line glass">
                    <button
                      type="button"
                      className="result-row"
                      onClick={() => void playTrack(track, results)}
                    >
                      <img src={artwork(track)} alt="" onError={handleArtworkError(track)} />
                      <span>
                        <span className="result-title clamp-2">{track.title}</span>
                        <span className="result-artist">
                          {track.artist} · {isSc ? "SoundCloud · 2º plano" : "YouTube Music"}
                        </span>
                      </span>
                      <span className="result-artist">{formatTime(track.duration)}</span>
                    </button>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => void addTrackToQueueOrJam(track)}
                    >
                      A la cola
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : !loading && query.trim() ? (
        <p className="note">No se encontraron canciones para "{query.trim()}".</p>
      ) : null}
    </div>
  );
}
