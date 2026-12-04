import { create } from "zustand";
import type { AppView, JamRoomState, NowPlayingTab, RepeatMode, Track } from "./types";

type HistoryEntry = {
  view: AppView;
  moodParams?: string | null;
  collectionId?: string | null;
};

type PlayerState = {
  view: AppView;
  past: HistoryEntry[];
  future: HistoryEntry[];
  drawer: boolean;
  nowPlayingOpen: boolean;
  nowPlayingTab: NowPlayingTab;
  query: string;
  libraryFocus: string | null;
  activeMoodParams: string | null;
  activeCollectionId: string | null;
  queue: Track[];
  index: number;
  playing: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  progress: number;
  duration: number;
  error: string | null;
  dj: boolean;
  jam: { room: JamRoomState; memberId: string; isHost: boolean } | null;
  setView: (view: AppView) => void;
  openMood: (params: string) => void;
  openCollection: (id: string) => void;
  goBack: () => void;
  goForward: () => void;
  setDrawer: (drawer: boolean) => void;
  setNowPlayingOpen: (open: boolean) => void;
  setNowPlayingTab: (tab: NowPlayingTab) => void;
  setQuery: (query: string) => void;
  setLibraryFocus: (libraryFocus: string | null) => void;
  setJam: (jam: { room: JamRoomState; memberId: string; isHost: boolean } | null) => void;
};

export const usePlayer = create<PlayerState>()((set) => ({
  view: "home",
  past: [],
  future: [],
  drawer: false,
  nowPlayingOpen: false,
  nowPlayingTab: "lyrics",
  query: "",
  libraryFocus: null,
  activeMoodParams: null,
  activeCollectionId: null,
  queue: [],
  index: 0,
  playing: false,
  shuffle: false,
  repeat: "off",
  progress: 0,
  duration: 0,
  error: null,
  dj: false,
  jam: null,
  setView: (view) =>
    set((state) => {
      if (state.view === view) return { drawer: false, nowPlayingOpen: false };
      return {
        view,
        drawer: false,
        nowPlayingOpen: false,
        past: [
          ...state.past,
          { view: state.view, moodParams: state.activeMoodParams, collectionId: state.activeCollectionId },
        ].slice(-24),
        future: [],
      };
    }),
  openMood: (params) =>
    set((state) => ({
      view: "mood",
      activeMoodParams: params,
      drawer: false,
      nowPlayingOpen: false,
      past: [
        ...state.past,
        { view: state.view, moodParams: state.activeMoodParams, collectionId: state.activeCollectionId },
      ].slice(-24),
      future: [],
    })),
  openCollection: (id) =>
    set((state) => ({
      view: "collection",
      activeCollectionId: id,
      drawer: false,
      nowPlayingOpen: false,
      past: [
        ...state.past,
        { view: state.view, moodParams: state.activeMoodParams, collectionId: state.activeCollectionId },
      ].slice(-24),
      future: [],
    })),
  goBack: () =>
    set((state) => {
      const previous = state.past[state.past.length - 1];
      if (!previous) return { drawer: false };
      return {
        view: previous.view,
        activeMoodParams: previous.moodParams ?? null,
        activeCollectionId: previous.collectionId ?? null,
        past: state.past.slice(0, -1),
        future: [
          { view: state.view, moodParams: state.activeMoodParams, collectionId: state.activeCollectionId },
          ...state.future,
        ].slice(0, 24),
        drawer: false,
        nowPlayingOpen: false,
      };
    }),
  goForward: () =>
    set((state) => {
      const upcoming = state.future[0];
      if (!upcoming) return { drawer: false };
      return {
        view: upcoming.view,
        activeMoodParams: upcoming.moodParams ?? null,
        activeCollectionId: upcoming.collectionId ?? null,
        future: state.future.slice(1),
        past: [
          ...state.past,
          { view: state.view, moodParams: state.activeMoodParams, collectionId: state.activeCollectionId },
        ].slice(-24),
        drawer: false,
        nowPlayingOpen: false,
      };
    }),
  setDrawer: (drawer) => set({ drawer }),
  setNowPlayingOpen: (nowPlayingOpen) => set({ nowPlayingOpen }),
  setNowPlayingTab: (nowPlayingTab) => set({ nowPlayingTab }),
  setQuery: (query) => set({ query }),
  setLibraryFocus: (libraryFocus) => set({ libraryFocus }),
  setJam: (jam) => set({ jam }),
}));

export function useCurrentTrack() {
  return usePlayer((state) => state.queue[state.index] ?? null);
}
