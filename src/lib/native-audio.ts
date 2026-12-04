import Hls from "hls.js";
import { ensureAudioEq } from "./audio-eq";

type NativeAudioHooks = {
  onPlay: () => void;
  onPause: () => void;
  onEnded: () => void;
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onError: (message: string) => void;
};

let audioEl: HTMLAudioElement | null = null;
let hlsInstance: Hls | null = null;
let loadedKey: string | null = null;
let loadSeq = 0;
let isPriming = false;
let isLoading = false;

const SILENT_WAV_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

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

function destroyHls() {
  if (hlsInstance) {
    try {
      hlsInstance.destroy();
    } catch {
      /* ignore */
    }
    hlsInstance = null;
  }
}

export function ensureNativeAudio(): HTMLAudioElement {
  if (audioEl) return audioEl;
  const el = document.createElement("audio");
  el.id = "bymonta-native-audio";
  el.crossOrigin = "anonymous";
  el.preload = "auto";
  el.setAttribute("playsinline", "true");
  el.setAttribute("webkit-playsinline", "true");
  el.style.display = "none";
  document.body.appendChild(el);

  el.addEventListener("play", () => {
    if (isPriming) return;
    ensureAudioEq(el);
    hooks.onPlay();
  });
  el.addEventListener("pause", () => {
    if (isPriming || isLoading) return;
    if (!el.ended) hooks.onPause();
  });
  el.addEventListener("ended", () => {
    if (isPriming || isLoading) return;
    hooks.onEnded();
  });
  el.addEventListener("timeupdate", () => {
    if (isPriming) return;
    hooks.onTimeUpdate(el.currentTime || 0, Number.isFinite(el.duration) ? el.duration : 0);
  });
  el.addEventListener("loadedmetadata", () => {
    if (isPriming) return;
    hooks.onTimeUpdate(el.currentTime || 0, Number.isFinite(el.duration) ? el.duration : 0);
  });
  el.addEventListener("error", () => {
    if (isPriming) return;
    if (!el.src && !hlsInstance) return;
    hooks.onError("No se pudo reproducir esta pista de audio nativo.");
  });

  audioEl = el;
  return el;
}

export function primeNativeAudio() {
  const el = ensureNativeAudio();
  ensureAudioEq(el);
  if (el.src || hlsInstance) return;
  isPriming = true;
  try {
    el.src = SILENT_WAV_URI;
    const p = el.play();
    if (p && typeof p.then === "function") {
      void p
        .then(() => {
          if (isPriming && el.src === SILENT_WAV_URI) {
            el.pause();
          }
          isPriming = false;
        })
        .catch(() => {
          isPriming = false;
        });
    } else {
      isPriming = false;
    }
  } catch {
    isPriming = false;
  }
}

export async function loadAndPlayNativeAudio(url: string, mode: "progressive" | "hls"): Promise<void> {
  const el = ensureNativeAudio();
  ensureAudioEq(el);
  isPriming = false;
  const key = `${mode}:${url}`;
  if (loadedKey === key && (el.src || hlsInstance) && el.src !== SILENT_WAV_URI) {
    await el.play();
    return;
  }

  loadSeq += 1;
  const seq = loadSeq;
  loadedKey = key;
  isLoading = true;

  destroyHls();

  const supportsNativeHls = Boolean(el.canPlayType("application/vnd.apple.mpegurl"));

  try {
    if (mode === "progressive" || (mode === "hls" && supportsNativeHls)) {
      el.src = url;
      el.load();
      await el.play();
      return;
    }

    if (Hls.isSupported()) {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let recoveredMedia = false;

        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          manifestLoadingTimeOut: 12000,
          fragLoadingTimeOut: 15000,
        });
        hlsInstance = hls;

        const finishOk = () => {
          if (settled) return;
          settled = true;
          resolve();
        };

        const finishErr = (msg: string) => {
          if (settled) return;
          settled = true;
          reject(new Error(msg));
        };

        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (seq !== loadSeq) {
            finishOk();
            return;
          }
          void el
            .play()
            .then(finishOk)
            .catch((err: unknown) => {
              finishErr(err instanceof Error ? err.message : "No se pudo iniciar la reproducción.");
            });
        });

        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (seq !== loadSeq) return;
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            hls.startLoad();
            return;
          }
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR && !recoveredMedia) {
            recoveredMedia = true;
            hls.recoverMediaError();
            return;
          }
          destroyHls();
          finishErr("Error cargando el flujo de audio.");
        });

        hls.attachMedia(el);
        hls.loadSource(url);
      });
      return;
    }

    el.src = url;
    el.load();
    await el.play();
  } finally {
    if (seq === loadSeq) {
      isLoading = false;
    }
  }
}

export async function playNativeAudio() {
  const el = ensureNativeAudio();
  ensureAudioEq(el);
  await el.play();
}

export function pauseNativeAudio() {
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
