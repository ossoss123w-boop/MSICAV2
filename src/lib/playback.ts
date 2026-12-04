import {
  createJamApi,
  joinJamApi,
  leaveJamApi,
  matchSoundCloudApi,
  resolveSoundCloudStreamApi,
  resolveYtAudioApi,
  updateJamStateApi,
} from "./api";
import { BRAND } from "./brand";
import { CATALOG_BY_ID, TRACKS } from "./catalog";
import { sessionArtwork } from "./media";
import {
  loadAndPlayNativeAudio,
  pauseNativeAudio,
  playNativeAudio,
  primeNativeAudio,
  seekNativeAudio,
  setNativeAudioHooks,
  setNativeAudioVolume,
} from "./native-audio";
import {
  buildMediaPositionState,
  clampSeekPosition,
  computeNextIndex,
  computePrevAction,
  extractSoundCloudId,
  isNativeAudioTrack,
  shuffleQueuePreservingCurrent,
} from "./playback-logic";
import { usePlayer } from "./player";
import { usePrefs } from "./prefs";
import type { JamRoomState, Track } from "./types";
import {
  applyVolume as applyYoutubeVolume,
  ensurePlayer,
  getLoadedId,
  loadAndPlay,
  pauseVideo,
  playVideo,
  readTimes,
  seekTo,
  setPlayerHooks,
} from "./youtube";

let ticker = 0;
let sessionReady = false;
let holdPauseUntil = 0;
let activeEngine: "native" | "youtube" = "native";
let prefetchedForTrackId: string | null = null;
let loadedNativeStream: { trackId: string; mode: "progressive" | "hls"; url: string } | null = null;

let jamEventSource: EventSource | null = null;
let applyingJamSync = false;
let lastHostBroadcastAt = 0;

function currentTrack() {
  const { queue, index } = usePlayer.getState();
  return queue[index] ?? null;
}

function holdPause(ms = 1800) {
  holdPauseUntil = Math.max(holdPauseUntil, Date.now() + ms);
}

function syncBodyPlaybackState(playing: boolean, track: Track | null) {
  if (typeof document === "undefined") return;
  document.body.dataset.playing = playing ? "true" : "false";
  document.body.dataset.audioEngine = !track
    ? "idle"
    : activeEngine === "native" || isNativeAudioTrack(track)
      ? "soundcloud"
      : "youtube";
}

function syncSession(track: Track | null, playing: boolean) {
  syncBodyPlaybackState(playing, track);
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  if (!track) {
    navigator.mediaSession.playbackState = "none";
    return;
  }
  const brandName = usePrefs.getState().customBrandName.trim() || BRAND.name;
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: track.artist,
    album: brandName,
    artwork: sessionArtwork(track),
  });
  navigator.mediaSession.playbackState = playing ? "playing" : "paused";
}

function publishPosition(progress: number, duration: number) {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  const state = buildMediaPositionState(progress, duration);
  if (!state) return;
  try {
    navigator.mediaSession.setPositionState(state);
  } catch {
    /* ignore */
  }
}

function stopTicker() {
  window.clearInterval(ticker);
  ticker = 0;
}

function startYoutubeTicker() {
  stopTicker();
  ticker = window.setInterval(() => {
    if (activeEngine !== "youtube") return;
    const times = readTimes();
    const prevState = usePlayer.getState();
    const duration = times.duration || prevState.duration;
    if (Math.abs(times.progress - prevState.progress) < 0.25 && duration === prevState.duration) return;
    usePlayer.setState({ progress: times.progress, duration });
    publishPosition(times.progress, duration);
  }, 500);
}

function maybePrefetchNext(progress: number, duration: number) {
  if (!(duration > 0) || duration - progress > 15) return;
  const { queue, index } = usePlayer.getState();
  const nextTrack = queue[index + 1];
  if (!nextTrack || prefetchedForTrackId === nextTrack.id) return;
  prefetchedForTrackId = nextTrack.id;
  const scId = extractSoundCloudId(nextTrack);
  if (scId) {
    void resolveSoundCloudStreamApi(scId).catch(() => undefined);
  }
}

