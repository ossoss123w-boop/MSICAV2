export const EQ_BANDS = [31.25, 62.5, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_BAND_LABELS = ["31", "62", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"] as const;
export const EQ_MAX_DB = 12;

export type EqGains = [number, number, number, number, number, number, number, number, number, number];

export const EQ_PRESETS: Array<{ id: string; name: string; gains: EqGains }> = [
  { id: "flat", name: "Plano", gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: "bass", name: "Graves", gains: [6, 5, 4, 2, 0.5, 0, 0, 0, 0, 0] },
  { id: "treble", name: "Agudos", gains: [0, 0, 0, 0, 0, 0.5, 2, 4, 5, 6] },
  { id: "vocal", name: "Vocal", gains: [-2, -2, -1, 0, 2, 3, 3, 2, 0, -1] },
  { id: "rock", name: "Rock", gains: [4, 3, 2, 0, -1, -1, 1, 2, 3, 4] },
  { id: "pop", name: "Pop", gains: [-1, 1, 2, 3, 2, 0, -1, -1, 1, 1] },
  { id: "electronic", name: "Electrónica", gains: [5, 4, 1, 0, -2, 0, 1, 2, 4, 5] },
  { id: "acoustic", name: "Acústico", gains: [3, 3, 2, 1, 1, 1, 2, 3, 2, 2] },
  { id: "classical", name: "Clásica", gains: [3, 2, 1, 0, 0, 0, -1, 1, 2, 3] },
  { id: "night", name: "Modo noche", gains: [5, 4, 2, 0, 0, 0, 0, 1, 3, 4] },
];

export function matchPresetName(gains: number[]): string {
  for (const preset of EQ_PRESETS) {
    if (preset.gains.every((g, i) => Math.abs(g - (gains[i] ?? 0)) < 0.05)) {
      return preset.name;
    }
  }
  return "Personalizado";
}

export function computeHeadroomDb(gains: number[]): number {
  const maxBoost = gains.reduce((acc, g) => Math.max(acc, g), 0);
  if (maxBoost <= 0) return 0;
  return -Math.min(EQ_MAX_DB + 1.5, maxBoost * 0.85);
}

let audioCtx: AudioContext | null = null;
let connectedEl: HTMLAudioElement | null = null;
let preGain: GainNode | null = null;
let filters: BiquadFilterNode[] = [];
let compressor: DynamicsCompressorNode | null = null;
let analyser: AnalyserNode | null = null;
let freqData: Uint8Array | null = null;
let eqActive = false;
let eqGains: EqGains = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
let eqPreventClipping = true;

export function ensureAudioEq(el: HTMLAudioElement): void {
  if (typeof window === "undefined") return;
  const AudioContextCtor =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextCtor) return;

  if (!audioCtx) {
    try {
      audioCtx = new AudioContextCtor();
    } catch {
      return;
    }
  }

  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => undefined);
  }

  if (connectedEl === el) {
    applyEqNodes();
    return;
  }

  try {
    const source = audioCtx.createMediaElementSource(el);
    preGain = audioCtx.createGain();
    filters = EQ_BANDS.map((freq) => {
      const f = audioCtx!.createBiquadFilter();
      f.type = "peaking";
      f.frequency.value = freq;
      f.Q.value = 1.0;
      f.gain.value = 0;
      return f;
    });

    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -1.5;
    compressor.knee.value = 6;
    compressor.ratio.value = 10;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.15;

    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.78;
    freqData = new Uint8Array(analyser.frequencyBinCount);

    let chain: AudioNode = source;
    chain.connect(preGain);
    chain = preGain;
    for (const f of filters) {
      chain.connect(f);
      chain = f;
    }
    chain.connect(compressor);
    compressor.connect(analyser);
    analyser.connect(audioCtx.destination);
    connectedEl = el;
    applyEqNodes();
  } catch {
    /* fallback cleanly */
  }
}

function applyEqNodes() {
  if (!audioCtx || filters.length !== EQ_BANDS.length) return;
  const now = audioCtx.currentTime;
  const headroomDb = eqActive && eqPreventClipping ? computeHeadroomDb(eqGains) : 0;
  const linearPre = Math.pow(10, headroomDb / 20);

  if (preGain) {
    preGain.gain.setTargetAtTime(linearPre, now, 0.02);
  }
  filters.forEach((filter, idx) => {
    const targetDb = eqActive ? (eqGains[idx] ?? 0) : 0;
    filter.gain.setTargetAtTime(targetDb, now, 0.02);
  });
  if (compressor) {
    compressor.ratio.setTargetAtTime(eqActive && eqPreventClipping ? 10 : 1, now, 0.02);
  }
}

export function updateAudioEqSettings(enabled: boolean, gains: number[], preventClipping: boolean) {
  eqActive = enabled;
  eqGains = EQ_BANDS.map((_, i) => {
    const v = gains[i] ?? 0;
    return Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, Number.isFinite(v) ? v : 0));
  }) as EqGains;
  eqPreventClipping = preventClipping;
  applyEqNodes();
}

export function sampleAudioEnergy(): number {
  if (!analyser || !freqData) return 0;
  analyser.getByteFrequencyData(freqData as Uint8Array<ArrayBuffer>);
  let bassSum = 0;
  const count = Math.min(18, freqData.length);
  for (let i = 0; i < count; i += 1) {
    bassSum += freqData[i] ?? 0;
  }
  return Math.min(1, bassSum / (Math.max(1, count) * 195));
}
