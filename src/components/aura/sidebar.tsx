import {
  Compass,
  House,
  Library,
  ListMusic,
  MicVocal,
  PanelLeftClose,
  PanelLeftOpen,
  Radio,
  Settings,
} from "lucide-react";
import { BRAND } from "@/lib/brand";
import { usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";
import { Logo } from "@/components/aura/logo";
import { NewPlaylistButton } from "@/components/aura/playlist-dialog";

export function Sidebar() {
  const view = usePlayer((state) => state.view);
  const nowPlayingOpen = usePlayer((state) => state.nowPlayingOpen);
  const setView = usePlayer((state) => state.setView);
  const setNowPlayingOpen = usePlayer((state) => state.setNowPlayingOpen);
  const setNowPlayingTab = usePlayer((state) => state.setNowPlayingTab);
  const setFocus = usePlayer((state) => state.setLibraryFocus);
  const focus = usePlayer((state) => state.libraryFocus);
  const jam = usePlayer((state) => state.jam);

  const playlists = usePrefs((state) => state.userPlaylists);
  const customBrandName = usePrefs((state) => state.customBrandName);
  const sidebarCollapsed = usePrefs((state) => state.sidebarCollapsed);
  const setSidebarCollapsed = usePrefs((state) => state.setSidebarCollapsed);

  const brandName = customBrandName.trim() || BRAND.name;

  const navItems = [
    { id: "home" as const, label: "Inicio", icon: House },
    { id: "explore" as const, label: "Explorar", icon: Compass },
    { id: "library" as const, label: "Mi Biblioteca", icon: Library },
  ];

  return (
    <aside className="ytm-sidebar" aria-label="Menú principal">
      <div className="sidebar-top">
        <button type="button" className="brand-btn" onClick={() => setView("home")}>
          <Logo className="brand-mark" />
          <span className="brand-text">
            <strong>{brandName}</strong>
            <span>{BRAND.tagline}</span>
          </span>
        </button>
        <button
          type="button"
          className="icon-btn sidebar-collapse-btn"
          aria-label={sidebarCollapsed ? "Expandir barra lateral" : "Contraer barra lateral"}
          onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
        >
          {sidebarCollapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
        </button>
      </div>

      <nav className="sidebar-nav">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = !nowPlayingOpen && view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={active ? "nav-item is-active" : "nav-item"}
              aria-current={active ? "page" : undefined}
              onClick={() => setView(item.id)}
            >
              <Icon />
              <span className="nav-label">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          className={nowPlayingOpen ? "nav-item is-active" : "nav-item"}
          onClick={() => {
            setNowPlayingTab("lyrics");
            setNowPlayingOpen(!nowPlayingOpen);
          }}
        >
          <MicVocal />
          <span className="nav-label">Letras</span>
        </button>

        <button
          type="button"
          className={!nowPlayingOpen && view === "jam" ? "nav-item is-active" : "nav-item"}
          aria-current={!nowPlayingOpen && view === "jam" ? "page" : undefined}
          onClick={() => setView("jam")}
        >
          <Radio />
          <span className="nav-label">Jams en grupo</span>
          {jam ? <span className="nav-badge">{jam.room.members.length}</span> : null}
        </button>
      </nav>

      <div className="sidebar-divider" />

      <div className="sidebar-section-head">
        <span>Playlists</span>
        <NewPlaylistButton />
      </div>

      <div className="sidebar-playlists">
        {playlists.map((playlist) => {
          const active = !nowPlayingOpen && view === "playlist" && focus === playlist.id;
          return (
            <button
              key={playlist.id}
              type="button"
              className={active ? "sidebar-pl-btn is-active" : "sidebar-pl-btn"}
              onClick={() => {
                setFocus(playlist.id);
                setView("playlist");
              }}
            >
              <ListMusic size={15} />
              <span>{playlist.name}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className={!nowPlayingOpen && view === "settings" ? "nav-item is-active" : "nav-item"}
        aria-current={!nowPlayingOpen && view === "settings" ? "page" : undefined}
        onClick={() => setView("settings")}
      >
        <Settings />
        <span className="nav-label">Ajustes</span>
      </button>
    </aside>
  );
}
