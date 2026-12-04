import crypto from "node:crypto";
import type { HomeSection, Track } from "../src/lib/types.ts";

const WEB_ORIGIN = "https://music.youtube.com";
const FALLBACK_VERSION = "1.20261130.07.00";
const WEB_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const VISIONOS_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";

const YT_HMAC_SECRET = crypto.randomBytes(32);

let webContextCache: { at: number; version: string; visitorData: string } | null = null;
const browseCache = new Map<string, { at: number; data: unknown }>();
const visionOsStreamCache = new Map<
  string,
  { at: number; mode: "progressive" | "hls"; url: string; duration: number; loudnessDb?: number }
>();

export interface YtmChip {
  title: string;
  params: string | null;
  selected: boolean;
}

export interface YtmMood {
  title: string;
  params: string;
  color: string;
}

export interface YtmMoodGroup {
  title: string;
  moods: YtmMood[];
}

export interface YtmCollectionItem {
  id: string;
  kind: "album" | "playlist" | "artist" | "song";
  title: string;
  subtitle: string;
  artworkUrl: string;
  track?: Track;
}

export interface YtmShelf {
  id: string;
  title: string;
  subtitle?: string;
  kind: "quickPicks" | "carousel";
  tracks: Track[];
  cards: YtmCollectionItem[];
}

export interface YtmHomeData {
  chips: YtmChip[];
  shelves: YtmShelf[];
}

export function signYtUrl(url: string): string {
  return crypto.createHmac("sha256", YT_HMAC_SECRET).update(url).digest("hex");
}

export function verifyYtUrl(url: string, sig: string): boolean {
  if (!sig || sig.length !== 64) return false;
  const expected = signYtUrl(url);
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(expected, "hex"));
  } catch {
    return false;
  }
}

export function isAllowedYouTubeMediaUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return host.endsWith(".googlevideo.com") || host === "manifest.googlevideo.com" || host.endsWith(".youtube.com");
  } catch {
    return false;
  }
}

async function getWebContext(): Promise<{ version: string; visitorData: string }> {
  if (webContextCache && Date.now() - webContextCache.at < 6 * 60 * 60 * 1000) {
    return webContextCache;
  }
  try {
    const html = await (
      await fetch(WEB_ORIGIN, {
        headers: { "user-agent": VISIONOS_UA, cookie: "SOCS=CAISAiAD" },
      })
    ).text();
    const version = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] || FALLBACK_VERSION;
    const visitorData = html.match(/"VISITOR_DATA":"([^"]+)"/)?.[1] || "";
    webContextCache = { at: Date.now(), version, visitorData };
    return webContextCache;
  } catch {
    return { version: FALLBACK_VERSION, visitorData: "" };
  }
}

async function callWebRemix(endpoint: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const ctx = await getWebContext();
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: WEB_ORIGIN,
    cookie: "SOCS=CAISAiAD",
    "user-agent": WEB_UA,
    "x-youtube-client-name": "67",
    "x-youtube-client-version": ctx.version,
  };
  if (ctx.visitorData) headers["x-goog-visitor-id"] = ctx.visitorData;

  const res = await fetch(`${WEB_ORIGIN}/youtubei/v1/${endpoint}?prettyPrint=false`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      context: {
        client: {
          clientName: "WEB_REMIX",
          clientVersion: ctx.version,
          hl: "es",
          gl: "ES",
          visitorData: ctx.visitorData || undefined,
        },
      },
      ...body,
    }),
  });
  if (!res.ok) {
    throw new Error(`YouTube Music API error (${res.status})`);
  }
  return (await res.json()) as Record<string, unknown>;
}

function readText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { simpleText?: unknown; runs?: Array<{ text?: unknown }> };
  if (typeof n.simpleText === "string") return n.simpleText;
  if (Array.isArray(n.runs)) {
    return n.runs.map((r) => (typeof r?.text === "string" ? r.text : "")).join("");
  }
  return "";
}