function notifyJamHostIfNeeded(force = false) {
  if (applyingJamSync) return;
  const { jam, queue, index, progress, playing } = usePlayer.getState();
  if (!jam || !jam.isHost) return;
  const now = Date.now();
  if (!force && now - lastHostBroadcastAt < 1400) return;
  lastHostBroadcastAt = now;
  void updateJamStateApi(jam.room.code, {
    memberId: jam.memberId,
    queue,
    index,
    positionSec: progress,
    playing,
  });
}

async function maybeUpgradeToSoundCloud(
  track: Track,
  queueIndex: number,
  forceUpgrade = false,
  skipUpgrade = false,
): Promise<Track> {
  if (skipUpgrade || extractSoundCloudId(track)) return track;
  const shouldPrefer = forceUpgrade || usePrefs.getState().preferSoundCloudBg;
  if (!shouldPrefer) return track;

  const query = `${track.title} ${track.artist}`.replace(/\s+/g, " ").trim();
  const match = await matchSoundCloudApi(query);
  if (!match) return track;

  const upgraded: Track = {
    ...match,
    title: track.title,
    artist: track.artist,
    artworkUrl: match.artworkUrl ?? track.artworkUrl,
  };

  const state = usePlayer.getState();
  if (state.queue[queueIndex]?.id === track.id) {
    const nextQueue = [...state.queue];
    nextQueue[queueIndex] = upgraded;
    usePlayer.setState({
      queue: nextQueue,
      duration: upgraded.duration || state.duration,
    });
  }
  usePrefs.getState().remember([upgraded]);
  return upgraded;
}

async function arm(rawTrack: Track, queueIndex: number, forceSoundCloud = false, skipUpgrade = false) {
  holdPause(2600);
  primeNativeAudio();
  installMediaSession();

  const track = await maybeUpgradeToSoundCloud(rawTrack, queueIndex, forceSoundCloud, skipUpgrade);
  usePrefs.getState().remember([track]);
  usePrefs.getState().pushRecent(track.id);
  syncSession(track, true);

  const { volume, muted } = usePrefs.getState();
  const scId = extractSoundCloudId(track);
  if (scId) {
    activeEngine = "native";
    stopTicker();
    pauseVideo();
    const stream = await resolveSoundCloudStreamApi(scId);
    loadedNativeStream = { trackId: track.id, mode: stream.mode, url: stream.url };
    await loadAndPlayNativeAudio(stream.url, stream.mode);
    setNativeAudioVolume(muted ? 0 : volume);
    return;
  }

  const ytResolved = await resolveYtAudioApi(track.id);
  if (ytResolved.available && ytResolved.url && ytResolved.mode) {
    try {
      const nativeTrack: Track = { ...track, engine: "yt-native" };
      const st = usePlayer.getState();
      if (st.queue[queueIndex]?.id === track.id) {
        const nextQueue = [...st.queue];
        nextQueue[queueIndex] = nativeTrack;
        usePlayer.setState({
          queue: nextQueue,
          duration: ytResolved.duration || track.duration || st.duration,
        });
      }
      activeEngine = "native";
      stopTicker();
      pauseVideo();
      loadedNativeStream = { trackId: track.id, mode: ytResolved.mode, url: ytResolved.url };
      await loadAndPlayNativeAudio(ytResolved.url, ytResolved.mode);
      setNativeAudioVolume(muted ? 0 : volume);
      syncSession(nativeTrack, true);
      return;
    } catch {
      /* fallback cleanly below */
    }
  }

  activeEngine = "youtube";
  loadedNativeStream = null;
  pauseNativeAudio();
  await ensurePlayer();
  loadAndPlay(track.id);
}

