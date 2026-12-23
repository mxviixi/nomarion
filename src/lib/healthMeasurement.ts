import type { HealthObservationKind } from "./healthTypes";

export function formatHealthMeasurement(
  kind: HealthObservationKind,
  primary: number | string | null,
  secondary: number | string | null,
  text: string,
  unit: string,
) {
  if (text) return text;
  if (
    kind === "height" &&
    unit === "in" &&
    primary !== null &&
    primary !== ""
  ) {
    const total = Number(primary);
    return `${Math.floor(total / 12)} ft ${Number((total % 12).toFixed(6))} in`;
  }
  return `${primary ?? ""}${secondary == null || secondary === "" ? "" : `/${secondary}`} ${unit}`.trim();
}
