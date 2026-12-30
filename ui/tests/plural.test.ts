import assert from "node:assert/strict";
import test from "node:test";
import { headsWord } from "../src/utils/plural.ts";

test("Russian counting words", () => {
  const words = [1, 2, 5, 11, 12, 21, 24, 111, 122].map(headsWord);
  assert.deepEqual(words, ["прибор", "прибора", "приборов", "приборов", "приборов", "прибор", "прибора", "приборов", "прибора"]);
});