export async function playTrack(
  track: Track,
  queue?: Track[],
  options?: { dj?: boolean; forceYouTube?: boolean },
) {
  primeNativeAudio();
  const list = queue && queue.length > 0 ? queue : [track];
  const index = Math.max(0, list.findIndex((item) => item.id === track.id));
  prefetchedForTrackId = null;
  usePrefs.getState().remember(list);
  usePlayer.setState({
    queue: list,
    index,
    playing: true,
    error: null,
    progress: 0,
    duration: track.duration || 0,
    dj: options?.dj ?? false,
  });

  try {
    await arm(track, index, !options?.forceYouTube && !extractSoundCloudId(track), Boolean(options?.forceYouTube));
    notifyJamHostIfNeeded(true);
  } catch (err) {
    usePlayer.setState({
      playing: false,
      error:
        err instanceof Error && err.message
          ? err.message
          : "No se pudo iniciar la reproducción. Inténtalo de nuevo.",
    });
    syncSession(currentTrack(), false);
  }
}

export async function switchCurrentToSoundCloud() {
  const { queue, index } = usePlayer.getState();
  const track = queue[index];
  if (!track || extractSoundCloudId(track)) return;
  usePlayer.setState({ error: null, playing: true });
  try {
    await arm(track, index, true);
    const updated = currentTrack();
    if (updated && !extractSoundCloudId(updated)) {
      usePlayer.setState({
        error: "No encontramos una versión sin DRM en SoundCloud para esta canción exacta.",
      });
    }
  } catch {
    usePlayer.setState({ playing: false, error: "No se pudo cambiar a SoundCloud." });
  }
}

export async function playIndex(index: number) {
  const track = usePlayer.getState().queue[index];
  if (!track) return;
  prefetchedForTrackId = null;
  usePlayer.setState({
    index,
    playing: true,
    error: null,
    progress: 0,
    duration: track.duration || 0,
  });
  try {
    await arm(track, index);
    notifyJamHostIfNeeded(true);
  } catch (err) {
    usePlayer.setState({
      playing: false,
      error: err instanceof Error && err.message ? err.message : "No se pudo cambiar de pista.",
    });
    syncSession(currentTrack(), false);
  }
}

export async function togglePlay() {
  const track = currentTrack();
  if (!track) return;
  if (usePlayer.getState().playing) {
    if (activeEngine === "native" || isNativeAudioTrack(track)) pauseNativeAudio();
    else pauseVideo();
    stopTicker();
    usePlayer.setState({ playing: false });
    syncSession(track, false);
    notifyJamHostIfNeeded(true);
    return;
  }

  usePlayer.setState({ playing: true, error: null });
  try {
    holdPause();
    installMediaSession();
    syncSession(track, true);
    const scId = extractSoundCloudId(track);
    if (loadedNativeStream?.trackId === track.id) {
      activeEngine = "native";
      pauseVideo();
      await playNativeAudio();
    } else if (scId) {
      activeEngine = "native";
      pauseVideo();
      const stream = await resolveSoundCloudStreamApi(scId);
      loadedNativeStream = { trackId: track.id, mode: stream.mode, url: stream.url };
      await loadAndPlayNativeAudio(stream.url, stream.mode);
    } else if (track.engine === "yt-native") {
      await arm(track, usePlayer.getState().index, false, true);
    } else {
      activeEngine = "youtube";
      pauseNativeAudio();
      await ensurePlayer();
      if (getLoadedId() === track.id) playVideo();
      else loadAndPlay(track.id);
    }
    notifyJamHostIfNeeded(true);
  } catch {
    usePlayer.setState({ playing: false, error: "Pulsa reproducir otra vez para activar el audio." });
    syncSession(track, false);
  }
}

export async function next() {
  extendDjQueue();
  const { queue, index, repeat } = usePlayer.getState();
  const decision = computeNextIndex(index, queue.length, repeat);
  if (decision.action === "play") {
    await playIndex(decision.nextIndex);
    return;
  }
  stopTicker();
  pauseNativeAudio();
  pauseVideo();
  usePlayer.setState({ playing: false, progress: 0 });
  syncSession(currentTrack(), false);
  notifyJamHostIfNeeded(true);
}

