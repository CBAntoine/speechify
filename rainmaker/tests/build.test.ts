import { test } from "node:test";
import assert from "node:assert/strict";
import { BUILD, isNewerBuild, onReturn } from "../src/lib/build.ts";

const MINE = "abc123def456";
const NEWER = "999999999999";

test("an unstamped build (local development) never sees an update", () => {
  assert.equal(BUILD, "");
  assert.equal(isNewerBuild("", NEWER), false);
  assert.equal(isNewerBuild("", ""), false);
  assert.equal(onReturn("", NEWER, false), "sync");
});

test("a different stamp on the server means a newer version is live", () => {
  assert.equal(isNewerBuild(MINE, NEWER), true);
  assert.equal(isNewerBuild(MINE, MINE), false);
});

test("a missing or malformed answer is not an update", () => {
  for (const live of ["", undefined, null, 42, {}, [NEWER]]) {
    assert.equal(isNewerBuild(MINE, live), false, JSON.stringify(live));
    assert.equal(onReturn(MINE, live, false), "sync", JSON.stringify(live));
  }
});

test("back on screen: same build syncs data, a newer build reloads, unless the page is in use", () => {
  assert.equal(onReturn(MINE, MINE, false), "sync");
  assert.equal(onReturn(MINE, MINE, true), "sync", "being busy never stops a plain data refresh");
  assert.equal(onReturn(MINE, NEWER, false), "reload");
  assert.equal(onReturn(MINE, NEWER, true), "offer", "something typed or running is never reloaded away");
});

test("a reload is tried once per build: if it didn't help, the app is left alone", () => {
  assert.equal(onReturn(MINE, NEWER, false, null), "reload");
  assert.equal(onReturn(MINE, NEWER, false, NEWER), "sync", "already reloaded for this build and still behind: don't loop");
  assert.equal(onReturn(MINE, NEWER, true, NEWER), "sync", "nor keep offering it");
  assert.equal(onReturn(MINE, "aaaaaaaaaaaa", false, NEWER), "reload", "a later build is a new reason");
});