function pickThumb(thumbnails: unknown): string {
  if (!Array.isArray(thumbnails) || !thumbnails.length) return "";
  const best = thumbnails[thumbnails.length - 1] as { url?: unknown };
  const url = typeof best?.url === "string" ? best.url : "";
  return url.replace(/=w\d+-h\d+[^&]*/i, "=w544-h544-l90-rj");
}

function parseDurationText(raw: string): number {
  const parts = raw.trim().split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return (parts[0] ?? 0) * 60 + (parts[1] ?? 0);
  if (parts.length === 3) return (parts[0] ?? 0) * 3600 + (parts[1] ?? 0) * 60 + (parts[2] ?? 0);
  return 0;
}

function parseResponsiveTrack(renderer: Record<string, unknown>, fallbackArtwork?: string): Track | null {
  const playlistData = renderer.playlistItemData as { videoId?: unknown } | undefined;
  const overlayVid = (
    renderer.overlay as {
      musicItemThumbnailOverlayRenderer?: {
        content?: {
          musicPlayButtonRenderer?: { playNavigationEndpoint?: { watchEndpoint?: { videoId?: unknown } } };
        };
      };
    }
  )?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint
    ?.videoId;

  const videoId =
    typeof playlistData?.videoId === "string"
      ? playlistData.videoId
      : typeof overlayVid === "string"
        ? overlayVid
        : null;
  if (!videoId || videoId.length !== 11) return null;

  const cols = Array.isArray(renderer.flexColumns)
    ? (renderer.flexColumns as Array<{
        musicResponsiveListItemFlexColumnRenderer?: { text?: { runs?: Array<{ text?: string; navigationEndpoint?: Record<string, unknown> }> } };
      }>)
    : [];

  const title = readText(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
  if (!title) return null;

  const subRuns = cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs ?? [];
  const joinedSub = subRuns.map((r) => r.text ?? "").join("");
  const segments = joinedSub
    .split("•")
    .map((s) => s.trim())
    .filter(Boolean);

  let artist = "YouTube Music";
  const firstRunText = subRuns[0]?.text?.trim() ?? "";
  if (segments.length >= 2 && /^(canción|song|video|vídeo|episodio|episode)$/i.test(segments[0] ?? "")) {
    artist = segments[1] ?? "YouTube Music";
  } else if (segments[0]) {
    artist = segments[0];
  } else if (firstRunText) {
    artist = firstRunText;
  }

  let duration = 0;
  for (const s of [...segments].reverse()) {
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) {
      duration = parseDurationText(s);
      break;
    }
  }
  if (!duration) {
    const fixedCols = Array.isArray(renderer.fixedColumns)
      ? (renderer.fixedColumns as Array<{ musicResponsiveListItemFixedColumnRenderer?: { text?: unknown } }>)
      : [];
    const dStr = readText(fixedCols[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
    duration = parseDurationText(dStr);
  }

  const thumbs = (
    renderer.thumbnail as { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: unknown } } } | undefined
  )?.musicThumbnailRenderer?.thumbnail?.thumbnails;
  const rawThumb = pickThumb(thumbs);
  const artworkUrl =
    rawThumb && !rawThumb.includes("yt3.googleusercontent.com")
      ? rawThumb
      : fallbackArtwork || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  return {
    id: videoId,
    title,
    artist,
    duration,
    engine: "youtube",
    artworkUrl,
    sourceLabel: "YouTube Music",
  };
}

