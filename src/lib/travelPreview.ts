import {
  newTrip,
  travelDate,
  validateTrip,
  type TravelService,
  type Trip,
} from "./travel";

export function createTravelPreview() {
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = travelDate(timezone);
  const end = new Date(`${today}T12:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 5);
  const sample: Trip = {
    ...newTrip("preview", "alex"),
    title: "Lisbon",
    timezone,
    start_date: today,
    end_date: end.toISOString().slice(0, 10),
    shared: true,
    participant_ids: ["alex", "sam"],
    version: 1,
    itinerary: [
      {
        id: "flight",
        title: "Fly to Lisbon",
        date: today,
        time: "10:30",
        kind: "flight",
        details:
          "Example Air · EA 204\nMadrid → Lisbon\nBooking reference: SAMPLE",
      },
      {
        id: "hotel",
        title: "Check in at Casa do Jardim",
        date: today,
        time: "15:00",
        kind: "stay",
        details: "5 nights · Sample booking\nCheck-in from 15:00",
      },
      {
        id: "dinner",
        title: "Dinner in Alfama",
        date: today,
        time: "18:30",
        kind: "activity",
        details: "Flexible · No booking needed",
      },
    ],
    packing: [
      { id: "passport", title: "Passport", checked: true },
      { id: "charger", title: "Phone charger", checked: false },
    ],
  };
  let trips = [sample];
  let failNext = false;
  const service: TravelService = {
    async list() {
      return structuredClone(trips);
    },
    async save(trip) {
      if (failNext) {
        failNext = false;
        throw new Error("Network unavailable");
      }
      validateTrip(trip);
      const existing = trips.find((t) => t.id === trip.id);
      if (existing && existing.version !== trip.version)
        throw new Error("Trip edit conflict");
      const saved = structuredClone({ ...trip, version: trip.version + 1 });
      trips = [...trips.filter((t) => t.id !== trip.id), saved];
      return saved;
    },
  };
  return {
    service,
    failNextSave() {
      failNext = true;
    },
  };
}
