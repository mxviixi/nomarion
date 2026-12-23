import { supabase } from "./supabase";
import type { HomeData, HomeService } from "./homeTypes";
const tables = {
  items: "home_items",
  plans: "home_plans",
  occurrences: "home_occurrences",
  supplies: "home_plan_supplies",
  events: "home_events",
  movements: "home_stock_movements",
} as const;
function client() {
  if (!supabase) throw new Error("Home is not configured.");
  return supabase;
}
export const homeService: HomeService = {
  async load(household) {
    const db = client();
    const member = await db
      .rpc("is_household_member", { p_household_id: household })
      .abortSignal(AbortSignal.timeout(15000));
    if (member.error) throw member.error;
    if (!member.data) throw new Error("ACCESS_DENIED");
    const settings = await db
      .from("home_settings")
      .select("*")
      .eq("household_id", household)
      .abortSignal(AbortSignal.timeout(15000))
      .maybeSingle();
    if (settings.error) throw settings.error;
    const result: HomeData = {
      settings: settings.data,
      items: [],
      plans: [],
      occurrences: [],
      supplies: [],
      events: [],
      movements: [],
    };
    await Promise.all(
      Object.entries(tables)
        .filter(([key]) => key !== "movements")
        .map(async ([key, table]) => {
          // Page full household catalog in bounded requests; history is explicitly recent.
          const records: unknown[] = [];
          const history = key === "events";
          for (let offset = 0; ; offset += 500) {
            let query = db
              .from(table)
              .select("*")
              .eq("household_id", household);
            if (key === "occurrences") query = query.eq("status", "open");
            query =
              key === "supplies"
                ? query.order("plan_id").order("item_id")
                : query.order(history ? "created_at" : "id", {
                    ascending: !history,
                  });
            if (history) query = query.order("id");
            const { data, error } = await query
              .range(offset, offset + (history ? 99 : 499))
              .abortSignal(AbortSignal.timeout(15000));
            if (error) throw error;
            records.push(...data);
            if (history || data.length < 500) break;
            if (offset >= 9500)
              throw new Error(
                "Home has more than 10,000 records. Narrowing large workspaces is not supported yet.",
              );
          }
          Object.assign(result, { [key]: records });
        }),
    );
    if (result.events.length) {
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await db
          .from("home_stock_movements")
          .select("*")
          .eq("household_id", household)
          .in(
            "event_id",
            result.events.map((e) => e.id),
          )
          .order("id")
          .range(offset, offset + 499)
          .abortSignal(AbortSignal.timeout(15000));
        if (error) throw error;
        result.movements.push(...data);
        if (data.length < 500) break;
      }
    }
    const verified = await db
      .rpc("is_household_member", { p_household_id: household })
      .abortSignal(AbortSignal.timeout(15000));
    if (verified.error) throw verified.error;
    if (!verified.data) throw new Error("ACCESS_DENIED");
    return result;
  },
  async mutate(household, request, operation, data) {
    const result = await client()
      .rpc("mutate_home", {
        p_household: household,
        p_request: request,
        p_operation: operation,
        p_data: data,
      })
      .abortSignal(AbortSignal.timeout(20000));
    if (result.error) throw result.error;
    return result.data;
  },
  subscribe(household, refresh) {
    const db = client();
    const channel = db.channel(`home:${household}:${crypto.randomUUID()}`);
    for (const table of [
      "home_items",
      "home_plans",
      "home_occurrences",
      "home_events",
      "home_settings",
    ])
      channel.on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table,
          filter: `household_id=eq.${household}`,
        },
        refresh,
      );
    channel.subscribe();
    return () => {
      void db.removeChannel(channel);
    };
  },
};
export function homeError(error: unknown) {
  const message =
    error && typeof error === "object" && "message" in error
      ? String(error.message)
      : "Could not save. Please retry.";
  if (message.includes("CONFLICT"))
    return "Someone changed this record. Your input is preserved. Close and reopen it to review the latest values before saving again.";
  if (message.includes("INSUFFICIENT_STOCK"))
    return "Not enough stock. Correct the physical count or the quantity actually used, then try again.";
  if (message.includes("ACCESS_DENIED"))
    return "Household access ended. Home data is no longer available.";
  if (message.includes("home_one_restock"))
    return "This supply already has a restock plan. Open it to change the date or quantity.";
  return message;
}