function parseResponsiveCard(renderer: Record<string, unknown>): YtmCollectionItem | null {
  const nav = renderer.navigationEndpoint as {
    browseEndpoint?: {
      browseId?: string;
      browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } };
    };
  };
  const browseId = nav?.browseEndpoint?.browseId;
  if (!browseId) return null;

  const pageType = nav?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
  const kind: YtmCollectionItem["kind"] =
    pageType === "MUSIC_PAGE_TYPE_ARTIST" || browseId.startsWith("UC")
      ? "artist"
      : pageType === "MUSIC_PAGE_TYPE_ALBUM" || browseId.startsWith("MPRE") || browseId.startsWith("OLAK")
        ? "album"
        : "playlist";

  const cols = Array.isArray(renderer.flexColumns)
    ? (renderer.flexColumns as Array<{ musicResponsiveListItemFlexColumnRenderer?: { text?: unknown } }>)
    : [];
  const title = readText(cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
  const subtitle = readText(cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text).trim();
  if (!title) return null;

  const thumbs = (
    renderer.thumbnail as { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: unknown } } } | undefined
  )?.musicThumbnailRenderer?.thumbnail?.thumbnails;
  const artworkUrl = pickThumb(thumbs) || "/pwa-512x512.png";

  return { id: browseId, kind, title, subtitle, artworkUrl };
}

