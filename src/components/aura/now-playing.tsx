import { useEffect, useRef, useState } from "react";
import { ChevronDown, Heart, ListMusic, MicVocal, Radio, Sparkles } from "lucide-react";
import { fetchLyricsApi } from "@/lib/api";
import { artwork, formatTime, handleArtworkError } from "@/lib/media";
import { playIndex, seek, switchCurrentToSoundCloud } from "@/lib/playback";
import { isNativeAudioTrack } from "@/lib/playback-logic";
import { useCurrentTrack, usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";
import { PLAYER_THEMES } from "@/lib/themes";
import type { LyricsPayload } from "@/lib/types";

export function NowPlaying() {
  const open = usePlayer((state) => state.nowPlayingOpen);
  const setOpen = usePlayer((state) => state.setNowPlayingOpen);
  const tab = usePlayer((state) => state.nowPlayingTab);
  const setTab = usePlayer((state) => state.setNowPlayingTab);
  const queue = usePlayer((state) => state.queue);
  const index = usePlayer((state) => state.index);
  const playing = usePlayer((state) => state.playing);
  const progress = usePlayer((state) => state.progress);
  const jam = usePlayer((state) => state.jam);
  const setView = usePlayer((state) => state.setView);

  const playerTheme = usePrefs((state) => state.playerTheme);
  const setPlayerTheme = usePrefs((state) => state.setPlayerTheme);
  const liked = usePrefs((state) => state.liked);
  const toggleLike = usePrefs((state) => state.toggleLike);

  const track = useCurrentTrack();
  const [lyrics, setLyrics] = useState<LyricsPayload | null>(null);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!track) {
      setLyrics(null);
      return;
    }
    const controller = new AbortController();
    setLoadingLyrics(true);
    setLyrics(null);
    void fetchLyricsApi(track, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setLyrics(res);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingLyrics(false);
      });
    return () => controller.abort();
  }, [track?.id, track?.title, track?.artist]);

  const progressMs = progress * 1000;
  let activeLineIdx = -1;
  if (lyrics?.syncKind === "line" && lyrics.lines.length > 0) {
    for (let i = 0; i < lyrics.lines.length; i += 1) {
      const line = lyrics.lines[i];
      if (line && progressMs >= line.timeMs) activeLineIdx = i;
      else break;
    }
  }

  useEffect(() => {
    if (!open || tab !== "lyrics" || activeLineIdx < 0) return;
    try {
      activeLineRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch {
      /* ignore */
    }
  }, [open, tab, activeLineIdx]);

  if (!open) return null;

  const isLiked = track ? liked.includes(track.id) : false;
  const isSc = track?.id.startsWith("sc:") ?? false;
  const isNative = isNativeAudioTrack(track);

  return (
    <section
      className={`now-playing-overlay theme-${playerTheme} ${playing ? "is-playing" : "is-paused"}`}
      aria-label="Reproductor inmersivo y letras"
    >
      {track ? (
        <div className="recover-bleed" aria-hidden="true">
          <img src={artwork(track)} alt="" onError={handleArtworkError(track)} />
        </div>
      ) : null}

      <div className="np-header">
        <div className="np-theme-pills" role="group" aria-label="Tema del reproductor">
          {PLAYER_THEMES.map((item) => (
            <button
              key={item.id}
              type="button"
              className={playerTheme === item.id ? "chip-pill is-selected" : "chip-pill"}
              onClick={() => setPlayerTheme(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>

        <div className="row-actions">
          <button
            type="button"
            className={tab === "lyrics" ? "chip-pill is-selected" : "chip-pill"}
            onClick={() => setTab("lyrics")}
          >
            <MicVocal size={14} style={{ display: "inline", marginRight: 5 }} />
            Letras
          </button>
          <button
            type="button"
            className={tab === "queue" ? "chip-pill is-selected" : "chip-pill"}
            onClick={() => setTab("queue")}
          >
            <ListMusic size={14} style={{ display: "inline", marginRight: 5 }} />
            Cola ({queue.length})
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Cerrar reproductor ampliado"
            onClick={() => setOpen(false)}
          >
            <ChevronDown />
          </button>
        </div>
      </div>

      <div className="np-body">
        <div className="np-art-col">
          <div className="np-cover-frame">
            <img
              className={track && artwork(track).includes("i.ytimg.com") ? "yt-crop" : undefined}
              src={track ? artwork(track) : "/pwa-512x512.png"}
              alt={track ? track.title : "Sin canción"}
              onError={handleArtworkError(track)}
            />
            <span className="vinyl-hole" aria-hidden="true" />
          </div>

          <div className="np-meta">
            <h2>{track ? track.title : "Elige una canción"}</h2>
            <p>
              {track
                ? `${track.artist} · ${isSc ? "SoundCloud 2º plano" : isNative ? "Audio directo" : "YouTube Music"}`
                : "Reproduce cualquier tema del inicio o busca tu favorito."}
            </p>
          </div>

          {track ? (
            <div className="np-actions-row">
              <button
                type="button"
                className={isLiked ? "chip-pill is-selected" : "chip-pill"}
                onClick={() => toggleLike(track)}
              >
                <Heart size={14} style={{ display: "inline", marginRight: 6 }} />
                {isLiked ? "Te gusta" : "Me gusta"}
              </button>

              {!isSc ? (
                <button
                  type="button"
                  className="chip-pill"
                  onClick={() => void switchCurrentToSoundCloud()}
                >
                  <Sparkles size={14} style={{ display: "inline", marginRight: 6 }} />
                  Priorizar SoundCloud
                </button>
              ) : null}

              <button
                type="button"
                className="chip-pill"
                onClick={() => {
                  setOpen(false);
                  setView("jam");
                }}
              >
                <Radio size={14} style={{ display: "inline", marginRight: 6 }} />
                {jam ? `Jam ${jam.room.code}` : "Jam en grupo"}
              </button>
            </div>
          ) : null}
        </div>

        <div className="np-right-col">
          {tab === "lyrics" ? (
            <div className="lyrics-scroll">
              {!track ? (
                <p className="note">Pon una canción para ver las letras sincronizadas.</p>
              ) : loadingLyrics ? (
                <p className="note">Buscando letras sincronizadas…</p>
              ) : !lyrics || lyrics.lines.length === 0 ? (
                <p className="note">No hay letras disponibles para esta pista.</p>
              ) : (
                <>
                  <p className="note">
                    {lyrics.syncKind === "line" ? `Sincronizado · ${lyrics.source}` : `Letra · ${lyrics.source}`}
                  </p>
                  {lyrics.lines.map((line, idx) => {
                    const isActive = lyrics.syncKind === "line" && idx === activeLineIdx;
                    const isDistant =
                      lyrics.syncKind === "line" && activeLineIdx >= 0 && Math.abs(idx - activeLineIdx) > 2;
                    return (
                      <button
                        key={`${line.timeMs}-${idx}`}
                        ref={isActive ? activeLineRef : undefined}
                        type="button"
                        className={`lyric-line ${isActive ? "is-active" : ""} ${isDistant ? "is-distant" : ""}`}
                        onClick={() => {
                          if (lyrics.syncKind === "line") seek(line.timeMs / 1000);
                        }}
                      >
                        {line.text || "♪"}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          ) : (
            <div className="lyrics-scroll">
              {queue.length === 0 ? (
                <p className="note">La cola está vacía.</p>
              ) : (
                <ul className="track-list">
                  {queue.map((item, idx) => (
                    <li key={`${item.id}-${idx}`}>
                      <div className={idx === index ? "track-line glass is-active" : "track-line glass"}>
                        <button
                          type="button"
                          className="result-row"
                          onClick={() => void playIndex(idx)}
                        >
                          <img src={artwork(item)} alt="" onError={handleArtworkError(item)} />
                          <span>
                            <span className="result-title clamp-2">{item.title}</span>
                            <span className="result-artist">
                              {item.artist} {idx === index ? "· Sonando ahora" : ""}
                            </span>
                          </span>
                          <span className="result-artist">{formatTime(item.duration)}</span>
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
