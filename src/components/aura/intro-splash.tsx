import { useEffect, useState } from "react";
import { BRAND } from "@/lib/brand";
import { usePrefs } from "@/lib/prefs";
import { Logo } from "@/components/aura/logo";

export function IntroSplash() {
  const customBrandName = usePrefs((state) => state.customBrandName);
  const motion = usePrefs((state) => state.motion);

  const [visible, setVisible] = useState(() => {
    if (typeof window === "undefined") return false;
    if (new URLSearchParams(window.location.search).has("autostart")) return false;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
    return true;
  });
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (!motion) {
      setVisible(false);
      return;
    }

    const exitTimer = window.setTimeout(() => setExiting(true), 980);
    const doneTimer = window.setTimeout(() => setVisible(false), 1400);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
    };
  }, [visible, motion]);

  if (!visible) return null;

  const brandName = customBrandName.trim() || BRAND.name;

  return (
    <div
      className={exiting ? "intro-splash is-exiting" : "intro-splash"}
      role="status"
      aria-label={`Iniciando ${brandName}`}
      onClick={() => {
        setExiting(true);
        window.setTimeout(() => setVisible(false), 260);
      }}
    >
      <div className="intro-aura" aria-hidden="true" />
      <div className="intro-core">
        <div className="intro-disc">
          <div className="intro-ring" aria-hidden="true" />
          <Logo className="intro-logo" />
        </div>
        <h1 className="intro-title">{brandName}</h1>
        <p className="intro-sub">{BRAND.tagline}</p>
        <div className="intro-bars" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
          <span />
        </div>
      </div>
    </div>
  );
}