function parseTwoRowCard(renderer: Record<string, unknown>): YtmCollectionItem | null {
  const title = readText(renderer.title).trim();
  if (!title) return null;
  const subtitle = readText(renderer.subtitle).trim();
  const thumbs = (
    renderer.thumbnailRenderer as { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: unknown } } } | undefined
  )?.musicThumbnailRenderer?.thumbnail?.thumbnails;
  const artworkUrl = pickThumb(thumbs) || "/pwa-512x512.png";

  const nav = renderer.navigationEndpoint as {
    watchEndpoint?: { videoId?: string };
    browseEndpoint?: {
      browseId?: string;
      browseEndpointContextSupportedConfigs?: { browseEndpointContextMusicConfig?: { pageType?: string } };
    };
  };

  if (nav?.watchEndpoint?.videoId) {
    const videoId = nav.watchEndpoint.videoId;
    const artist = subtitle.split("•")[0]?.trim() || "YouTube Music";
    const track: Track = {
      id: videoId,
      title,
      artist,
      duration: 0,
      engine: "youtube",
      artworkUrl: artworkUrl && !artworkUrl.includes("yt3.googleusercontent.com")
        ? artworkUrl
        : `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      sourceLabel: "YouTube Music",
    };
    return { id: videoId, kind: "song", title, subtitle, artworkUrl: track.artworkUrl ?? artworkUrl, track };
  }

  const browseId = nav?.browseEndpoint?.browseId;
  if (!browseId) return null;
  const pageType = nav?.browseEndpoint?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType;
  const kind: YtmCollectionItem["kind"] =
    pageType === "MUSIC_PAGE_TYPE_ARTIST" || browseId.startsWith("UC")
      ? "artist"
      : pageType === "MUSIC_PAGE_TYPE_ALBUM" || browseId.startsWith("MPRE") || browseId.startsWith("OLAK")
        ? "album"
        : "playlist";

  return { id: browseId, kind, title, subtitle, artworkUrl };
}

function parseShelves(contents: unknown[]): YtmShelf[] {
  const shelves: YtmShelf[] = [];
  for (let i = 0; i < contents.length; i += 1) {
    const item = contents[i] as Record<string, unknown> | undefined;
    if (!item) continue;
    const shelf = item.musicCarouselShelfRenderer as Record<string, unknown> | undefined;
    if (!shelf) continue;

    const header = (shelf.header as { musicCarouselShelfBasicHeaderRenderer?: Record<string, unknown> } | undefined)
      ?.musicCarouselShelfBasicHeaderRenderer;
    const title = readText(header?.title).trim();
    if (!title) continue;
    const subtitle = readText(header?.strapline).trim() || undefined;

    const shelfItems = Array.isArray(shelf.contents) ? (shelf.contents as Record<string, unknown>[]) : [];
    const tracks: Track[] = [];
    const cards: YtmCollectionItem[] = [];

    for (const raw of shelfItems) {
      if (raw.musicResponsiveListItemRenderer) {
        const t = parseResponsiveTrack(raw.musicResponsiveListItemRenderer as Record<string, unknown>);
        if (t) tracks.push(t);
      } else if (raw.musicTwoRowItemRenderer) {
        const card = parseTwoRowCard(raw.musicTwoRowItemRenderer as Record<string, unknown>);
        if (card) {
          cards.push(card);
          if (card.track) tracks.push(card.track);
        }
      }
    }

    if (tracks.length > 0 || cards.length > 0) {
      const isQuick = tracks.length >= 6 && cards.length === 0;
      shelves.push({
        id: `ytm-shelf-${i}`,
        title,
        subtitle,
        kind: isQuick ? "quickPicks" : "carousel",
        tracks,
        cards,
      });
    }
  }
  return shelves;
}

export async function getYtmHome(params?: string): Promise<YtmHomeData> {
  const key = `home::${params ?? ""}`;
  const cached = browseCache.get(key);
  if (cached && Date.now() - cached.at < 10 * 60 * 1000) {
    return cached.data as YtmHomeData;
  }

  const body: Record<string, unknown> = { browseId: "FEmusic_home" };
  if (params) body.params = params;
  const raw = await callWebRemix("browse", body);

  const sec = (
    raw.contents as {
      singleColumnBrowseResultsRenderer?: {
        tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: Record<string, unknown> } } }>;
      };
    }
  )?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer;

  const rawChips = (
    sec?.header as { chipCloudRenderer?: { chips?: Array<{ chipCloudChipRenderer?: Record<string, unknown> }> } } | undefined
  )?.chipCloudRenderer?.chips ?? [];

  const chips: YtmChip[] = [];
  for (const wrapper of rawChips) {
    const c = wrapper?.chipCloudChipRenderer;
    if (!c) continue;
    const title = readText(c.text).trim();
    if (!title || /^p[oó]dcasts?$/i.test(title)) continue;
    const selected = Boolean(c.isSelected);
    const ep = (selected ? c.onDeselectedCommand : c.navigationEndpoint) as
      | { browseEndpoint?: { params?: string } }
      | undefined;
    chips.push({
      title,
      params: ep?.browseEndpoint?.params ?? null,
      selected,
    });
  }

  const shelves = parseShelves(Array.isArray(sec?.contents) ? (sec.contents as unknown[]) : []);
  const data: YtmHomeData = { chips, shelves };
  browseCache.set(key, { at: Date.now(), data });
  return data;
}

export async function getYtmExplore(): Promise<{ moods: YtmMoodGroup[]; shelves: YtmShelf[] }> {
  const cached = browseCache.get("explore");
  if (cached && Date.now() - cached.at < 20 * 60 * 1000) {
    return cached.data as { moods: YtmMoodGroup[]; shelves: YtmShelf[] };
  }

  const [exploreRaw, moodsRaw] = await Promise.all([
    callWebRemix("browse", { browseId: "FEmusic_explore" }),
    callWebRemix("browse", { browseId: "FEmusic_moods_and_genres" }),
  ]);

  const exploreContents =
    (
      exploreRaw.contents as {
        singleColumnBrowseResultsRenderer?: {
          tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: unknown[] } } } }>;
        };
      }
    )?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];

  const shelves = parseShelves(exploreContents);

  const moodContents =
    (
      moodsRaw.contents as {
        singleColumnBrowseResultsRenderer?: {
          tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: unknown[] } } } }>;
        };
      }
    )?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];

  const moods: YtmMoodGroup[] = [];
  for (const sec of moodContents as Array<{ gridRenderer?: Record<string, unknown> }>) {
    const g = sec?.gridRenderer;
    if (!g) continue;
    const title = readText((g.header as { gridHeaderRenderer?: { title?: unknown } } | undefined)?.gridHeaderRenderer?.title).trim();
    if (!title) continue;
    const list: YtmMood[] = [];
    for (const row of (Array.isArray(g.items) ? g.items : []) as Array<{ musicNavigationButtonRenderer?: Record<string, unknown> }>) {
      const btn = row?.musicNavigationButtonRenderer;
      if (!btn) continue;
      const mTitle = readText(btn.buttonText).trim();
      const params = (btn.clickCommand as { browseEndpoint?: { params?: string } } | undefined)?.browseEndpoint?.params;
      const rawColor = (btn.solid as { leftStripeColor?: number } | undefined)?.leftStripeColor;
      if (!mTitle || !params) continue;
      const hex = rawColor ? `#${(rawColor & 0xffffff).toString(16).padStart(6, "0")}` : "#ff3048";
      list.push({ title: mTitle, params, color: hex });
    }
    if (list.length) moods.push({ title, moods: list });
  }

  const data = { moods, shelves };
  browseCache.set("explore", { at: Date.now(), data });
  return data;
}

