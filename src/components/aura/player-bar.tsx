import {
  Heart,
  MicVocal,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import { artwork, formatTime, handleArtworkError } from "@/lib/media";
import {
  cycleRepeat,
  next,
  prev,
  seek,
  setVolume,
  toggleMute,
  togglePlay,
  toggleShuffle,
} from "@/lib/playback";
import { useCurrentTrack, usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";

export function PlayerBar() {
  const track = useCurrentTrack();
  const playing = usePlayer((state) => state.playing);
  const progress = usePlayer((state) => state.progress);
  const duration = usePlayer((state) => state.duration);
  const shuffle = usePlayer((state) => state.shuffle);
  const repeat = usePlayer((state) => state.repeat);
  const nowPlayingOpen = usePlayer((state) => state.nowPlayingOpen);
  const setNowPlayingOpen = usePlayer((state) => state.setNowPlayingOpen);
  const setView = usePlayer((state) => state.setView);
  const jam = usePlayer((state) => state.jam);

  const volume = usePrefs((state) => state.volume);
  const muted = usePrefs((state) => state.muted);
  const liked = usePrefs((state) => state.liked);
  const toggleLike = usePrefs((state) => state.toggleLike);

  const pct = duration > 0 ? Math.min(100, Math.max(0, (progress / duration) * 100)) : 0;
  const isLiked = track ? liked.includes(track.id) : false;

  return (
    <footer className="player-bar" aria-label="Controles de reproducción">
      <div
        className="player-hairline"
        role="slider"
        aria-label="Progreso de la canción"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration || 0)}
        aria-valuenow={Math.round(progress || 0)}
        tabIndex={0}
        onClick={(event) => {
          if (!duration) return;
          const rect = event.currentTarget.getBoundingClientRect();
          const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
          seek(ratio * duration);
        }}
      >
        <div className="player-hairline-track">
          <div className="player-hairline-fill" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="pb-left">
        <button
          type="button"
          className="pb-cover-btn"
          onClick={() => setNowPlayingOpen(!nowPlayingOpen)}
        >
          <img
            className="pb-cover"
            src={track ? artwork(track) : "/pwa-512x512.png"}
            alt=""
            onError={handleArtworkError(track)}
          />
          <span className="pb-info">
            <span className="pb-title">{track ? track.title : "Sin reproducción"}</span>
            <span className="pb-artist">
              {track
                ? `${track.artist} · ${track.id.startsWith("sc:") ? "SoundCloud 2º plano" : "YTM"}`
                : "Elige cualquier tema"}
            </span>
          </span>
        </button>
      </div>

      <div className="pb-center">
        <div className="pb-controls">
          <button
            type="button"
            className={shuffle ? "icon-btn pb-shuffle is-active" : "icon-btn pb-shuffle"}
            aria-label="Aleatorio"
            onClick={toggleShuffle}
          >
            <Shuffle />
          </button>

          <button type="button" className="icon-btn" aria-label="Anterior" disabled={!track} onClick={() => void prev()}>
            <SkipBack />
          </button>

          <button
            type="button"
            className="play-fab"
            aria-label={playing ? "Pausar" : "Reproducir"}
            disabled={!track}
            onClick={() => void togglePlay()}
          >
            {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
          </button>

          <button type="button" className="icon-btn" aria-label="Siguiente" disabled={!track} onClick={() => void next()}>
            <SkipForward />
          </button>

          <button
            type="button"
            className={repeat !== "off" ? "icon-btn pb-repeat is-active" : "icon-btn pb-repeat"}
            aria-label="Repetir"
            onClick={cycleRepeat}
          >
            {repeat === "one" ? <Repeat1 /> : <Repeat />}
          </button>
        </div>
        <span className="pb-times">
          {formatTime(progress)} / {formatTime(duration)}
        </span>
      </div>

      <div className="pb-right">
        {jam ? (
          <button type="button" className="jam-pill" onClick={() => setView("jam")}>
            <span className="jam-dot" />
            <span>Escuchando en grupo · {jam.room.code}</span>
          </button>
        ) : (
          <button type="button" className="icon-btn" aria-label="Jams en grupo" onClick={() => setView("jam")}>
            <Radio />
          </button>
        )}

        <button
          type="button"
          className={nowPlayingOpen ? "icon-btn is-active" : "icon-btn"}
          aria-label="Letras y pantalla completa"
          onClick={() => setNowPlayingOpen(!nowPlayingOpen)}
        >
          <MicVocal />
        </button>

        {track ? (
          <button
            type="button"
            className={isLiked ? "icon-btn is-active" : "icon-btn"}
            aria-label="Me gusta"
            onClick={() => toggleLike(track)}
          >
            <Heart fill={isLiked ? "currentColor" : "none"} />
          </button>
        ) : null}

        <button type="button" className="icon-btn" aria-label="Ecualizador y ajustes" onClick={() => setView("settings")}>
          <SlidersHorizontal />
        </button>

        <div className="volume-wrap">
          <button type="button" className="icon-btn" aria-label="Silenciar" onClick={toggleMute}>
            {muted || volume === 0 ? <VolumeX /> : <Volume2 />}
          </button>
          <input
            className="volume-slider"
            type="range"
            min={0}
            max={100}
            value={muted ? 0 : volume}
            aria-label="Volumen"
            onChange={(event) => setVolume(Number(event.target.value))}
          />
        </div>
      </div>
    </footer>
  );
}
