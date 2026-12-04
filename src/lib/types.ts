export type AudioEngine = "soundcloud" | "youtube" | "yt-native";

export type Track = {
  id: string;
  title: string;
  artist: string;
  duration: number;
  engine?: AudioEngine;
  scId?: number;
  artworkUrl?: string;
  sourceLabel?: "SoundCloud" | "YouTube Music";
};

export type HomeSection = {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
};

export type YtmChip = {
  title: string;
  params: string | null;
  selected: boolean;
};

export type YtmMood = {
  title: string;
  params: string;
  color: string;
};

export type YtmMoodGroup = {
  title: string;
  moods: YtmMood[];
};

export type YtmCollectionItem = {
  id: string;
  kind: "album" | "playlist" | "artist" | "song";
  title: string;
  subtitle: string;
  artworkUrl: string;
  track?: Track;
};

export type YtmShelf = {
  id: string;
  title: string;
  subtitle?: string;
  kind: "quickPicks" | "carousel";
  tracks: Track[];
  cards: YtmCollectionItem[];
};

export type YtmHomeData = {
  chips: YtmChip[];
  shelves: YtmShelf[];
};

export type LyricLine = {
  timeMs: number;
  endMs: number;
  text: string;
};

export type LyricsPayload = {
  source: string;
  syncKind: "line" | "plain";
  lines: LyricLine[];
};

export type JamMember = {
  id: string;
  name: string;
};

export type JamRoomState = {
  code: string;
  hostId: string;
  hostName: string;
  members: JamMember[];
  queue: Track[];
  index: number;
  positionSec: number;
  playing: boolean;
  updatedAt: number;
};

export type UserPlaylist = {
  id: string;
  name: string;
  trackIds: string[];
};

export type CatalogPlaylist = {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
};

export type PlayerThemeId =
  | "ytm-rs"
  | "apple-music"
  | "material3"
  | "spicy"
  | "spinning-record"
  | "recover";

export type ColorMode = "dark" | "light";
export type SceneId = "bruma" | "nocturno" | "brasa" | "niebla" | "marea" | "image";
export type RepeatMode = "off" | "all" | "one";
export type NowPlayingTab = "lyrics" | "queue";

export type AppView =
  | "home"
  | "explore"
  | "mood"
  | "collection"
  | "search"
  | "library"
  | "likes"
  | "history"
  | "playlists"
  | "playlist"
  | "jam"
  | "settings";

export type SearchProviderFilter = "all" | "soundcloud" | "ytmusic";
export type SearchSource = "soundcloud" | "ytmusic" | "mixed" | "local";

export type SearchResponse = {
  results: Track[];
  cards?: YtmCollectionItem[];
  source: SearchSource;
  warning?: string;
};