export async function getYtmMoodPage(params: string): Promise<{ title: string; shelves: YtmShelf[] }> {
  const key = `mood::${params}`;
  const cached = browseCache.get(key);
  if (cached && Date.now() - cached.at < 20 * 60 * 1000) {
    return cached.data as { title: string; shelves: YtmShelf[] };
  }
  const raw = await callWebRemix("browse", {
    browseId: "FEmusic_moods_and_genres_category",
    params,
  });
  const title = readText((raw.header as { musicHeaderRenderer?: { title?: unknown } } | undefined)?.musicHeaderRenderer?.title).trim() || "Categoría";
  const contents =
    (
      raw.contents as {
        singleColumnBrowseResultsRenderer?: {
          tabs?: Array<{ tabRenderer?: { content?: { sectionListRenderer?: { contents?: unknown[] } } } }>;
        };
      }
    )?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
  const data = { title, shelves: parseShelves(contents) };
  browseCache.set(key, { at: Date.now(), data });
  return data;
}

export async function getYtmCollection(browseId: string): Promise<{
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  tracks: Track[];
}> {
  const key = `col::${browseId}`;
  const cached = browseCache.get(key);
  if (cached && Date.now() - cached.at < 15 * 60 * 1000) {
    return cached.data as { id: string; title: string; subtitle: string; artworkUrl: string; tracks: Track[] };
  }

  const normalizedId =
    browseId.startsWith("PL") || browseId.startsWith("OL") || browseId.startsWith("RD")
      ? `VL${browseId}`
      : browseId;

  const raw = await callWebRemix("browse", { browseId: normalizedId });

  const twoCol = raw.contents as {
    twoColumnBrowseResultsRenderer?: {
      tabs?: Array<{
        tabRenderer?: {
          content?: {
            sectionListRenderer?: {
              contents?: Array<{
                musicResponsiveHeaderRenderer?: Record<string, unknown>;
                musicEditablePlaylistDetailHeaderRenderer?: { header?: { musicResponsiveHeaderRenderer?: Record<string, unknown> } };
              }>;
            };
          };
        };
      }>;
      secondaryContents?: {
        sectionListRenderer?: {
          contents?: Array<{
            musicShelfRenderer?: { contents?: unknown[] };
            musicPlaylistShelfRenderer?: { contents?: unknown[] };
          }>;
        };
      };
    };
  };

  const tabContent = twoCol?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents?.[0];
  const headerRenderer =
    tabContent?.musicResponsiveHeaderRenderer ??
    tabContent?.musicEditablePlaylistDetailHeaderRenderer?.header?.musicResponsiveHeaderRenderer ??
    (raw.header as { musicDetailHeaderRenderer?: Record<string, unknown> } | undefined)?.musicDetailHeaderRenderer;

  const title = readText(headerRenderer?.title).trim() || "Colección";
  const subtitle = readText(headerRenderer?.subtitle).trim() || readText(headerRenderer?.secondSubtitle).trim();
  const headerThumbs = (
    headerRenderer?.thumbnail as { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: unknown } } } | undefined
  )?.musicThumbnailRenderer?.thumbnail?.thumbnails;
  const artworkUrl = pickThumb(headerThumbs) || "/pwa-512x512.png";

  const secList = twoCol?.twoColumnBrowseResultsRenderer?.secondaryContents?.sectionListRenderer?.contents ?? [];
  const rowRenderers: Record<string, unknown>[] = [];
  let continuationToken: string | null = null;

  const extractContToken = (node: unknown): string | null => {
    if (!node || typeof node !== "object") return null;
    const obj = node as Record<string, unknown>;
    const conts = obj.continuations as Array<{ nextContinuationData?: { continuation?: string } }> | undefined;
    if (Array.isArray(conts) && conts[0]?.nextContinuationData?.continuation) {
      return conts[0].nextContinuationData.continuation;
    }
    const contentsArr = Array.isArray(obj.contents) ? obj.contents : [];
    for (const item of contentsArr) {
      const tok = (
        item as {
          continuationItemRenderer?: {
            continuationEndpoint?: { continuationCommand?: { token?: string } };
          };
        }
      )?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
      if (typeof tok === "string" && tok) return tok;
    }
    return null;
  };

  for (const sec of secList) {
    const shelf = sec.musicShelfRenderer ?? sec.musicPlaylistShelfRenderer;
    const rows = shelf?.contents ?? [];
    for (const item of rows as Array<{ musicResponsiveListItemRenderer?: Record<string, unknown> }>) {
      if (item?.musicResponsiveListItemRenderer) rowRenderers.push(item.musicResponsiveListItemRenderer);
    }
    if (!continuationToken) {
      continuationToken = extractContToken(shelf) ?? extractContToken(sec);
    }
  }
  if (!continuationToken) {
    continuationToken = extractContToken(twoCol?.twoColumnBrowseResultsRenderer?.secondaryContents?.sectionListRenderer);
  }

  for (let page = 0; page < 3 && continuationToken; page += 1) {
    try {
      const nextRaw = await callWebRemix("browse", { continuation: continuationToken });
      const contItems =
        (
          nextRaw.continuationContents as {
            musicPlaylistShelfContinuation?: { contents?: unknown[]; continuations?: unknown[] };
            musicShelfContinuation?: { contents?: unknown[]; continuations?: unknown[] };
            sectionListContinuation?: { contents?: unknown[]; continuations?: unknown[] };
          }
        )?.musicPlaylistShelfContinuation ??
        (nextRaw.continuationContents as { musicShelfContinuation?: { contents?: unknown[]; continuations?: unknown[] } })
          ?.musicShelfContinuation;
      const appendActions =
        (
          nextRaw.onResponseReceivedActions as Array<{
            appendContinuationItemsAction?: { continuationItems?: unknown[] };
          }>
        )?.[0]?.appendContinuationItemsAction?.continuationItems ?? [];

      const items = [...(contItems?.contents ?? []), ...appendActions];
      let nextToken: string | null = contItems ? extractContToken(contItems) : null;
      for (const item of items as Array<{
        musicResponsiveListItemRenderer?: Record<string, unknown>;
        continuationItemRenderer?: { continuationEndpoint?: { continuationCommand?: { token?: string } } };
      }>) {
        if (item?.musicResponsiveListItemRenderer) rowRenderers.push(item.musicResponsiveListItemRenderer);
        const tok = item?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
        if (!nextToken && typeof tok === "string" && tok) nextToken = tok;
      }
      continuationToken = nextToken;
    } catch {
      break;
    }
  }

  const tracks: Track[] = [];
  const seen = new Set<string>();
  for (const r of rowRenderers) {
    const t = parseResponsiveTrack(r, artworkUrl);
    if (t && !seen.has(t.id)) {
      seen.add(t.id);
      tracks.push(t);
    }
  }

  const data = { id: browseId, title, subtitle, artworkUrl, tracks };
  browseCache.set(key, { at: Date.now(), data });
  return data;
}