export async function prev() {
  const { queue, index, progress } = usePlayer.getState();
  const decision = computePrevAction(progress, index, queue.length);
  if (decision.action === "none") return;
  if (decision.action === "restart") {
    seek(0);
    return;
  }
  await playIndex(decision.prevIndex);
}

export function seek(seconds: number) {
  const duration = usePlayer.getState().duration;
  const nextTime = clampSeekPosition(seconds, duration);
  usePlayer.setState({ progress: nextTime });
  const track = currentTrack();
  if (activeEngine === "native" || isNativeAudioTrack(track)) seekNativeAudio(nextTime);
  else seekTo(nextTime);
  publishPosition(nextTime, duration);
  notifyJamHostIfNeeded(true);
}

export function setVolume(volume: number) {
  const nextVol = Math.min(100, Math.max(0, Math.round(volume)));
  usePrefs.getState().setVolume(nextVol);
  if (nextVol > 0) usePrefs.getState().setMuted(false);
  setNativeAudioVolume(nextVol);
  applyYoutubeVolume(nextVol);
}

export function toggleMute() {
  const { muted, volume } = usePrefs.getState();
  const nextMuted = !muted;
  usePrefs.getState().setMuted(nextMuted);
  const effective = nextMuted ? 0 : volume;
  setNativeAudioVolume(effective);
  applyYoutubeVolume(effective);
}

export function toggleShuffle() {
  const { shuffle, queue, index } = usePlayer.getState();
  if (!shuffle && queue.length > 1) {
    const shuffled = shuffleQueuePreservingCurrent(queue, index);
    usePlayer.setState({
      shuffle: true,
      queue: shuffled.queue,
      index: shuffled.index,
    });
    notifyJamHostIfNeeded(true);
    return;
  }
  usePlayer.setState({ shuffle: !shuffle });
}

export function cycleRepeat() {
  const order = ["off", "all", "one"] as const;
  const { repeat } = usePlayer.getState();
  const nextMode = order[(order.indexOf(repeat) + 1) % order.length] ?? "off";
  usePlayer.setState({ repeat: nextMode });
}

function shuffleTracks(list: Track[]) {
  const copy = [...list];
  for (let cursor = copy.length - 1; cursor > 0; cursor -= 1) {
    const swap = Math.floor(Math.random() * (cursor + 1));
    const left = copy[cursor];
    const right = copy[swap];
    if (left && right) {
      copy[cursor] = right;
      copy[swap] = left;
    }
  }
  return copy;
}

function extendDjQueue() {
  const { dj, queue, index } = usePlayer.getState();
  if (!dj || queue.length - index > 3) return;
  const have = new Set(queue.map((item) => item.id));
  const { known } = usePrefs.getState();
  const scPool = Object.values(known).filter((item) => isNativeAudioTrack(item));
  const extraPool = [...scPool, ...TRACKS];
  const extra = shuffleTracks(extraPool.filter((item) => !have.has(item.id))).slice(0, 10);
  if (!extra.length) return;
  usePrefs.getState().remember(extra);
  usePlayer.setState({ queue: [...usePlayer.getState().queue, ...extra] });
}

export async function startDj(seedExtras: Track[] = []) {
  const { recents, liked, known } = usePrefs.getState();
  const seen = new Set<string>();
  const seeds: Track[] = [];
  for (const id of [...recents, ...liked]) {
    const item = known[id] ?? CATALOG_BY_ID[id];
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    seeds.push(item);
  }
  seeds.sort((a, b) => Number(isNativeAudioTrack(b)) - Number(isNativeAudioTrack(a)));

  const scExtras = seedExtras.filter((t) => isNativeAudioTrack(t));
  const combinedPool = [...scExtras, ...TRACKS].filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });

  const queue = [...seeds, ...shuffleTracks(combinedPool)].slice(0, 36);
  const first = queue[0];
  if (!first) return;
  await playTrack(first, queue, { dj: true });
}

export function stopDj() {
  usePlayer.setState({ dj: false });
}

