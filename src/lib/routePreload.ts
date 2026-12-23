import { endPerformanceSpan, startPerformanceSpan } from "./performance";

type IdleWindow = Window & {
  requestIdleCallback?: (
    callback: () => void,
    options?: { timeout: number },
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

let notesRequest: ReturnType<typeof importNotes> | null = null;
let travelRequest: ReturnType<typeof importTravel> | null = null;

export const importNotes = () => {
  startPerformanceSpan("notes-chunk");
  return import("../pages/NotesPage").finally(() =>
    endPerformanceSpan("notes-chunk"),
  );
};
export const importTravel = () => {
  startPerformanceSpan("travel-chunk");
  return import("../pages/TravelPage").finally(() =>
    endPerformanceSpan("travel-chunk"),
  );
};

export function preloadNotes() {
  notesRequest ??= importNotes();
  return notesRequest;
}

export function preloadTravel() {
  travelRequest ??= importTravel();
  return travelRequest;
}

export function scheduleNotesPreload(delay = 1_500) {
  const host = window as IdleWindow;
  if (host.requestIdleCallback) {
    const handle = host.requestIdleCallback(() => void preloadNotes(), {
      timeout: delay,
    });
    return () => host.cancelIdleCallback?.(handle);
  }
  const handle = window.setTimeout(() => void preloadNotes(), delay);
  return () => window.clearTimeout(handle);
}
