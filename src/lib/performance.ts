const prefix = "nomarion";

export type PerformanceSpan =
  | "app-first-frame"
  | "auth-restore"
  | "household-bootstrap"
  | "notes-chunk"
  | "travel-chunk";

export function startPerformanceSpan(span: PerformanceSpan) {
  if (typeof performance === "undefined" || !performance.mark) return;
  performance.mark(`${prefix}:${span}:start`);
}

export function endPerformanceSpan(span: PerformanceSpan) {
  if (typeof performance === "undefined" || !performance.mark) return;
  const start = `${prefix}:${span}:start`;
  const end = `${prefix}:${span}:end`;
  performance.mark(end);
  try {
    performance.measure(`${prefix}:${span}`, start, end);
  } catch {
    // A missing start mark should never affect application behavior.
  }
}
