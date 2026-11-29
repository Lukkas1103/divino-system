import { describe, expect, it } from "vitest";
import { buildTodaySaoPauloISO, extractTimeHHMM, minutesUntil } from "./datetime";

describe("datetime utilities", () => {
  it("builds an ISO string with explicit timezone offset for Sao Paulo", () => {
    const ref = new Date("2026-11-29T15:00:00Z");
    const iso = buildTodaySaoPauloISO("18:30", ref);
    expect(iso).toMatch(/^2026-11-29T18:30:00[+-]\d{2}:\d{2}$/);
    expect(extractTimeHHMM(iso)).toBe("18:30");
  });

  it("rejects malformed times", () => {
    expect(buildTodaySaoPauloISO("25:00")).toBeNull();
    expect(buildTodaySaoPauloISO("abc")).toBeNull();
  });

  it("computes remaining minutes accurately", () => {
    const now = Date.parse("2026-11-29T15:00:00Z");
    expect(minutesUntil("2026-11-29T15:45:00Z", now)).toBe(45);
  });
});
