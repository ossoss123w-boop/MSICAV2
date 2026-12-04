import { useEffect, useRef } from "react";
import { sampleAudioEnergy } from "@/lib/audio-eq";
import { artwork } from "@/lib/media";
import { useCurrentTrack, usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";
import { extractCoverPalette } from "@/lib/themes";

export function Backdrop() {
  const track = useCurrentTrack();
  const playing = usePlayer((s) => s.playing);
  const playerTheme = usePrefs((s) => s.playerTheme);
  const colorMode = usePrefs((s) => s.colorMode);
  const kawarpSpeed = usePrefs((s) => s.kawarpSpeed);
  const kawarpBrightness = usePrefs((s) => s.kawarpBrightness);
  const motion = usePrefs((s) => s.motion);

  const meshRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = playerTheme;
    root.dataset.mode = colorMode;
    root.dataset.motion = motion ? "on" : "off";
    root.style.setProperty("--kawarp-speed", String(motion ? kawarpSpeed : 0.01));
    root.style.setProperty("--kawarp-brightness", String(kawarpBrightness));
  }, [playerTheme, colorMode, kawarpSpeed, kawarpBrightness, motion]);

  useEffect(() => {
    const root = document.documentElement;
    if (!track) {
      root.style.setProperty("--kawarp-c1", "#2a183b");
      root.style.setProperty("--kawarp-c2", "#122848");
      root.style.setProperty("--kawarp-c3", "#3e1424");
      root.style.setProperty("--kawarp-c4", "#111828");
      return;
    }
    let cancelled = false;
    const url = artwork(track);
    void extractCoverPalette(url, `${track.title}-${track.artist}`).then(([c1, c2, c3, c4]) => {
      if (cancelled) return;
      root.style.setProperty("--kawarp-c1", c1);
      root.style.setProperty("--kawarp-c2", c2);
      root.style.setProperty("--kawarp-c3", c3);
      root.style.setProperty("--kawarp-c4", c4);
    });
    return () => {
      cancelled = true;
    };
  }, [track]);

  // Smooth ~12fps audio-reactive scale on meshRef directly (no global root reflow)
  useEffect(() => {
    const el = meshRef.current;
    if (!el) return;
    if (!playing || !motion) {
      el.style.transform = "scale(1.04)";
      return;
    }
    let smoothed = 0;
    const timer = window.setInterval(() => {
      const energy = sampleAudioEnergy();
      smoothed = smoothed * 0.7 + energy * 0.3;
      el.style.transform = `scale(${(1.04 + smoothed * 0.1).toFixed(3)})`;
    }, 85);
    return () => {
      window.clearInterval(timer);
      el.style.transform = "scale(1.04)";
    };
  }, [playing, motion]);

  return (
    <div className="kawarp-bg" aria-hidden="true">
      <div ref={meshRef} className="kawarp-mesh">
        <span className="kawarp-blob kawarp-b1" />
        <span className="kawarp-blob kawarp-b2" />
        <span className="kawarp-blob kawarp-b3" />
        <span className="kawarp-blob kawarp-b4" />
      </div>
      <div className="kawarp-scrim" />
    </div>
  );
}
