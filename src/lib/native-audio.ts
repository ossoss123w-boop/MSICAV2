type NativeAudioHooks = {
  onPlay: () => void;
  onPause: () => void;
  onEnded: () => void;
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onError: (message: string) => void;
};

let audioEl: HTMLAudioElement | null = null;
let loadedUrl: string | null = null;

const hooks: NativeAudioHooks = {
  onPlay: () => undefined,
  onPause: () => undefined,
  onEnded: () => undefined,
  onTimeUpdate: () => undefined,
  onError: () => undefined,
};

export function setNativeAudioHooks(next: NativeAudioHooks) {
  hooks.onPlay = next.onPlay;
  hooks.onPause = next.onPause;
  hooks.onEnded = next.onEnded;
  hooks.onTimeUpdate = next.onTimeUpdate;
  hooks.onError = next.onError;
}

export function ensureNativeAudio(): HTMLAudioElement {
  if (audioEl) return audioEl;
  const el = document.createElement("audio");
  el.id = "bymonta-native-audio";
  el.preload = "auto";
  el.setAttribute("playsinline", "true");
  el.setAttribute("webkit-playsinline", "true");
  el.crossOrigin = "anonymous";
  el.style.display = "none";
  document.body.appendChild(el);

  el.addEventListener("play", () => hooks.onPlay());
  el.addEventListener("pause", () => {
    if (!el.ended) hooks.onPause();
  });
  el.addEventListener("ended", () => hooks.onEnded());
  el.addEventListener("timeupdate", () => {
    hooks.onTimeUpdate(el.currentTime || 0, Number.isFinite(el.duration) ? el.duration : 0);
  });
  el.addEventListener("loadedmetadata", () => {
    hooks.onTimeUpdate(el.currentTime || 0, Number.isFinite(el.duration) ? el.duration : 0);
  });
  el.addEventListener("error", () => {
    hooks.onError("No se pudo reproducir esta pista de audio.");
  });

  audioEl = el;
  return el;
}

export async function loadAndPlayNativeAudio(url: string) {
  const el = ensureNativeAudio();
  if (loadedUrl !== url) {
    loadedUrl = url;
    el.src = url;
    el.load();
  }
  await el.play();
}

export async function playNativeAudio() {
  const el = ensureNativeAudio();
  await el.play();
}

export function pauseNativeAudio() {
  if (!audioEl) return;
  audioEl.pause();
}

export function stopNativeAudio() {
  if (!audioEl) return;
  audioEl.pause();
}

export function seekNativeAudio(seconds: number) {
  if (!audioEl) return;
  try {
    audioEl.currentTime = Math.max(0, seconds);
  } catch {
    /* ignore */
  }
}

export function setNativeAudioVolume(volume: number) {
  if (!audioEl) return;
  const normalized = Math.min(1, Math.max(0, volume / 100));
  audioEl.volume = normalized;
  audioEl.muted = normalized <= 0;
}

export function readNativeAudioTimes() {
  if (!audioEl) return { progress: 0, duration: 0 };
  return {
    progress: audioEl.currentTime || 0,
    duration: Number.isFinite(audioEl.duration) ? audioEl.duration : 0,
  };
}
