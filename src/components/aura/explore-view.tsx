import { useEffect, useState } from "react";
import { ArrowLeft, Copy } from "lucide-react";
import { fetchYtmCollection, fetchYtmExplore, fetchYtmMood } from "@/lib/api";
import { handleArtworkError } from "@/lib/media";
import { playTrack } from "@/lib/playback";
import { usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";
import type { Track, YtmMoodGroup, YtmShelf } from "@/lib/types";
import { CollectionCard, TrackCard } from "@/components/aura/track-card";

export function ExploreView() {
  const openMood = usePlayer((state) => state.openMood);
  const remember = usePrefs((state) => state.remember);
  const [moods, setMoods] = useState<YtmMoodGroup[]>([]);
  const [shelves, setShelves] = useState<YtmShelf[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void fetchYtmExplore(controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setMoods(res.moods);
        setShelves(res.shelves);
        const list = res.shelves.flatMap((s) => s.tracks);
        if (list.length) remember(list);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [remember]);

  return (
    <div>
      <h2>Explorar</h2>
      <p className="note">Novedades, rankings globales y estados de ánimo de YouTube Music.</p>

      {loading && moods.length === 0 && shelves.length === 0 ? <p className="note">Cargando Explorar…</p> : null}

      {shelves.map((shelf) => (
        <section className="shelf-block" key={shelf.id}>
          <div className="shelf-head">
            <h3>{shelf.title}</h3>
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
      ))}

      {moods.map((group) => (
        <section className="shelf-block" key={group.title}>
          <div className="shelf-head">
            <h3>{group.title}</h3>
          </div>
          <div className="mood-grid">
            {group.moods.map((mood) => (
              <button
                key={`${group.title}-${mood.title}`}
                type="button"
                className="mood-card"
                style={{ ["--mood-color" as string]: mood.color }}
                onClick={() => openMood(mood.params)}
              >
                {mood.title}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function MoodView() {
  const params = usePlayer((state) => state.activeMoodParams);
  const goBack = usePlayer((state) => state.goBack);
  const [title, setTitle] = useState("Categoría");
  const [shelves, setShelves] = useState<YtmShelf[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!params) return;
    const controller = new AbortController();
    setLoading(true);
    void fetchYtmMood(params, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setTitle(res.title);
        setShelves(res.shelves);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [params]);

  return (
    <div>
      <button type="button" className="back-btn" onClick={goBack}>
        <ArrowLeft />
        Volver
      </button>
      <h2>{title}</h2>
      {loading ? <p className="note">Cargando listas de esta categoría…</p> : null}
      {shelves.map((shelf) => (
        <section className="shelf-block" key={shelf.id}>
          <div className="shelf-head">
            <h3>{shelf.title}</h3>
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
      ))}
    </div>
  );
}

export function CollectionView() {
  const id = usePlayer((state) => state.activeCollectionId);
  const goBack = usePlayer((state) => state.goBack);
  const setFocus = usePlayer((state) => state.setLibraryFocus);
  const setView = usePlayer((state) => state.setView);
  const remember = usePrefs((state) => state.remember);
  const importPlaylist = usePrefs((state) => state.importPlaylist);
  const [data, setData] = useState<{
    title: string;
    subtitle: string;
    artworkUrl: string;
    tracks: Track[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setLoading(true);
    void fetchYtmCollection(id, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
        if (res.tracks.length) remember(res.tracks);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [id, remember]);

  return (
    <div>
      <button type="button" className="back-btn" onClick={goBack}>
        <ArrowLeft />
        Volver
      </button>
      {loading ? <p className="note">Abriendo colección…</p> : null}
      {data ? (
        <>
          <div className="collection-hero glass">
            <img src={data.artworkUrl} alt="" onError={handleArtworkError(data.tracks[0] ?? id)} />
            <div>
              <h2>{data.title}</h2>
              <p className="note">{data.subtitle || `${data.tracks.length} canciones`}</p>
              {data.tracks[0] ? (
                <div className="row-actions" style={{ flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="solid-btn"
                    onClick={() => void playTrack(data.tracks[0] as Track, data.tracks)}
                  >
                    Reproducir todo
                  </button>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => {
                      const savedId = importPlaylist(data.title, data.tracks);
                      if (savedId) {
                        setFocus(savedId);
                        setView("playlist");
                      }
                    }}
                  >
                    <Copy size={14} style={{ display: "inline", marginRight: 6 }} />
                    Clonar a Mis Playlists
                  </button>
                </div>
              ) : null}
            </div>
          </div>

          <ul className="track-list">
            {data.tracks.map((track) => (
              <li key={track.id}>
                <TrackCard track={track} queue={data.tracks} variant="row" />
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
