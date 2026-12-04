import type { PlayerThemeId } from "./types";

export interface ThemeMeta {
  id: PlayerThemeId;
  name: string;
  creator: string;
  blurb: string;
  accent: string;
  previewBg: string;
  previewGlow: string;
}

export const PLAYER_THEMES: ThemeMeta[] = [
  {
    id: "ytm-rs",
    name: "ytm-rs",
    creator: "ytm-rs",
    blurb: "Fondo Kawarp animado reactivo a la portada, barra glass y karaoke nítido.",
    accent: "#ff3048",
    previewBg: "#0c0a0e",
    previewGlow: "radial-gradient(circle at 25% 30%, #2a63a8 0%, #0d233a 55%, #09131e 100%)",
  },
  {
    id: "apple-music",
    name: "Apple Music",
    creator: "Better Lyrics",
    blurb: "Degradado líquido saturado de la carátula con letras flotantes luminosas.",
    accent: "#fa243c",
    previewBg: "#12101a",
    previewGlow: "radial-gradient(circle at 70% 25%, #1d57d4 0%, #6e2d25 55%, #150c12 100%)",
  },
  {
    id: "material3",
    name: "Material 3",
    creator: "adidotzip",
    blurb: "Paleta expresiva cálida (#1a1110 / #ffb4a9), tarjetería redondeada y pastillas suaves.",
    accent: "#ffb4a9",
    previewBg: "#1a1110",
    previewGlow: "radial-gradient(circle at 20% 20%, #8b4b2e 0%, #2b1917 55%, #1a1110 100%)",
  },
  {
    id: "spicy",
    name: "Spicy",
    creator: "Spicy Lyrics",
    blurb: "Atmósfera ahumada adaptable con foco luminoso intenso en la línea activa.",
    accent: "#e2e0ec",
    previewBg: "#141518",
    previewGlow: "radial-gradient(circle at 40% 25%, #5b5e66 0%, #27292e 55%, #121316 100%)",
  },
  {
    id: "spinning-record",
    name: "Spinning Record",
    creator: "Xtremerspro",
    blurb: "La portada se transforma en un vinilo gigante girando sin parar junto a las letras.",
    accent: "#f4b96a",
    previewBg: "#11120e",
    previewGlow: "radial-gradient(circle at 28% 50%, #5a4b21 0%, #252315 52%, #0e0f0c 100%)",
  },
  {
    id: "recover",
    name: "reCover",
    creator: "mukeenanyafiq",
    blurb: "Portada a pantalla completa fundiéndose lateralmente hacia el karaoke y tarjeta flotante.",
    accent: "#e6e2ee",
    previewBg: "#101114",
    previewGlow: "linear-gradient(90deg, #3c3e42 0%, #17181b 55%, #0c0d10 100%)",
  },
];

export type CoverPalette = [string, string, string, string];

const paletteCache = new Map<string, CoverPalette>();

function fallbackPaletteFromKey(seedStr: string): CoverPalette {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i += 1) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const h1 = Math.abs(h) % 360;
  const h2 = (h1 + 42) % 360;
  const h3 = (h1 + 190) % 360;
  const h4 = (h1 + 310) % 360;
  return [
    `hsl(${h1} 68% 36%)`,
    `hsl(${h2} 62% 28%)`,
    `hsl(${h3} 58% 24%)`,
    `hsl(${h4} 64% 30%)`,
  ];
}

export async function extractCoverPalette(imageUrl: string, seedKey: string): Promise<CoverPalette> {
  const cacheKey = imageUrl || seedKey;
  const cached = paletteCache.get(cacheKey);
  if (cached) return cached;

  const fallback = fallbackPaletteFromKey(seedKey || imageUrl);
  if (typeof window === "undefined" || !imageUrl || imageUrl.includes("a1.sndcdn.com")) return fallback;

  return new Promise<CoverPalette>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = window.setTimeout(() => {
      paletteCache.set(cacheKey, fallback);
      resolve(fallback);
    }, 1800);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 8;
        canvas.height = 8;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, 8, 8);
        const data = ctx.getImageData(0, 0, 8, 8).data;
        const sample = (x: number, y: number) => {
          const i = (y * 8 + x) * 4;
          const r = data[i] ?? 32;
          const g = data[i + 1] ?? 28;
          const b = data[i + 2] ?? 48;
          return `rgb(${r}, ${g}, ${b})`;
        };
        const out: CoverPalette = [sample(1, 1), sample(6, 1), sample(2, 6), sample(6, 6)];
        paletteCache.set(cacheKey, out);
        resolve(out);
      } catch {
        paletteCache.set(cacheKey, fallback);
        resolve(fallback);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      paletteCache.set(cacheKey, fallback);
      resolve(fallback);
    };

    img.src = imageUrl;
  });
}
