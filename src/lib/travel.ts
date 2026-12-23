import { supabase } from "./supabase";

export type TravelItem = {
  id: string;
  title: string;
  date: string;
  time: string;
  kind: "activity" | "flight" | "stay";
  details: string;
};
export type PackingItem = { id: string; title: string; checked: boolean };
export type Trip = {
  id: string;
  household_id: string;
  owner_id: string;
  version: number;
  title: string;
  start_date: string | null;
  end_date: string | null;
  timezone: string;
  shared: boolean;
  participant_ids: string[];
  itinerary: TravelItem[];
  packing: PackingItem[];
  archived: boolean;
};
export type TravelService = {
  list(household: string): Promise<Trip[]>;
  save(trip: Trip): Promise<Trip>;
};
export function travelDate(timezone: string, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
export function validTravelDate(date: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    date >= "1900-01-01" &&
    date <= "2200-12-31" &&
    !Number.isNaN(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  );
}
export function tripStatus(trip: Trip, now = new Date()) {
  if (trip.archived) return "archived";
  if (!trip.start_date || !trip.end_date) return "draft";
  const today = travelDate(trip.timezone, now);
  if (today < trip.start_date) return "upcoming";
  if (today > trip.end_date) return "past";
  return "active";
}
export function activeTrips(trips: Trip[], user: string, now = new Date()) {
  return trips
    .filter(
      (t) =>
        t.participant_ids.includes(user) && tripStatus(t, now) === "active",
    )
    .sort(
      (a, b) =>
        a.start_date!.localeCompare(b.start_date!) || a.id.localeCompare(b.id),
    );
}
export function todayItinerary(trip: Trip, now = new Date()) {
  return trip.itinerary
    .filter((i) => i.date === travelDate(trip.timezone, now))
    .sort(
      (a, b) =>
        (a.time || "99:99").localeCompare(b.time || "99:99") ||
        a.id.localeCompare(b.id),
    );
}
export function nextTravelItem(trip: Trip, now = new Date()) {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: trip.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  return todayItinerary(trip, now).find((i) => i.time && i.time >= time);
}
export function newTrip(household: string, owner: string): Trip {
  return {
    id: crypto.randomUUID(),
    household_id: household,
    owner_id: owner,
    version: 0,
    title: "",
    start_date: null,
    end_date: null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    shared: false,
    participant_ids: [owner],
    itinerary: [],
    packing: [],
    archived: false,
  };
}
export function validateTrip(trip: Trip) {
  if (!trip.title.trim() || trip.title.length > 120)
    throw new Error("Give your trip a name of up to 120 characters.");
  try {
    travelDate(trip.timezone);
  } catch {
    throw new Error("Enter a valid time zone, such as Europe/Lisbon.");
  }
  if (Boolean(trip.start_date) !== Boolean(trip.end_date))
    throw new Error("Set both travel dates, or leave both blank for a draft.");
  if (
    trip.start_date &&
    trip.end_date &&
    (!validTravelDate(trip.start_date) ||
      !validTravelDate(trip.end_date) ||
      trip.end_date < trip.start_date)
  )
    throw new Error("Return must be on or after a valid departure date.");
  if (trip.itinerary.length > 300 || trip.packing.length > 200)
    throw new Error(
      "A trip supports 300 itinerary entries and 200 packing items.",
    );
  if (
    new Set(trip.itinerary.map((i) => i.id)).size !== trip.itinerary.length ||
    new Set(trip.packing.map((i) => i.id)).size !== trip.packing.length
  )
    throw new Error("Duplicate trip items are not allowed.");
  for (const item of trip.itinerary) {
    if (
      !item.title.trim() ||
      item.title.length > 120 ||
      item.details.length > 3000 ||
      !validTravelDate(item.date) ||
      !["activity", "flight", "stay"].includes(item.kind) ||
      (item.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.time))
    )
      throw new Error("Check the itinerary title, date, time and details.");
    if (
      trip.start_date &&
      trip.end_date &&
      (item.date < trip.start_date || item.date > trip.end_date)
    )
      throw new Error(
        "Itinerary dates must fall within the trip. Update entries before changing the travel dates.",
      );
  }
  if (trip.packing.some((i) => !i.title.trim() || i.title.length > 120))
    throw new Error("Packing items need a name of up to 120 characters.");
}
export function travelError(error: unknown) {
  const message =
    error instanceof Error
      ? error.message
      : ((error as { message?: string })?.message ?? "");
  if (/conflict/i.test(message))
    return "This trip changed elsewhere. Your draft is still here. Cancel editing and reload the trip before trying again.";
  if (/fetch|network|timeout|abort/i.test(message))
    return "Could not connect. Your changes are still here; try saving again.";
  if (/membership|unavailable|permission/i.test(message))
    return "Trip access is unavailable. Check your household membership and reload.";
  return message || "Travel could not complete that request. Please try again.";
}
function client() {
  if (!supabase) throw new Error("Travel is not configured.");
  return supabase;
}
export const travelService: TravelService = {
  async list(household) {
    const { data, error } = await client()
      .from("travel_trips")
      .select("*")
      .eq("household_id", household)
      .order("start_date", { ascending: true, nullsFirst: false })
      .abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    return data as Trip[];
  },
  async save(trip) {
    validateTrip(trip);
    const { data, error } = await client()
      .rpc("save_travel_trip", {
        p_household: trip.household_id,
        p_id: trip.id,
        p_version: trip.version,
        p_value: trip,
      })
      .abortSignal(AbortSignal.timeout(15000));
    if (error) throw error;
    return data as Trip;
  },
};
