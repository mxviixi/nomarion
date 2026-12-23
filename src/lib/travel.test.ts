import { describe, expect, it } from "vitest";
import {
  activeTrips,
  newTrip,
  nextTravelItem,
  todayItinerary,
  tripStatus,
  validateTrip,
} from "./travel";

const trip = () => ({
  ...newTrip("household", "owner"),
  title: "Lisbon",
  timezone: "Europe/Lisbon",
  start_date: "2026-10-12",
  end_date: "2026-10-17",
});
describe("Travel dates and participation", () => {
  it("includes departure and return days in the trip zone, independent of device date", () => {
    const t = trip();
    expect(tripStatus(t, new Date("2026-10-11T22:59:59Z"))).toBe("upcoming");
    expect(tripStatus(t, new Date("2026-10-11T23:00:00Z"))).toBe("active");
    expect(tripStatus(t, new Date("2026-10-17T22:59:59Z"))).toBe("active");
    expect(tripStatus(t, new Date("2026-10-17T23:00:00Z"))).toBe("past");
  });
  it("excludes drafts, archived trips and other people's trips from the automatic view", () => {
    const t = trip(),
      now = new Date("2026-10-12T12:00:00Z");
    expect(
      activeTrips(
        [
          t,
          { ...t, id: "other", participant_ids: ["other"] },
          { ...t, id: "archive", archived: true },
          { ...t, id: "draft", start_date: null, end_date: null },
        ],
        "owner",
        now,
      ),
    ).toEqual([t]);
  });
  it("orders overlapping active trips deterministically", () => {
    const t = trip();
    expect(
      activeTrips(
        [
          { ...t, id: "b" },
          { ...t, id: "a" },
        ],
        "owner",
        new Date("2026-10-12T12:00:00Z"),
      ).map((t) => t.id),
    ).toEqual(["a", "b"]);
  });
  it("shows only today's events and chooses a future timed item, never yesterday or an expired flight", () => {
    const t = {
      ...trip(),
      itinerary: [
        {
          id: "old",
          title: "Old flight",
          date: "2026-10-11",
          time: "23:00",
          kind: "flight" as const,
          details: "",
        },
        {
          id: "morning",
          title: "Walk",
          date: "2026-10-12",
          time: "09:00",
          kind: "activity" as const,
          details: "",
        },
        {
          id: "flex",
          title: "Explore",
          date: "2026-10-12",
          time: "",
          kind: "activity" as const,
          details: "",
        },
        {
          id: "stay",
          title: "Check in",
          date: "2026-10-12",
          time: "15:00",
          kind: "stay" as const,
          details: "",
        },
      ],
    };
    const now = new Date("2026-10-12T12:00:00Z");
    expect(todayItinerary(t, now).map((i) => i.id)).toEqual([
      "morning",
      "stay",
      "flex",
    ]);
    expect(nextTravelItem(t, now)?.id).toBe("stay");
    expect(nextTravelItem(t, new Date("2026-10-12T20:00:00Z"))).toBeUndefined();
  });
  it("rejects impossible dates, reversed ranges, partial dates and invalid time zones", () => {
    for (const patch of [
      { start_date: "2026-02-30" },
      { end_date: "2026-10-11" },
      { end_date: null },
      { timezone: "Moon/Base" },
    ])
      expect(() => validateTrip({ ...trip(), ...patch })).toThrow();
    expect(() =>
      validateTrip({ ...trip(), start_date: null, end_date: null }),
    ).not.toThrow();
  });
});
