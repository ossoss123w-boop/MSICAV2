import test from "node:test";
import assert from "node:assert/strict";
import { parseLrc, parseLrcTimestamp } from "./lyrics.ts";
import { createJamRoom, joinJamRoom, leaveJamRoom, normalizeJamCode, updateJamState } from "./jam.ts";
import { isAllowedYouTubeMediaUrl, signYtUrl, verifyYtUrl } from "./ytmusic.ts";
import { EQ_BANDS, EQ_PRESETS, computeHeadroomDb, matchPresetName } from "../src/lib/audio-eq.ts";
import { detectPlaylistSource, readAllDeezerTracks } from "./playlist-cloner.ts";
import type { Track } from "../src/lib/types.ts";

test("parseLrcTimestamp parses mm:ss.xx and mm:ss.xxx accurately", () => {
  assert.equal(parseLrcTimestamp("00:12.34"), 12340);
  assert.equal(parseLrcTimestamp("01:05.5"), 65500);
  assert.equal(parseLrcTimestamp("02:00.123"), 120123);
  assert.equal(parseLrcTimestamp("invalid"), null);
});

test("parseLrc produces sorted lyric lines with calculated endMs", () => {
  const raw = "[00:10.00] First line\n[00:15.50] Second line\n[00:22.00]";
  const lines = parseLrc(raw);
  assert.equal(lines.length, 3);
  assert.equal(lines[0]?.text, "First line");
  assert.equal(lines[0]?.timeMs, 10000);
  assert.equal(lines[0]?.endMs, 15500);
  assert.equal(lines[1]?.text, "Second line");
  assert.equal(lines[2]?.text, "♪");
});

test("Jam rooms handle host creation, guest join, state updates, and leave", () => {
  const track: Track = { id: "sc:123", title: "Test Song", artist: "Artist", duration: 180, engine: "soundcloud", scId: 123 };
  const created = createJamRoom("Alex", [track], 0, 12, true);

  assert.match(created.room.code, /^[A-Z2-9]{6}$/);
  assert.equal(normalizeJamCode(` ${created.room.code.toLowerCase()} `), created.room.code);

  const joined = joinJamRoom(created.room.code, "Sam");
  assert.ok(joined);
  assert.equal(joined.room.members.length, 2);

  const updated = updateJamState(created.room.code, created.memberId, {
    positionSec: 45,
    playing: false,
  });
  assert.ok(updated);
  assert.equal(updated.positionSec, 45);
  assert.equal(updated.playing, false);

  leaveJamRoom(created.room.code, joined.memberId);
  const afterLeave = updateJamState(created.room.code, created.memberId, { playing: true });
  assert.equal(afterLeave?.members.length, 1);

  leaveJamRoom(created.room.code, created.memberId);
  assert.equal(joinJamRoom(created.room.code, "Late"), null);
});

test("YouTube media allowlist and HMAC signatures enforce strict security", () => {
  const validUrl = "https://rr3---sn-4g5e6nsz.googlevideo.com/videoplayback?expire=999";
  assert.equal(isAllowedYouTubeMediaUrl(validUrl), true);
  assert.equal(isAllowedYouTubeMediaUrl("http://googlevideo.com/videoplayback"), false);
  assert.equal(isAllowedYouTubeMediaUrl("https://evil.example.com/stream"), false);

  const sig = signYtUrl(validUrl);
  assert.equal(verifyYtUrl(validUrl, sig), true);
  assert.equal(verifyYtUrl(validUrl, "0000"), false);
  assert.equal(verifyYtUrl("https://rr4---sn-4g5e6nsz.googlevideo.com/videoplayback?expire=999", sig), false);
});

test("10-band Equalizer exposes 10 bands, presets, and negative headroom when boosting", () => {
  assert.equal(EQ_BANDS.length, 10);
  assert.equal(EQ_PRESETS.length, 10);
  assert.equal(matchPresetName(EQ_PRESETS[0]!.gains), "Plano");
  assert.equal(computeHeadroomDb([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 0);
  assert.ok(computeHeadroomDb([6, 4, 0, 0, 0, 0, 0, 0, 0, 0]) < 0);
});

test("detectPlaylistSource recognizes Spotify, YouTube, SoundCloud, Deezer, and Apple Music and rejects unsafe hosts", () => {
  assert.deepEqual(detectPlaylistSource("https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=123"), {
    platform: "spotify",
    kind: "playlist",
    id: "37i9dQZF1DXcBWIGoYBM5M",
  });
  assert.deepEqual(detectPlaylistSource("https://open.spotify.com/album/4yP0hdKOZPNshxUOjY0cZj"), {
    platform: "spotify",
    kind: "album",
    id: "4yP0hdKOZPNshxUOjY0cZj",
  });
  assert.deepEqual(detectPlaylistSource("https://music.youtube.com/playlist?list=RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs"), {
    platform: "youtube",
    listId: "RDCLAK5uy_kmPRjHDECIcuVwnKsx2Ng7fyNgFKWNJFs",
  });
  assert.deepEqual(detectPlaylistSource("https://soundcloud.com/hard-music-entertainment/sets/novedades-verano-2-2"), {
    platform: "soundcloud",
    url: "https://soundcloud.com/hard-music-entertainment/sets/novedades-verano-2-2",
  });
  assert.deepEqual(detectPlaylistSource("https://www.deezer.com/es/playlist/908622995"), {
    platform: "deezer",
    kind: "playlist",
    id: "908622995",
    url: "https://www.deezer.com/es/playlist/908622995",
  });
  assert.deepEqual(detectPlaylistSource("https://music.apple.com/us/album/un-verano-sin-ti/1622045624"), {
    platform: "apple",
    kind: "album",
    id: "1622045624",
    url: "https://music.apple.com/us/album/un-verano-sin-ti/1622045624",
  });
  assert.equal(detectPlaylistSource("https://169.254.169.254/latest/meta-data"), null);
  assert.equal(detectPlaylistSource("javascript:alert(1)"), null);
});

test("readAllDeezerTracks extracts all playlist tracks beyond 10 cleanly", () => {
  const rows = Array.from({ length: 35 }, (_, i) => ({
    title: `Track ${i + 1}`,
    artist: { name: `Artist ${i + 1}` },
    duration: 180 + i,
  }));
  const parsed = readAllDeezerTracks({ title: "Full Deezer List", tracks: { data: rows } });
  assert.equal(parsed.name, "Full Deezer List");
  assert.equal(parsed.tracks.length, 35);
  assert.equal(parsed.tracks[34]?.title, "Track 35");
});
