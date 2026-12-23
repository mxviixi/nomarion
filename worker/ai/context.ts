import type { SupabaseClient } from "@supabase/supabase-js";
import {
  FIELDS,
  validatePlan,
  calculatePlan,
  type Plan,
} from "../../src/lib/finance";
import {
  aggregateProfiles,
  type FinancialProfile,
} from "../../src/lib/memberFinance";
import { ApiError } from "../platform";
export async function householdContext(
  db: SupabaseClient,
  household: string,
  user: string,
  includeActions = false,
) {
  const [
    house,
    profiles,
    members,
    fitness,
    homePlans,
    homeOccurrences,
    notes,
    homeSettings,
    lifeInbox,
    lifeRoutines,
    lifeReminders,
    lifeCapacity,
  ] = await Promise.all([
    db.from("households").select("id,name").eq("id", household).single(),
    db
      .from("financial_profiles")
      .select("user_id,plan,updated_at,version")
      .eq("household_id", household)
      .limit(50),
    db
      .from("household_members")
      .select("user_id,profile:profiles(display_name)")
      .eq("household_id", household)
      .limit(50),
    includeActions
      ? db
          .from("fitness_entries")
          .select("id,kind,title,date,minutes,version")
          .eq("household_id", household)
          .order("date", { ascending: false })
          .limit(40)
      : Promise.resolve({ data: [], error: null }),
    includeActions
      ? db
          .from("home_plans")
          .select("id,title,kind,version,paused,archived_at")
          .eq("household_id", household)
          .is("archived_at", null)
          .limit(50)
      : Promise.resolve({ data: [], error: null }),
    includeActions
      ? db
          .from("home_occurrences")
          .select("id,plan_id,due_date,version,status")
          .eq("household_id", household)
          .eq("status", "open")
          .limit(50)
      : Promise.resolve({ data: [], error: null }),
    // Titles and revisions are sufficient to target an append. Note bodies stay out of broad AI context.
    includeActions
      ? db
          .from("household_notes")
          .select("id,title,revision,archived_at")
          .eq("household_id", household)
          .is("archived_at", null)
          .limit(50)
      : Promise.resolve({ data: [], error: null }),
    includeActions
      ? db
          .from("home_settings")
          .select("timezone")
          .eq("household_id", household)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    includeActions
      ? db
          .from("life_inbox_items")
          .select(
            "id,household_id,owner_id,title,scheduled_date,scheduled_time,state,visibility,version",
          )
          .eq("household_id", household)
          .eq("owner_id", user)
          .order("updated_at", { ascending: false })
          .limit(25)
      : Promise.resolve({ data: [], error: null }),
    includeActions
      ? db
          .from("life_routines")
          .select(
            "id,household_id,owner_id,title,visibility,estimated_minutes,recurrence,version",
          )
          .eq("household_id", household)
          .eq("owner_id", user)
          .is("archived_at", null)
          .order("updated_at", { ascending: false })
          .limit(25)
      : Promise.resolve({ data: [], error: null }),
    includeActions
      ? db
          .from("life_reminders")
          .select(
            "id,household_id,owner_id,source,source_id,due_at,state,version",
          )
          .eq("household_id", household)
          .eq("owner_id", user)
          .neq("state", "cleared")
          .order("due_at", { ascending: true })
          .limit(25)
      : Promise.resolve({ data: [], error: null }),
    includeActions
      ? db
          .from("life_daily_capacity")
          .select("household_id,owner_id,max_items,max_minutes,version")
          .eq("household_id", household)
          .eq("owner_id", user)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (
    [
      house,
      profiles,
      members,
      fitness,
      homePlans,
      homeOccurrences,
      notes,
      homeSettings,
      lifeInbox,
      lifeRoutines,
      lifeReminders,
      lifeCapacity,
    ].some((r) => r.error)
  )
    throw new ApiError("NOT_FOUND", 404);
  return {
    household: house.data,
    members: members.data,
    profiles: profiles.data,
    aggregate: aggregateProfiles(profiles.data as FinancialProfile[]),
    fitness: fitness.data,
    home: {
      plans: homePlans.data,
      occurrences: homeOccurrences.data,
      timezone: homeSettings.data?.timezone ?? null,
    },
    notes: notes.data,
    life: boundedLifeContext(household, user, {
      inbox: lifeInbox.data ?? [],
      routines: lifeRoutines.data ?? [],
      reminders: lifeReminders.data ?? [],
      capacity: lifeCapacity.data,
    }),
    fetched_at: new Date().toISOString(),
    unavailable: ["travel", "health", "design"],
    saved_values_only: true,
  };
}

type LifeContextRows = {
  inbox: any[];
  routines: any[];
  reminders: any[];
  capacity: any;
};
export function boundedLifeContext(
  household: string,
  user: string,
  rows: LifeContextRows,
) {
  const own = (values: any[]) =>
    values
      .filter(
        (value) => value.household_id === household && value.owner_id === user,
      )
      .slice(0, 25);
  return {
    inbox: own(rows.inbox).map(
      ({
        id,
        title,
        scheduled_date,
        scheduled_time,
        state,
        visibility,
        version,
      }) => ({
        id,
        title,
        scheduled_date,
        scheduled_time,
        state,
        visibility,
        version,
      }),
    ),
    routines: own(rows.routines).map(
      ({ id, title, visibility, estimated_minutes, recurrence, version }) => ({
        id,
        title,
        visibility,
        estimated_minutes,
        recurrence,
        version,
      }),
    ),
    reminders: own(rows.reminders)
      .filter((value) => value.state !== "cleared")
      .map(({ id, source, source_id, due_at, state, version }) => ({
        id,
        source,
        source_id,
        due_at,
        state,
        version,
      })),
    capacity:
      rows.capacity?.household_id === household &&
      rows.capacity?.owner_id === user
        ? {
            max_items: rows.capacity.max_items,
            max_minutes: rows.capacity.max_minutes,
            version: rows.capacity.version,
          }
        : null,
  };
}
const patchSchema = {
  type: "object",
  properties: Object.fromEntries(
    FIELDS.map((f) => [f.key, { type: ["number", "null"] }]),
  ),
  required: FIELDS.map((f) => f.key),
  additionalProperties: false,
};
export const financeTools = [
  {
    type: "function",
    name: "compare_finance_scenarios",
    description:
      "Calculate up to five hypothetical scenarios for the current user's saved financial plan. No changes are saved. Set unchanged fields to null.",
    strict: true,
    parameters: {
      type: "object",
      properties: {
        scenarios: {
          type: "array",
          maxItems: 5,
          items: {
            type: "object",
            properties: { name: { type: "string" }, patch: patchSchema },
            required: ["name", "patch"],
            additionalProperties: false,
          },
        },
      },
      required: ["scenarios"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "propose_finance_update",
    description:
      "Prepare a change to the current user's saved financial plan for explicit review. This does not save. Set unchanged fields to null.",
    strict: true,
    parameters: {
      type: "object",
      properties: { patch: patchSchema },
      required: ["patch"],
      additionalProperties: false,
    },
  },
];
const nullableUuid = { type: ["string", "null"] };
export const actionTools = [
  {
    type: "function",
    name: "propose_life_capacity",
    strict: true,
    description:
      "Propose updating the current user's daily planning capacity only when explicitly requested. Use the exact saved version and always require review.",
    parameters: {
      type: "object",
      properties: {
        max_items: { type: "integer" },
        max_minutes: { type: "integer" },
        expected_version: { type: "integer" },
      },
      required: ["max_items", "max_minutes", "expected_version"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "propose_life_inbox",
    strict: true,
    description:
      "Propose adding one personal Inbox item only when the user explicitly asks to capture or remember it. This always requires review and never saves directly. Dates and times must be explicit or null.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        details: { type: "string" },
        scheduled_date: { type: ["string", "null"] },
        scheduled_time: { type: ["string", "null"] },
        timezone: { type: "string" },
        estimated_minutes: { type: ["integer", "null"] },
      },
      required: [
        "title",
        "details",
        "scheduled_date",
        "scheduled_time",
        "timezone",
        "estimated_minutes",
      ],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "propose_fitness_workout",
    strict: true,
    description:
      "Propose logging one completed workout only when the user explicitly asks to save it. Never use for a hypothetical or question.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        date: { type: "string" },
        minutes: { type: "integer" },
        details: { type: "string" },
        source_plan: nullableUuid,
      },
      required: ["title", "date", "minutes", "details", "source_plan"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "propose_home_task",
    strict: true,
    description:
      "Propose a one-time household maintenance task only when the user explicitly asks to create it. Dates must be explicit or clarified.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        due_date: { type: ["string", "null"] },
        location: { type: "string" },
        instructions: { type: "string" },
        item_id: nullableUuid,
        assignee: nullableUuid,
      },
      required: [
        "title",
        "due_date",
        "location",
        "instructions",
        "item_id",
        "assignee",
      ],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "propose_home_reschedule",
    strict: true,
    description:
      "Propose changing the due date of one unambiguous open Home task. Ask for clarification when titles match more than once.",
    parameters: {
      type: "object",
      properties: {
        plan_id: { type: "string" },
        plan_version: { type: "integer" },
        occurrence_version: { type: "integer" },
        due_date: { type: "string" },
      },
      required: ["plan_id", "plan_version", "occurrence_version", "due_date"],
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "propose_note_append",
    strict: true,
    description:
      "Propose appending a block to one unambiguous existing note. Ask for clarification when titles match more than once; never replace note content.",
    parameters: {
      type: "object",
      properties: {
        note_id: { type: "string" },
        expected_revision: { type: "integer" },
        kind: { type: "string", enum: ["text", "bullet", "check"] },
        text: { type: "string" },
        block_id: nullableUuid,
      },
      required: ["note_id", "expected_revision", "kind", "text", "block_id"],
      additionalProperties: false,
    },
  },
];
export function patchedPlan(plan: Plan, patch: unknown): Plan {
  if (!patch || typeof patch !== "object" || Array.isArray(patch))
    throw new ApiError("INVALID_PLAN");
  const next = { ...plan };
  for (const [key, value] of Object.entries(patch)) {
    if (!FIELDS.some((f) => f.key === key)) throw new ApiError("INVALID_PLAN");
    if (value === null) continue;
    if (typeof value !== "number" || !Number.isFinite(value))
      throw new ApiError("INVALID_PLAN");
    next[key as keyof Plan] = value;
  }
  if (validatePlan(next)) throw new ApiError("INVALID_PLAN");
  return next;
}
export function scenarioResults(plan: Plan, scenarios: unknown) {
  if (!Array.isArray(scenarios) || scenarios.length < 1 || scenarios.length > 5)
    throw new ApiError("INVALID_SCENARIOS");
  return scenarios.map((s) => {
    if (typeof s?.name !== "string" || s.name.length > 80)
      throw new ApiError("INVALID_SCENARIOS");
    const next = patchedPlan(plan, s.patch);
    const result = calculatePlan(next);
    return {
      name: s.name,
      inputs: next,
      targets: result.targets,
      freeCash: result.freeCash,
      reserveGap: result.reserveGap,
    };
  });
}
