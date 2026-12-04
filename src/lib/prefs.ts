import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { EQ_MAX_DB, updateAudioEqSettings } from "./audio-eq";
import { BRAND } from "./brand";
import type { ColorMode, PlayerThemeId, SceneId, Track, UserPlaylist } from "./types";

type PrefsState = {
  playerTheme: PlayerThemeId;
  colorMode: ColorMode;
  kawarpSpeed: number;
  kawarpBrightness: number;
  eqEnabled: boolean;
  eqGains: number[];
  eqPreventClipping: boolean;
  customBrandName: string;
  jamName: string;
  sidebarCollapsed: boolean;
  scene: SceneId;
  imageUrl: string | null;
  volume: number;
  muted: boolean;
  motion: boolean;
  compact: boolean;
  blur: boolean;
  preferSoundCloudBg: boolean;
  liked: string[];
  userPlaylists: UserPlaylist[];
  recents: string[];
  known: Record<string, Track>;
  setPlayerTheme: (playerTheme: PlayerThemeId) => void;
  setColorMode: (colorMode: ColorMode) => void;
  toggleColorMode: () => void;
  setKawarpSpeed: (speed: number) => void;
  setKawarpBrightness: (brightness: number) => void;
  setEqEnabled: (enabled: boolean) => void;
  setEqBand: (index: number, db: number) => void;
  setEqGains: (gains: number[]) => void;
  setEqPreventClipping: (prevent: boolean) => void;
  setCustomBrandName: (name: string) => void;
  setJamName: (name: string) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setScene: (scene: SceneId) => void;
  setImageUrl: (imageUrl: string | null) => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  setMotion: (motion: boolean) => void;
  setCompact: (compact: boolean) => void;
  setBlur: (blur: boolean) => void;
  setPreferSoundCloudBg: (prefer: boolean) => void;
  toggleLike: (track: Track) => void;
  remember: (tracks: Track[]) => void;
  pushRecent: (id: string) => void;
  createPlaylist: (name: string) => string | null;
  duplicatePlaylist: (id: string) => string | null;
  deletePlaylist: (id: string) => void;
  addTrack: (playlistId: string, track: Track) => void;
  removeTrack: (playlistId: string, trackId: string) => void;
  importPlaylist: (name: string, tracks: Track[]) => string | null;
};

const MEMORY: StateStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

function browserStorage(): StateStorage {
  if (typeof window === "undefined") return MEMORY;
  return {
    getItem: (name) => {
      try {
        return localStorage.getItem(name);
      } catch {
        return null;
      }
    },
    setItem: (name, value) => {
      try {
        localStorage.setItem(name, value);
      } catch {
        /* ignore */
      }
    },
    removeItem: (name) => {
      try {
        localStorage.removeItem(name);
      } catch {
        /* ignore */
      }
    },
  };
}

function rememberMap(known: Record<string, Track>, tracks: Track[]) {
  const next = { ...known };
  for (const item of tracks) {
    delete next[item.id];
    next[item.id] = item;
  }
  const ids = Object.keys(next);
  if (ids.length > 360) {
    for (const id of ids.slice(0, ids.length - 360)) {
      delete next[id];
    }
  }
  return next;
}

