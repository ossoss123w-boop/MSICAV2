import test from "node:test";
import assert from "node:assert/strict";
import {
  buildMediaPositionState,
  clampSeekPosition,
  computeNextIndex,
  computePrevAction,
  extractSoundCloudId,
  formatTime,
  isNativeAudioTrack,
  shuffleQueuePreservingCurrent,
  toAbsoluteArtworkUrl,
} from "./playback-logic.ts";
import type { Track } from "./types.ts";

const scTrack = (id: number): Track => ({
  id: `sc:${id}`,
  scId: id,
  title: `Track ${id}`,
  artist: "Artist",
  duration: 180,
  engine: "soundcloud",
});

test("formatTime handles seconds, minutes, hours, and invalid inputs", () => {
  assert.equal(formatTime(0), "0:00");
  assert.equal(formatTime(65), "1:05");
  assert.equal(formatTime(3661), "1:01:01");
  assert.equal(formatTime(-5), "0:00");
  assert.equal(formatTime(Number.NaN), "0:00");
});

test("extractSoundCloudId and isNativeAudioTrack detect SoundCloud background tracks", () => {
  assert.equal(extractSoundCloudId(scTrack(155876731)), 155876731);
  assert.equal(extractSoundCloudId({ id: "sc:999", title: "X", artist: "Y", duration: 100 }), 999);
  assert.equal(extractSoundCloudId({ id: "4NRXx6U8ABQ", title: "X", artist: "Y", duration: 100, engine: "youtube" }), null);

  assert.equal(isNativeAudioTrack(scTrack(155876731)), true);
  assert.equal(isNativeAudioTrack({ id: "4NRXx6U8ABQ", title: "X", artist: "Y", duration: 100, engine: "youtube" }), false);
  assert.equal(isNativeAudioTrack(null), false);
});

test("clampSeekPosition bounds within [0, duration]", () => {
  assert.equal(clampSeekPosition(-10, 120), 0);
  assert.equal(clampSeekPosition(45, 120), 45);
  assert.equal(clampSeekPosition(200, 120), 120);
  assert.equal(clampSeekPosition(50, 0), 50);
});

test("computeNextIndex respects repeat modes", () => {
  assert.deepEqual(computeNextIndex(0, 3, "off"), { action: "play", nextIndex: 1 });
  assert.deepEqual(computeNextIndex(2, 3, "off"), { action: "stop" });
  assert.deepEqual(computeNextIndex(2, 3, "all"), { action: "play", nextIndex: 0 });
  assert.deepEqual(computeNextIndex(0, 0, "all"), { action: "stop" });
});

test("computePrevAction restarts after 3s and wraps to last track at index 0", () => {
  assert.deepEqual(computePrevAction(4.2, 1, 3), { action: "restart" });
  assert.deepEqual(computePrevAction(2.5, 1, 3), { action: "play", prevIndex: 0 });
  assert.deepEqual(computePrevAction(1.0, 0, 3), { action: "play", prevIndex: 2 });
  assert.deepEqual(computePrevAction(0, 0, 0), { action: "none" });
});

test("shuffleQueuePreservingCurrent keeps active track at index 0", () => {
  const q = [scTrack(1), scTrack(2), scTrack(3), scTrack(4)];
  const shuffled = shuffleQueuePreservingCurrent(q, 2, () => 0.25);
  assert.equal(shuffled.index, 0);
  assert.equal(shuffled.queue[0]?.id, "sc:3");
  assert.equal(shuffled.queue.length, 4);
});

test("buildMediaPositionState clamps position safely below duration", () => {
  assert.equal(buildMediaPositionState(10, 0), null);
  assert.deepEqual(buildMediaPositionState(200, 180), {
    duration: 180,
    playbackRate: 1,
    position: 179.95,
  });
  assert.deepEqual(buildMediaPositionState(-2, 180), {
    duration: 180,
    playbackRate: 1,
    position: 0,
  });
});

test("toAbsoluteArtworkUrl resolves relative PWA paths to absolute URLs", () => {
  assert.equal(toAbsoluteArtworkUrl("/pwa-512x512.png", "https://example.com"), "https://example.com/pwa-512x512.png");
  assert.equal(
    toAbsoluteArtworkUrl("https://i1.sndcdn.com/artworks-abc-t500x500.jpg", "https://example.com"),
    "https://i1.sndcdn.com/artworks-abc-t500x500.jpg",
  );
});
