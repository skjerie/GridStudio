import test from "node:test";
import assert from "node:assert/strict";
import { matchShow, type ShowInfo } from "../src/utils/shows.ts";

const show = (id: string, ...consoleShows: string[]): ShowInfo => ({ id, name: id, consoleShows, grids: 1, heads: 0, saved: "" });

test("the console's show is recognised by its name", () => {
  const shows = [show("a", "Tour", "tour day 2"), show("b", "Club")];
  assert.deepEqual(matchShow("TOUR DAY 2", "a", shows), { kind: "mine" });
  assert.deepEqual(matchShow("club", "a", shows), { kind: "other", show: shows[1] });
  assert.deepEqual(matchShow("Festival", "a", shows), { kind: "new" });
});

test("a show that has met no console show takes only a free one", () => {
  const shows = [show("a", "Tour"), show("b")];
  assert.deepEqual(matchShow("Festival", "b", shows), { kind: "claim" });
  assert.equal(matchShow("Tour", "b", shows).kind, "other");
});

test("a console that does not tell its show changes nothing", () => {
  assert.deepEqual(matchShow("", "a", [show("a", "Tour")]), { kind: "mine" });
});