function attachJamEvents(code: string, isHost: boolean) {
  if (jamEventSource) {
    jamEventSource.close();
    jamEventSource = null;
  }
  const es = new EventSource(`/api/jam/${encodeURIComponent(code)}/events`);
  jamEventSource = es;

  es.addEventListener("state", (ev) => {
    try {
      const room = JSON.parse((ev as MessageEvent).data) as JamRoomState;
      const curJam = usePlayer.getState().jam;
      if (!curJam || curJam.room.code !== room.code) return;
      usePlayer.getState().setJam({ ...curJam, room });

      if (isHost) {
        if (room.queue.length !== usePlayer.getState().queue.length) {
          usePlayer.setState({ queue: room.queue });
        }
        return;
      }

      applyingJamSync = true;
      void syncGuestToRoom(room).finally(() => {
        applyingJamSync = false;
      });
    } catch {
      /* ignore */
    }
  });

  es.addEventListener("closed", () => {
    es.close();
    if (jamEventSource === es) jamEventSource = null;
    usePlayer.getState().setJam(null);
  });
}

async function syncGuestToRoom(room: JamRoomState) {
  const track = room.queue[room.index];
  if (!track) return;
  const st = usePlayer.getState();
  const curTrack = st.queue[st.index];
  const needTrackChange = !curTrack || curTrack.id !== track.id || st.index !== room.index;

  usePlayer.setState({ queue: room.queue, index: room.index });

  if (needTrackChange) {
    if (room.playing) {
      await arm(track, room.index);
      usePlayer.setState({ playing: true });
    }
    if (room.positionSec > 1) {
      seek(room.positionSec);
    }
    return;
  }

  if (room.playing && !st.playing) {
    await togglePlay();
  } else if (!room.playing && st.playing) {
    await togglePlay();
  }

  if (Math.abs(st.progress - room.positionSec) > 2.0) {
    seek(room.positionSec);
  }
}

export async function startJamSession(hostName: string) {
  const { queue, index, progress, playing } = usePlayer.getState();
  const created = await createJamApi({
    hostName: hostName.trim() || "Anfitrión",
    queue,
    index,
    positionSec: progress,
    playing,
  });
  usePlayer.getState().setJam({ room: created.room, memberId: created.memberId, isHost: true });
  attachJamEvents(created.room.code, true);
  return created.room;
}

export async function joinJamSession(code: string, guestName: string) {
  const joined = await joinJamApi(code, guestName.trim() || "Invitado");
  usePlayer.getState().setJam({ room: joined.room, memberId: joined.memberId, isHost: false });
  attachJamEvents(joined.room.code, false);
  await syncGuestToRoom(joined.room);
  return joined.room;
}

export async function leaveJamSession() {
  const jam = usePlayer.getState().jam;
  if (jamEventSource) {
    jamEventSource.close();
    jamEventSource = null;
  }
  usePlayer.getState().setJam(null);
  if (jam) {
    await leaveJamApi(jam.room.code, jam.memberId);
  }
}

export async function addTrackToQueueOrJam(track: Track) {
  const st = usePlayer.getState();
  if (st.jam && !st.jam.isHost) {
    await updateJamStateApi(st.jam.room.code, { memberId: st.jam.memberId, addTrack: track });
    return;
  }
  if (!st.queue.some((item) => item.id === track.id)) {
    const nextQueue = [...st.queue];
    const insertAt = st.queue.length ? Math.min(st.queue.length, st.index + 1) : 0;
    nextQueue.splice(insertAt, 0, track);
    usePlayer.setState({ queue: nextQueue });
    notifyJamHostIfNeeded(true);
  }
}