export async function searchYouTubeMusic(query: string, limit = 14): Promise<Track[]> {
  try {
    const raw = await callWebRemix("search", {
      query,
      params: "EgWKAQIIAWoQEAMQBBAJEAoQBRAREBAQFQ%3D%3D",
    });

    const tabs = (
      raw.contents as {
        tabbedSearchResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              selected?: boolean;
              content?: { sectionListRenderer?: { contents?: Array<{ musicShelfRenderer?: { contents?: unknown[] } }> } };
            };
          }>;
        };
      }
    )?.tabbedSearchResultsRenderer?.tabs;

    const tab = tabs?.find((t) => t.tabRenderer?.selected) ?? tabs?.[0];
    const sections = tab?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];
    const tracks: Track[] = [];
    const seen = new Set<string>();

    for (const sec of sections) {
      for (const item of (sec.musicShelfRenderer?.contents ?? []) as Array<{
        musicResponsiveListItemRenderer?: Record<string, unknown>;
      }>) {
        if (!item.musicResponsiveListItemRenderer) continue;
        const t = parseResponsiveTrack(item.musicResponsiveListItemRenderer);
        if (t && !seen.has(t.id)) {
          seen.add(t.id);
          tracks.push(t);
          if (tracks.length >= limit) return tracks;
        }
      }
    }
    return tracks;
  } catch {
    return [];
  }
}

