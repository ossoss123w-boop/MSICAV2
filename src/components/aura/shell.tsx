import { useEffect } from "react";
import { Compass, House, Library, Search, Settings } from "lucide-react";
import { updateAudioEqSettings } from "@/lib/audio-eq";
import { ensureNativeAudio, setNativeAudioVolume } from "@/lib/native-audio";
import { installMediaSession, next, prev, togglePlay } from "@/lib/playback";
import { usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";
import { applyVolume, preloadApi } from "@/lib/youtube";
import { Backdrop } from "@/components/aura/backdrop";
import { CollectionView, ExploreView, MoodView } from "@/components/aura/explore-view";
import { HomeView } from "@/components/aura/home-view";
import { IntroSplash } from "@/components/aura/intro-splash";
import { JamView } from "@/components/aura/jam-view";
import { HistoryView, LibraryView, LikesView, PlaylistDetail, PlaylistsView } from "@/components/aura/library-view";
import { NowPlaying } from "@/components/aura/now-playing";
import { PlayerBar } from "@/components/aura/player-bar";
import { SearchView } from "@/components/aura/search-view";
import { SettingsView } from "@/components/aura/settings-view";
import { Sidebar } from "@/components/aura/sidebar";
import { TopBar } from "@/components/aura/topbar";
import { OfflineIndicator } from "@/components/pwa-controls";

const TABS = [
  { id: "home" as const, label: "Inicio", icon: House },
  { id: "explore" as const, label: "Explorar", icon: Compass },
  { id: "search" as const, label: "Buscar", icon: Search },
  { id: "library" as const, label: "Biblioteca", icon: Library },
  { id: "settings" as const, label: "Ajustes", icon: Settings },
];

export function Shell() {
  const view = usePlayer((state) => state.view);
  const setView = usePlayer((state) => state.setView);
  const drawer = usePlayer((state) => state.drawer);
  const setDrawer = usePlayer((state) => state.setDrawer);
  const sidebarCollapsed = usePrefs((state) => state.sidebarCollapsed);

  useEffect(() => {
    const apply = () => {
      const { volume, muted, motion, compact, blur, eqEnabled, eqGains, eqPreventClipping } = usePrefs.getState();
      const effective = muted ? 0 : volume;
      setNativeAudioVolume(effective);
      applyVolume(effective);
      updateAudioEqSettings(eqEnabled, eqGains, eqPreventClipping);
      const root = document.documentElement;
      root.dataset.motion = motion ? "on" : "off";
      root.dataset.compact = compact ? "on" : "off";
      root.dataset.blur = blur ? "on" : "off";
    };

    ensureNativeAudio();
    installMediaSession();
    apply();

    const kick = () => {
      void preloadApi().catch(() => undefined);
    };
    window.addEventListener("pointerdown", kick, { once: true });
    const unsub = usePrefs.subscribe(apply);

    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("input, textarea, select, button, a")) return;
      if (event.code === "Space") {
        event.preventDefault();
        void togglePlay();
      } else if (event.code === "ArrowRight" && event.shiftKey) {
        void next();
      } else if (event.code === "ArrowLeft" && event.shiftKey) {
        void prev();
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("pointerdown", kick);
      window.removeEventListener("keydown", onKey);
      unsub();
    };
  }, []);

  const shellClass = [
    "app-shell",
    drawer ? "is-drawer" : "",
    sidebarCollapsed ? "is-collapsed" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      <IntroSplash />
      <a className="skip" href="#contenido">
        Saltar al contenido
      </a>
      <Backdrop />
      <OfflineIndicator />
      <div className={shellClass}>
        <button type="button" className="drawer-scrim" aria-label="Cerrar menú" onClick={() => setDrawer(false)} />
        <Sidebar />
        <main className="main-panel" id="contenido">
          <TopBar />
          <div className="main-scroll">
            {view === "home" ? <HomeView /> : null}
            {view === "explore" ? <ExploreView /> : null}
            {view === "mood" ? <MoodView /> : null}
            {view === "collection" ? <CollectionView /> : null}
            {view === "search" ? <SearchView /> : null}
            {view === "history" ? <HistoryView /> : null}
            {view === "library" ? <LibraryView /> : null}
            {view === "likes" ? <LikesView /> : null}
            {view === "playlists" ? <PlaylistsView /> : null}
            {view === "playlist" ? <PlaylistDetail /> : null}
            {view === "jam" ? <JamView /> : null}
            {view === "settings" ? <SettingsView /> : null}
          </div>
        </main>
        <NowPlaying />
        <PlayerBar />
        <nav className="tab-bar glass" aria-label="Navegación móvil">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active =
              view === tab.id ||
              (tab.id === "library" && (view === "likes" || view === "history" || view === "playlists" || view === "playlist" || view === "jam"));
            return (
              <button
                key={tab.id}
                type="button"
                className={active ? "is-active" : undefined}
                aria-current={active ? "page" : undefined}
                onClick={() => setView(tab.id)}
              >
                <Icon />
                {tab.label}
              </button>
            );
          })}
        </nav>
      </div>
    </>
  );
}
