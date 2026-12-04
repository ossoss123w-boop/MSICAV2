import test from "node:test";
import assert from "node:assert/strict";
import {
  isAllowedSoundCloudMediaUrl,
  pickPlayableTranscoding,
  rewriteM3u8ToProxy,
  signStreamToken,
  verifyStreamToken,
} from "./soundcloud.ts";
import { extractSpotifyPlaylistId, readAllSpotifyTracks } from "./spotify.ts";

test("pickPlayableTranscoding skips snipped and DRM transcodings and selects playable progressive/hls", () => {
  const drmOnly = pickPlayableTranscoding([
    { url: "https://api-v2.soundcloud.com/media/1/cbc", snipped: false, format: { protocol: "cbc-encrypted-hls" } },
    { url: "https://api-v2.soundcloud.com/media/1/ctr", snipped: false, format: { protocol: "ctr-encrypted-hls" } },
    { url: "https://api-v2.soundcloud.com/media/1/snip", snipped: true, format: { protocol: "progressive" } },
  ]);
  assert.equal(drmOnly, null);

  const progressivePick = pickPlayableTranscoding([
    { url: "https://api-v2.soundcloud.com/media/1/hls", snipped: false, format: { protocol: "hls", mime_type: "audio/mpeg" } },
    { url: "https://api-v2.soundcloud.com/media/1/prog", snipped: false, format: { protocol: "progressive", mime_type: "audio/mpeg" } },
  ]);
  assert.deepEqual(progressivePick, { mode: "progressive", url: "https://api-v2.soundcloud.com/media/1/prog" });

  const hlsHighPick = pickPlayableTranscoding([
    { url: "https://api-v2.soundcloud.com/media/1/hls-mp3", snipped: false, preset: "mp3_1_0", format: { protocol: "hls", mime_type: "audio/mpeg" } },
    { url: "https://api-v2.soundcloud.com/media/1/hls-aac-160", snipped: false, preset: "aac_160k", format: { protocol: "hls", mime_type: 'audio/mp4; codecs="mp4a.40.2"' } },
  ]);
  assert.deepEqual(hlsHighPick, { mode: "hls", url: "https://api-v2.soundcloud.com/media/1/hls-aac-160" });
});

test("isAllowedSoundCloudMediaUrl enforces HTTPS and SoundCloud CDN allowlist", () => {
  assert.equal(isAllowedSoundCloudMediaUrl("https://playback.media-streaming.soundcloud.cloud/abc/seg.m4s"), true);
  assert.equal(isAllowedSoundCloudMediaUrl("https://cf-hls-media.sndcdn.com/media/123.m4a"), true);
  assert.equal(isAllowedSoundCloudMediaUrl("http://cf-hls-media.sndcdn.com/media/123.m4a"), false);
  assert.equal(isAllowedSoundCloudMediaUrl("https://127.0.0.1/secret"), false);
  assert.equal(isAllowedSoundCloudMediaUrl("https://evil.example.com/soundcloud.cloud"), false);
});

test("signStreamToken and verifyStreamToken authenticate segment URLs", () => {
  const url = "https://cf-hls-media.sndcdn.com/media/0/1000/test.m4s";
  const sig = signStreamToken(url);
  assert.equal(verifyStreamToken(url, sig), true);
  assert.equal(verifyStreamToken(`${url}?x=1`, sig), false);
  assert.equal(verifyStreamToken(url, "0".repeat(64)), false);
  assert.equal(verifyStreamToken(url, "bad"), false);
});

test("rewriteM3u8ToProxy rewrites both EXT-X-MAP URIs and media segment lines to signed proxy routes", () => {
  const manifest = [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    '#EXT-X-MAP:URI="https://cf-hls-media.sndcdn.com/media/init.mp4"',
    "#EXTINF:4.0,",
    "https://cf-hls-media.sndcdn.com/media/0/1234.m4s",
    "#EXTINF:4.0,",
    "relative-seg.m4s",
  ].join("\n");

  const rewritten = rewriteM3u8ToProxy(manifest, "https://playback.media-streaming.soundcloud.cloud/playlist.m3u8");
  const lines = rewritten.split("\n");
  assert.ok(lines[2]?.includes('/api/sc/seg?u=https%3A%2F%2Fcf-hls-media.sndcdn.com%2Fmedia%2Finit.mp4&sig='));
  assert.ok(lines[4]?.startsWith("/api/sc/seg?u=https%3A%2F%2Fcf-hls-media.sndcdn.com%2Fmedia%2F0%2F1234.m4s&sig="));
  assert.ok(
    lines[6]?.startsWith(
      "/api/sc/seg?u=https%3A%2F%2Fplayback.media-streaming.soundcloud.cloud%2Frelative-seg.m4s&sig=",
    ),
  );
});

test("extractSpotifyPlaylistId and readAllSpotifyTracks preserve all playlist tracks beyond 12", () => {
  assert.equal(
    extractSpotifyPlaylistId("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=12345"),
    "37i9dQZF1DXcBWIGoYBM5M",
  );
  assert.equal(extractSpotifyPlaylistId("spotify:playlist:37i9dQZF1DXcBWIGoYBM5M"), "37i9dQZF1DXcBWIGoYBM5M");
  assert.equal(extractSpotifyPlaylistId("https://example.com/not-a-playlist"), null);

  const trackList = Array.from({ length: 50 }, (_, idx) => ({
    title: `Song ${idx + 1}`,
    subtitle: `Artist ${idx + 1}, Featured`,
    duration: (180 + idx) * 1000,
  }));

  const payload = {
    props: {
      pageProps: {
        state: {
          data: {
            entity: {
              name: "Mi Mega Playlist",
              trackList,
            },
          },
        },
      },
    },
  };

  const parsed = readAllSpotifyTracks(payload);
  assert.equal(parsed.name, "Mi Mega Playlist");
  assert.equal(parsed.tracks.length, 50);
  assert.equal(parsed.tracks[0]?.artist, "Artist 1");
  assert.equal(parsed.tracks[49]?.title, "Song 50");
  assert.equal(parsed.tracks[49]?.duration, 229);
});
