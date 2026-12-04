import { useEffect, useState } from "react";
import { fetchHomeSections, fetchYtmHome } from "@/lib/api";
import { TRACKS } from "@/lib/catalog";
import { usePrefs } from "@/lib/prefs";
import type { Track, YtmChip, YtmShelf } from "@/lib/types";
import { CollectionCard, TrackCard } from "@/components/aura/track-card";

export function HomeView() {
  const remember = usePrefs((state) => state.remember);
  const [chips, setChips] = useState<YtmChip[]>([]);
  const [activeParams, setActiveParams] = useState<string | null>(null);
  const [shelves, setShelves] = useState<YtmShelf[]>([]);
  const [scTracks, setScTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);

    void Promise.all([
      fetchYtmHome(activeParams, controller.signal),
      activeParams ? Promise.resolve([]) : fetchHomeSections(controller.signal),
    ])
      .then(([ytm, scHome]) => {
        if (controller.signal.aborted) return;
        if (ytm.chips.length > 0 || !activeParams) setChips(ytm.chips);
        setShelves(ytm.shelves);

        const allTracks: Track[] = [];
        for (const shelf of ytm.shelves) {
          allTracks.push(...shelf.tracks);
        }

        if (!activeParams && !ytm.shelves.some((s) => s.id.startsWith("sc-"))) {
          const scList = scHome.length ? scHome.flatMap((sec) => sec.tracks) : TRACKS.slice(0, 12);
          setScTracks(scList.slice(0, 12));
          allTracks.push(...scList);
        } else {
          setScTracks([]);
        }

        if (allTracks.length) remember(allTracks);
      })
      .catch(() => {
        if (!controller.signal.aborted && !activeParams) {
          const fallbackTracks = TRACKS.slice(0, 12);
          setScTracks(fallbackTracks);
          remember(fallbackTracks);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [activeParams, remember]);

  return (
    <div>
      {chips.length > 0 ? (
        <div className="chips-row" role="tablist" aria-label="Categorías de inicio">
          <button
            type="button"
            className={activeParams === null ? "chip-pill is-selected" : "chip-pill"}
            onClick={() => setActiveParams(null)}
          >
            Todo
          </button>
          {chips.map((chip) => {
            const selected = activeParams === chip.params && chip.params !== null;
            return (
              <button
                key={chip.title}
                type="button"
                className={selected ? "chip-pill is-selected" : "chip-pill"}
                onClick={() => setActiveParams(chip.params ?? null)}
              >
                {chip.title}
              </button>
            );
          })}
        </div>
      ) : null}

      {loading && shelves.length === 0 ? (
        <p className="note">Cargando recomendaciones de YouTube Music y SoundCloud…</p>
      ) : null}

      {shelves.map((shelf) => {
        if (shelf.kind === "quickPicks" && shelf.tracks.length > 0) {
          return (
            <section className="shelf-block" key={shelf.id}>
              <div className="shelf-head">
                <h3>{shelf.title}</h3>
                {shelf.subtitle ? <span className="shelf-sub">{shelf.subtitle}</span> : null}
              </div>
              <div className="quick-picks-grid">
                {shelf.tracks.slice(0, 16).map((track) => (
                  <TrackCard key={track.id} track={track} queue={shelf.tracks} variant="row" />
                ))}
              </div>
            </section>
          );
        }

        return (
          <section className="shelf-block" key={shelf.id}>
            <div className="shelf-head">
              <h3>{shelf.title}</h3>
              {shelf.subtitle ? <span className="shelf-sub">{shelf.subtitle}</span> : null}
            </div>
            <div className="carousel-row">
              {shelf.tracks.map((track) => (
                <TrackCard key={track.id} track={track} queue={shelf.tracks} variant="card" />
              ))}
              {shelf.cards.map((item) => (
                <CollectionCard key={`${item.kind}-${item.id}`} item={item} />
              ))}
            </div>
          </section>
        );
      })}

      {scTracks.length > 0 ? (
        <section className="shelf-block">
          <div className="shelf-head">
            <h3>SoundCloud · 2º plano sin cortes</h3>
            <span className="shelf-sub">Reproducción nativa directa para móvil y pantalla apagada</span>
          </div>
          <div className="carousel-row">
            {scTracks.map((track) => (
              <TrackCard key={track.id} track={track} queue={scTracks} variant="card" />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