export async function searchYouTubeMusicFull(query: string): Promise<{
  tracks: Track[];
  cards: YtmCollectionItem[];
}> {
  try {
    const raw = await callWebRemix("search", { query });
    const tabs = (
      raw.contents as {
        tabbedSearchResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: {
              selected?: boolean;
              content?: { sectionListRenderer?: { contents?: Array<{ musicShelfRenderer?: { contents?: unknown[] } }> } };
            };
          }>;
        };
      }
    )?.tabbedSearchResultsRenderer?.tabs;
    const tab = tabs?.find((t) => t.tabRenderer?.selected) ?? tabs?.[0];
    const sections = tab?.tabRenderer?.content?.sectionListRenderer?.contents ?? [];

    const tracks: Track[] = [];
    const cards: YtmCollectionItem[] = [];
    const seenIds = new Set<string>();

    for (const sec of sections) {
      for (const item of (sec.musicShelfRenderer?.contents ?? []) as Array<{
        musicResponsiveListItemRenderer?: Record<string, unknown>;
      }>) {
        const r = item.musicResponsiveListItemRenderer;
        if (!r) continue;
        const t = parseResponsiveTrack(r);
        if (t && !seenIds.has(t.id)) {
          seenIds.add(t.id);
          tracks.push(t);
          continue;
        }
        const c = parseResponsiveCard(r);
        if (c && !seenIds.has(c.id)) {
          seenIds.add(c.id);
          cards.push(c);
        }
      }
    }
    return { tracks: tracks.slice(0, 16), cards: cards.slice(0, 12) };
  } catch {
    return { tracks: [], cards: [] };
  }
}

export async function getYtmSuggestions(input: string): Promise<string[]> {
  if (!input.trim()) return [];
  try {
    const raw = await callWebRemix("music/get_search_suggestions", { input: input.trim() });
    const items = (
      raw.contents as Array<{
        searchSuggestionsSectionRenderer?: {
          contents?: Array<{ searchSuggestionRenderer?: { suggestion?: unknown } }>;
        };
      }>
    )?.[0]?.searchSuggestionsSectionRenderer?.contents;
    if (!Array.isArray(items)) return [];
    return items
      .map((i) => readText(i.searchSuggestionRenderer?.suggestion).trim())
      .filter(Boolean)
      .slice(0, 6);
  } catch {
    return [];
  }
}

export async function searchYouTubeMusicOne(query: string): Promise<Track | null> {
  const hits = await searchYouTubeMusic(query, 3);
  return hits[0] ?? null;
}