function onEnded() {
  extendDjQueue();
  const { repeat, index, queue } = usePlayer.getState();
  if (repeat === "one") {
    const track = queue[index];
    if (!track) return;
    holdPause();
    usePlayer.setState({ playing: true, progress: 0, error: null });
    if (activeEngine === "native" || isNativeAudioTrack(track)) {
      seekNativeAudio(0);
      void playNativeAudio();
      syncSession(track, true);
    } else {
      loadAndPlay(track.id);
      syncSession(track, true);
    }
    notifyJamHostIfNeeded(true);
    return;
  }
  const decision = computeNextIndex(index, queue.length, repeat);
  if (decision.action === "play") {
    void playIndex(decision.nextIndex);
    return;
  }
  stopTicker();
  usePlayer.setState({ playing: false });
  syncSession(currentTrack(), false);
  notifyJamHostIfNeeded(true);
}

export function installMediaSession() {
  if (sessionReady || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  sessionReady = true;
  const bind = (action: MediaSessionAction, run: MediaSessionActionHandler) => {
    try {
      navigator.mediaSession.setActionHandler(action, run);
    } catch {
      /* ignore */
    }
  };
  bind("play", () => {
    if (!usePlayer.getState().playing) void togglePlay();
  });
  bind("pause", () => {
    if (usePlayer.getState().playing) void togglePlay();
  });
  bind("stop", () => {
    if (usePlayer.getState().playing) void togglePlay();
  });
  bind("previoustrack", () => void prev());
  bind("nexttrack", () => void next());
  bind("seekbackward", (details) => {
    const offset = typeof details.seekOffset === "number" ? details.seekOffset : 10;
    seek(usePlayer.getState().progress - offset);
  });
  bind("seekforward", (details) => {
    const offset = typeof details.seekOffset === "number" ? details.seekOffset : 10;
    seek(usePlayer.getState().progress + offset);
  });
  bind("seekto", (details) => {
    if (typeof details.seekTime === "number") seek(details.seekTime);
  });
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    const track = currentTrack();
    if (!usePlayer.getState().playing || !track) return;
    syncSession(track, true);
    if (activeEngine === "youtube" && !isNativeAudioTrack(track)) {
      playVideo();
    }
  });
}

setNativeAudioHooks({
  onPlay: () => {
    if (activeEngine !== "native") return;
    const track = currentTrack();
    usePlayer.setState({ playing: true, error: null });
    syncSession(track, true);
  },
  onPause: () => {
    if (activeEngine !== "native") return;
    if (Date.now() < holdPauseUntil) return;
    usePlayer.setState({ playing: false });
    syncSession(currentTrack(), false);
  },
  onEnded: () => {
    if (activeEngine !== "native") return;
    onEnded();
  },
  onTimeUpdate: (progress, duration) => {
    if (activeEngine !== "native") return;
    const prevState = usePlayer.getState();
    const resolvedDuration = duration > 0 ? duration : prevState.duration;
    maybePrefetchNext(progress, resolvedDuration);
    if (Math.abs(progress - prevState.progress) < 0.25 && resolvedDuration === prevState.duration) return;
    usePlayer.setState({ progress, duration: resolvedDuration });
    publishPosition(progress, resolvedDuration);
  },
  onError: (message) => {
    if (activeEngine !== "native") return;
    usePlayer.setState({ playing: false, error: message });
    syncSession(currentTrack(), false);
  },
});

setPlayerHooks({
  onState: (code) => {
    if (activeEngine !== "youtube") return;
    const track = currentTrack();
    if (code === 1) {
      usePlayer.setState({ playing: true, error: null });
      startYoutubeTicker();
      syncSession(track, true);
      return;
    }
    if (code === 2) {
      if (Date.now() < holdPauseUntil) return;
      stopTicker();
      usePlayer.setState({ playing: false });
      syncSession(track, false);
      return;
    }
    if (code === 0) onEnded();
  },
  onError: (code) => {
    if (activeEngine !== "youtube") return;
    stopTicker();
    usePlayer.setState({
      playing: false,
      error:
        code === 101 || code === 150
          ? "Este vídeo de YouTube Music no permite reproducirse embebido. Usa la versión de SoundCloud."
          : "No se pudo reproducir esta pista.",
    });
    syncSession(currentTrack(), false);
  },
});