export const usePrefs = create<PrefsState>()(
  persist(
    (set, get) => ({
      playerTheme: "ytm-rs",
      colorMode: "dark",
      kawarpSpeed: 1,
      kawarpBrightness: 0.9,
      eqEnabled: false,
      eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      eqPreventClipping: true,
      customBrandName: BRAND.name,
      jamName: "Invitado",
      sidebarCollapsed: false,
      scene: "nocturno",
      imageUrl: null,
      volume: 85,
      muted: false,
      motion: true,
      compact: false,
      blur: true,
      preferSoundCloudBg: true,
      liked: [],
      userPlaylists: [],
      recents: [],
      known: {},
      setPlayerTheme: (playerTheme) => set({ playerTheme }),
      setColorMode: (colorMode) => set({ colorMode }),
      toggleColorMode: () => set((s) => ({ colorMode: s.colorMode === "dark" ? "light" : "dark" })),
      setKawarpSpeed: (kawarpSpeed) => set({ kawarpSpeed: Math.max(0.25, Math.min(2, kawarpSpeed)) }),
      setKawarpBrightness: (kawarpBrightness) => set({ kawarpBrightness: Math.max(0.35, Math.min(1.25, kawarpBrightness)) }),
      setEqEnabled: (eqEnabled) => {
        set({ eqEnabled });
        updateAudioEqSettings(eqEnabled, get().eqGains, get().eqPreventClipping);
      },
      setEqBand: (index, db) => {
        const clamped = Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, db));
        const next = [...get().eqGains];
        next[index] = clamped;
        set({ eqGains: next });
        updateAudioEqSettings(get().eqEnabled, next, get().eqPreventClipping);
      },
      setEqGains: (gains) => {
        const clean = gains.slice(0, 10).map((g) => Math.max(-EQ_MAX_DB, Math.min(EQ_MAX_DB, g)));
        while (clean.length < 10) clean.push(0);
        set({ eqGains: clean });
        updateAudioEqSettings(get().eqEnabled, clean, get().eqPreventClipping);
      },
      setEqPreventClipping: (eqPreventClipping) => {
        set({ eqPreventClipping });
        updateAudioEqSettings(get().eqEnabled, get().eqGains, eqPreventClipping);
      },
      setCustomBrandName: (name) => set({ customBrandName: name.slice(0, 28) }),
      setJamName: (name) => set({ jamName: name.slice(0, 24) }),
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      setScene: (scene) => set({ scene }),
      setImageUrl: (imageUrl) => set({ imageUrl }),
      setVolume: (volume) => set({ volume }),
      setMuted: (muted) => set({ muted }),
      setMotion: (motion) => set({ motion }),
      setCompact: (compact) => set({ compact }),
      setBlur: (blur) => set({ blur }),
      setPreferSoundCloudBg: (preferSoundCloudBg) => set({ preferSoundCloudBg }),
      toggleLike: (track) =>
        set((state) => {
          const liked = state.liked.includes(track.id)
            ? state.liked.filter((id) => id !== track.id)
            : [...state.liked, track.id];
          return { liked, known: rememberMap(state.known, [track]) };
        }),
      remember: (tracks) => set((state) => ({ known: rememberMap(state.known, tracks) })),
      pushRecent: (id) =>
        set((state) => ({
          recents: [id, ...state.recents.filter((item) => item !== id)].slice(0, 48),
        })),
      createPlaylist: (name) => {
        const trimmed = name.trim().slice(0, 40);
        if (!trimmed) return null;
        const playlist: UserPlaylist = {
          id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          name: trimmed,
          trackIds: [],
        };
        set((state) => ({ userPlaylists: [...state.userPlaylists, playlist] }));
        return playlist.id;
      },
      duplicatePlaylist: (id) => {
        const src = get().userPlaylists.find((p) => p.id === id);
        if (!src) return null;
        const copyName = `${src.name} (Copia)`.slice(0, 48);
        const playlist: UserPlaylist = {
          id: `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          name: copyName,
          trackIds: [...src.trackIds],
        };
        set((state) => ({ userPlaylists: [...state.userPlaylists, playlist] }));
        return playlist.id;
      },
      deletePlaylist: (id) =>
        set((state) => ({ userPlaylists: state.userPlaylists.filter((playlist) => playlist.id !== id) })),
      addTrack: (playlistId, track) =>
        set((state) => ({
          known: rememberMap(state.known, [track]),
          userPlaylists: state.userPlaylists.map((playlist) =>
            playlist.id === playlistId && !playlist.trackIds.includes(track.id)
              ? { ...playlist, trackIds: [...playlist.trackIds, track.id] }
              : playlist,
          ),
        })),
      removeTrack: (playlistId, trackId) =>
        set((state) => ({
          userPlaylists: state.userPlaylists.map((playlist) =>
            playlist.id === playlistId
              ? { ...playlist, trackIds: playlist.trackIds.filter((id) => id !== trackId) }
              : playlist,
          ),
        })),
      importPlaylist: (name, tracks) => {
        const trimmed = name.trim().slice(0, 48);
        const unique = tracks.filter((track, index) => tracks.findIndex((item) => item.id === track.id) === index);
        if (!trimmed || unique.length === 0) return null;
        const playlist: UserPlaylist = {
          id: `p-${Date.now().toString(36)}`,
          name: trimmed,
          trackIds: unique.map((track) => track.id),
        };
        set((state) => ({
          known: rememberMap(state.known, unique),
          userPlaylists: [...state.userPlaylists, playlist],
        }));
        return playlist.id;
      },
    }),
    {
      name: "aurasound-prefs-v2",
      storage: createJSONStorage(browserStorage),
      onRehydrateStorage: () => (state) => {
        if (state) {
          updateAudioEqSettings(state.eqEnabled, state.eqGains, state.eqPreventClipping);
        }
      },
      partialize: (state) => ({
        playerTheme: state.playerTheme,
        colorMode: state.colorMode,
        kawarpSpeed: state.kawarpSpeed,
        kawarpBrightness: state.kawarpBrightness,
        eqEnabled: state.eqEnabled,
        eqGains: state.eqGains,
        eqPreventClipping: state.eqPreventClipping,
        customBrandName: state.customBrandName,
        jamName: state.jamName,
        sidebarCollapsed: state.sidebarCollapsed,
        scene: state.scene,
        imageUrl: state.imageUrl,
        volume: state.volume,
        muted: state.muted,
        motion: state.motion,
        compact: state.compact,
        blur: state.blur,
        preferSoundCloudBg: state.preferSoundCloudBg,
        liked: state.liked,
        userPlaylists: state.userPlaylists,
        recents: state.recents,
        known: state.known,
      }),
    },
  ),
);