export async function fetchYouTubePlainLyrics(videoId: string): Promise<string | null> {
  try {
    const nextRaw = await callWebRemix("next", { videoId, isAudioOnly: true });
    const tabs = (
      nextRaw.contents as {
        singleColumnMusicWatchNextResultsRenderer?: {
          tabbedRenderer?: {
            watchNextTabbedResultsRenderer?: {
              tabs?: Array<{
                tabRenderer?: { endpoint?: { browseEndpoint?: { browseId?: string } } };
              }>;
            };
          };
        };
      }
    )?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer?.tabs;
    const lyricsBrowseId = tabs?.[1]?.tabRenderer?.endpoint?.browseEndpoint?.browseId;
    if (!lyricsBrowseId) return null;

    const lyrRaw = await callWebRemix("browse", { browseId: lyricsBrowseId });
    const desc = (
      lyrRaw.contents as {
        sectionListRenderer?: {
          contents?: Array<{ musicDescriptionShelfRenderer?: { description?: unknown } }>;
        };
      }
    )?.sectionListRenderer?.contents?.[0]?.musicDescriptionShelfRenderer?.description;
    const text = readText(desc).trim();
    return text || null;
  } catch {
    return null;
  }
}

export async function resolveVisionOsStream(videoId: string): Promise<{
  mode: "progressive" | "hls";
  url: string;
  duration: number;
  loudnessDb?: number;
} | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;
  const cached = visionOsStreamCache.get(videoId);
  if (cached && Date.now() - cached.at < 3 * 60 * 1000) {
    return cached;
  }

  try {
    const ctx = await getWebContext();
    const res = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": VISIONOS_UA,
        "x-youtube-client-name": "101",
        "x-youtube-client-version": "1.02",
        origin: "https://www.youtube.com",
        ...(ctx.visitorData ? { "x-goog-visitor-id": ctx.visitorData } : {}),
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "VISIONOS",
            clientVersion: "1.02",
            deviceMake: "Apple",
            deviceModel: "RealityDevice17,1",
            userAgent: VISIONOS_UA,
            osName: "visionOS",
            osVersion: "26.5.23O471",
            hl: "en",
            gl: "US",
            ...(ctx.visitorData ? { visitorData: ctx.visitorData } : {}),
          },
        },
        videoId,
        contentCheckOk: true,
        racyCheckOk: true,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      playabilityStatus?: { status?: string };
      streamingData?: {
        hlsManifestUrl?: string;
        adaptiveFormats?: Array<{
          itag?: number;
          url?: string;
          approxDurationMs?: string;
          loudnessDb?: number;
        }>;
      };
    };
    if (data.playabilityStatus?.status !== "OK") return null;

    const formats = data.streamingData?.adaptiveFormats ?? [];
    const pick = formats.find((f) => f.itag === 140 && f.url) ?? formats.find((f) => f.itag === 251 && f.url) ?? formats.find((f) => f.itag === 139 && f.url);
    if (pick?.url && isAllowedYouTubeMediaUrl(pick.url)) {
      const duration = Math.round(Number(pick.approxDurationMs ?? 0) / 1000);
      const entry = {
        at: Date.now(),
        mode: "progressive" as const,
        url: pick.url,
        duration,
        loudnessDb: pick.loudnessDb,
      };
      visionOsStreamCache.set(videoId, entry);
      return entry;
    }

    if (data.streamingData?.hlsManifestUrl && isAllowedYouTubeMediaUrl(data.streamingData.hlsManifestUrl)) {
      const entry = {
        at: Date.now(),
        mode: "hls" as const,
        url: data.streamingData.hlsManifestUrl,
        duration: 0,
      };
      visionOsStreamCache.set(videoId, entry);
      return entry;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildYouTubeFallbackSections(ytmShelves: YtmShelf[]): HomeSection[] {
  return ytmShelves.slice(0, 3).map((s) => ({
    id: s.id,
    title: s.title,
    subtitle: s.subtitle ?? "YouTube Music",
    tracks: s.tracks.slice(0, 12),
  }));
}
