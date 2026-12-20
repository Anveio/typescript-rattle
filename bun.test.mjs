import {expect, test} from "bun:test";
import "./register.mjs";

// Registration must precede the import of the first Rattle file.
const {frame_count} = await import("./src/cuts.rt");

test("Bun loads named functions and their contract metadata", () => {
  expect(frame_count.requires).toBe("first < end");
  const args = frame_count.check(2, 32);
  expect(args).toEqual([2, 32]);
  expect(Object.isFrozen(args)).toBe(true);
  expect(frame_count(...args)).toBe(30);
  expect(frame_count(0, 4294967295)).toBe(4294967295);
});

test("dynamic inputs still obey the declared bounds", () => {
  for (const fn of [frame_count, frame_count.check]) {
    expect(() => fn(2, 2)).toThrow(/requires \{ first < end \}/);
    expect(() => fn(32, 2)).toThrow(/requires \{ first < end \}/);
    for (const invalid of [-1, 0.5, NaN, Infinity, 4294967296, "0"]) {
      expect(() => fn(invalid, 32)).toThrow(/expected u32 arguments/);
    }
  }
});
