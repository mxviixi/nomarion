export type HomeItem = {
  id: string;
  household_id: string;
  kind: "thing" | "supply";
  name: string;
  location: string;
  category: string;
  notes: string;
  model: string;
  serial: string;
  purchased_on: string | null;
  warranty_until: string | null;
  product_url: string;
  unit: string;
  balance: number;
  minimum: number;
  target: number;
  lead_days: number;
  version: number;
  archived_at: string | null;
  created_by: string;
  updated_at: string;
};
export type HomePlan = {
  id: string;
  household_id: string;
  kind: "maintenance" | "restock" | "stocktake" | "replacement_review";
  title: string;
  item_id: string | null;
  location: string;
  instructions: string;
  assignee: string | null;
  repeat_unit: "none" | "days" | "weeks" | "months" | "years";
  repeat_every: number;
  repeat_mode: "completion" | "fixed";
  anchor: string | null;
  quantity: number;
  paused: boolean;
  archived_at: string | null;
  version: number;
};
export type HomeOccurrence = {
  id: string;
  household_id: string;
  plan_id: string;
  sequence: number;
  nominal_date: string | null;
  due_date: string | null;
  status: "open" | "completed" | "skipped";
  version: number;
};
export type HomeEvent = {
  id: string;
  household_id: string;
  occurrence_id: string | null;
  plan_id: string | null;
  item_id: string | null;
  kind: string;
  title: string;
  performed_on: string;
  note: string;
  cost: number | null;
  currency: string;
  actor_id: string;
  created_at: string;
  missed: number;
  correction_of: string | null;
};
export type HomeMovement = {
  id: string;
  item_id: string;
  event_id: string;
  quantity: number;
  reason: string;
  created_at: string;
};
export type HomeSupply = { plan_id: string; item_id: string; quantity: number };
export type HomeSettings = {
  timezone: string;
  currency: string;
  version: number;
};
export type HomeData = {
  settings: HomeSettings | null;
  items: HomeItem[];
  plans: HomePlan[];
  occurrences: HomeOccurrence[];
  supplies: HomeSupply[];
  events: HomeEvent[];
  movements: HomeMovement[];
};
export type HomeOperation =
  | "settings"
  | "item_save"
  | "item_archive"
  | "plan_save"
  | "plan_state"
  | "reschedule"
  | "stock"
  | "complete"
  | "skip"
  | "correct";
export type HomePayload = Record<string, unknown>;
export type HomeService = {
  load: (household: string) => Promise<HomeData>;
  mutate: (
    household: string,
    request: string,
    operation: HomeOperation,
    data: HomePayload,
  ) => Promise<{ id?: string; next_date?: string | null }>;
  subscribe: (household: string, refresh: () => void) => () => void;
};
export const homeKinds: Record<HomePlan["kind"], string> = {
  maintenance: "Maintenance",
  restock: "Restock",
  stocktake: "Stocktake",
  replacement_review: "Replacement review",
};
