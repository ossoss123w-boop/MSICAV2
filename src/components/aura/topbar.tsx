import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Menu, MicVocal, Moon, Search, Sun, X } from "lucide-react";
import { fetchYtmSuggestions } from "@/lib/api";
import { usePlayer } from "@/lib/player";
import { usePrefs } from "@/lib/prefs";
import { PWAInstallButton } from "@/components/pwa-controls";

export function TopBar() {
  const past = usePlayer((state) => state.past);
  const future = usePlayer((state) => state.future);
  const goBack = usePlayer((state) => state.goBack);
  const goForward = usePlayer((state) => state.goForward);
  const drawer = usePlayer((state) => state.drawer);
  const setDrawer = usePlayer((state) => state.setDrawer);
  const query = usePlayer((state) => state.query);
  const setQuery = usePlayer((state) => state.setQuery);
  const setView = usePlayer((state) => state.setView);
  const nowPlayingOpen = usePlayer((state) => state.nowPlayingOpen);
  const setNowPlayingOpen = usePlayer((state) => state.setNowPlayingOpen);

  const colorMode = usePrefs((state) => state.colorMode);
  const toggleColorMode = usePrefs((state) => state.toggleColorMode);

  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (!focused || trimmed.length < 2) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetchYtmSuggestions(trimmed, controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) setSuggestions(items.slice(0, 6));
        })
        .catch(() => undefined);
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, focused]);

  return (
    <header className="topbar">
      <button
        type="button"
        className="icon-btn mobile-menu-btn"
        aria-label="Abrir menú"
        onClick={() => setDrawer(!drawer)}
      >
        <Menu />
      </button>

      <div className="topbar-nav">
        <button
          type="button"
          className="icon-btn"
          aria-label="Atrás"
          disabled={past.length === 0}
          onClick={goBack}
        >
          <ChevronLeft />
        </button>
        <button
          type="button"
          className="icon-btn"
          aria-label="Adelante"
          disabled={future.length === 0}
          onClick={goForward}
        >
          <ChevronRight />
        </button>
      </div>

      <div className="topbar-search-wrap">
        <label className="topbar-search">
          <Search />
          <input
            type="search"
            value={query}
            placeholder="Buscar canciones, artistas, álbumes o letras…"
            aria-label="Buscar canciones, artistas o álbumes"
            onFocus={() => setFocused(true)}
            onBlur={() => window.setTimeout(() => setFocused(false), 160)}
            onChange={(event) => {
              const val = event.target.value;
              setQuery(val);
              if (val.trim().length >= 1) setView("search");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && query.trim()) {
                setFocused(false);
                setView("search");
              }
            }}
          />
          {query ? (
            <button
              type="button"
              className="icon-btn"
              aria-label="Limpiar búsqueda"
              onClick={() => setQuery("")}
            >
              <X />
            </button>
          ) : null}
        </label>

        {focused && suggestions.length > 0 ? (
          <div className="suggest-menu" role="listbox" aria-label="Sugerencias">
            {suggestions.map((item) => (
              <button
                key={item}
                type="button"
                className="suggest-item"
                onMouseDown={(event) => {
                  event.preventDefault();
                  setQuery(item);
                  setFocused(false);
                  setView("search");
                }}
              >
                <Search />
                <span>{item}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className="topbar-actions">
        <button
          type="button"
          className={nowPlayingOpen ? "icon-btn is-active" : "icon-btn"}
          aria-label="Abrir reproductor y letras"
          onClick={() => setNowPlayingOpen(!nowPlayingOpen)}
        >
          <MicVocal />
        </button>

        <button
          type="button"
          className="icon-btn"
          aria-label={colorMode === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
          onClick={toggleColorMode}
        >
          {colorMode === "dark" ? <Sun /> : <Moon />}
        </button>

        <PWAInstallButton />
      </div>
    </header>
  );
}
