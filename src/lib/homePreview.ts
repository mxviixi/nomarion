import { homeToday, nextHomeDate } from "./homeSchedule";
import type { HomeData, HomeItem, HomePlan, HomeService } from "./homeTypes";
export function createHomePreview(onFailure?: () => void) {
  const today = homeToday("America/Chicago");
  const item = (
    id: string,
    name: string,
    kind: HomeItem["kind"],
  ): HomeItem => ({
    id,
    household_id: "preview",
    name,
    kind,
    location: "Utility closet",
    category: "Household",
    notes: "Fictional preview item.",
    model: "",
    serial: "",
    purchased_on: null,
    warranty_until: null,
    product_url: "",
    unit: "each",
    balance: kind === "supply" ? 2 : 0,
    minimum: 1,
    target: 3,
    lead_days: 3,
    version: 1,
    archived_at: null,
    created_by: "alex",
    updated_at: new Date().toISOString(),
  });
  const plan: HomePlan = {
    id: "filter-plan",
    household_id: "preview",
    kind: "maintenance",
    title: "Replace hallway air filter",
    item_id: "hvac",
    location: "Hallway",
    instructions:
      "Check the model and fit before replacing. Confirm the service interval against the equipment manual.",
    assignee: "alex",
    repeat_unit: "months",
    repeat_every: 3,
    repeat_mode: "completion",
    anchor: today,
    quantity: 0,
    paused: false,
    archived_at: null,
    version: 1,
  };
  let data: HomeData = {
    settings: { timezone: "America/Chicago", currency: "USD", version: 1 },
    items: [
      item("hvac", "Hallway HVAC", "thing"),
      item("filter", "20 × 25 × 1 filter", "supply"),
      {
        ...item("soap", "Hand soap", "supply"),
        balance: 0,
        location: "Bathroom",
      },
      item("toolbox", "Household toolbox", "thing"),
    ],
    plans: [plan],
    occurrences: [
      {
        id: "filter-work",
        household_id: "preview",
        plan_id: plan.id,
        sequence: 1,
        nominal_date: today,
        due_date: today,
        status: "open",
        version: 1,
      },
    ],
    supplies: [{ plan_id: plan.id, item_id: "filter", quantity: 1 }],
    events: [],
    movements: [],
  };
  let offline = false;
  let loseNextResponse = false;
  const receipts = new Map<
    string,
    { fingerprint: string; result: { id?: string; version?: number } }
  >();
  const changed = new Set<() => void>();
  const service: HomeService = {
    load: async () => structuredClone(data),
    subscribe: (_h, fn) => {
      changed.add(fn);
      return () => {
        changed.delete(fn);
      };
    },
    async mutate(_h, request, op, body) {
      if (offline) {
        offline = false;
        onFailure?.();
        throw new Error(
          "Preview save failure. Your input is preserved; retry saving.",
        );
      }
      if (receipts.has(request)) {
        const receipt = receipts.get(request)!;
        if (receipt.fingerprint !== JSON.stringify(body))
          throw new Error("REQUEST_REUSED");
        return structuredClone(receipt.result);
      }
      const draft = structuredClone(data);
      let result: { id?: string; version?: number } = {};
      const i = draft.items.find((x) => x.id === body.id);
      const p = draft.plans.find((x) => x.id === body.id);
      const o = draft.occurrences.find((x) => x.id === body.id);
      if (
        (i && i.version !== body.version) ||
        (p && p.version !== body.version) ||
        (o && o.version !== body.version)
      )
        throw new Error("CONFLICT");
      if (op === "settings")
        draft.settings = {
          timezone: String(body.timezone),
          currency: String(body.currency),
          version: (draft.settings?.version || 0) + 1,
        };
      else if (op === "item_save") {
        if (i)
          Object.assign(i, body, {
            version: i.version + 1,
            balance: i.balance,
          });
        else
          draft.items.push({
            ...item(
              crypto.randomUUID(),
              String(body.name),
              body.kind as HomeItem["kind"],
            ),
            ...body,
            id: crypto.randomUUID(),
            version: 1,
          } as HomeItem);
      } else if (op === "item_archive")
        i!.archived_at = body.archived ? new Date().toISOString() : null;
      else if (op === "plan_state")
        Object.assign(p!, {
          paused: body.paused,
          archived_at: body.archived ? new Date().toISOString() : null,
          version: p!.version + 1,
        });
      else if (op === "reschedule") {
        const current = draft.occurrences.find((x) => x.plan_id === p!.id)!;
        current.due_date = String(body.due_date);
        current.version++;
      } else if (op === "plan_save") {
        const next = {
          ...plan,
          ...body,
          id: p?.id || crypto.randomUUID(),
          version: (p?.version || 0) + 1,
          anchor: body.due_date,
          archived_at: null,
        } as HomePlan;
        if (p) Object.assign(p, next);
        else draft.plans.push(next);
        result = { id: next.id, version: next.version };
        draft.supplies = draft.supplies
          .filter((s) => s.plan_id !== next.id)
          .concat(
            (body.supplies as { item_id: string; quantity: number }[]).map(
              (s) => ({ ...s, plan_id: next.id }),
            ),
          );
        const current = draft.occurrences.find((x) => x.plan_id === next.id);
        if (current)
          Object.assign(current, {
            due_date: body.due_date,
            nominal_date: body.due_date,
            version: current.version + 1,
          });
        else
          draft.occurrences.push({
            id: crypto.randomUUID(),
            household_id: "preview",
            plan_id: next.id,
            sequence: 1,
            due_date: String(body.due_date) || null,
            nominal_date: String(body.due_date) || null,
            status: "open",
            version: 1,
          });
      } else {
        const task = o
          ? draft.plans.find((x) => x.id === o.plan_id)
          : undefined;
        const stock = i || draft.items.find((x) => x.id === task?.item_id);
        const eventId = crypto.randomUUID();
        const move = (itemId: string, quantity: number) => {
          const target = draft.items.find((x) => x.id === itemId)!;
          if (Number(target.balance) + quantity < 0)
            throw new Error("INSUFFICIENT_STOCK");
          target.balance = Number(target.balance) + quantity;
          target.version++;
          draft.movements.unshift({
            id: crypto.randomUUID(),
            item_id: itemId,
            event_id: eventId,
            quantity,
            reason: op,
            created_at: new Date().toISOString(),
          });
        };
        if (
          op === "stock" ||
          (op === "complete" && ["restock", "stocktake"].includes(task!.kind))
        )
          move(
            stock!.id,
            body.reason === "count" || task?.kind === "stocktake"
              ? Number(body.quantity) - Number(stock!.balance)
              : body.reason === "use"
                ? -Number(body.quantity)
                : Number(body.quantity),
          );
        else if (op === "complete" || op === "correct")
          for (const s of (body.supplies as {
            item_id: string;
            quantity: number;
          }[]) || [])
            move(s.item_id, Number(s.quantity) * (op === "correct" ? 1 : -1));
        draft.events.unshift({
          id: eventId,
          household_id: "preview",
          occurrence_id: o?.id || null,
          plan_id: task?.id || null,
          item_id: stock?.id || null,
          kind: op,
          title: task?.title || stock?.name || "Correction",
          performed_on: String(body.performed_on),
          note: String(body.note || ""),
          cost: body.cost ? Number(body.cost) : null,
          currency: "USD",
          actor_id: "alex",
          created_at: new Date().toISOString(),
          missed: 0,
          correction_of: op === "correct" ? String(body.id) : null,
        });
        if (o && task) {
          if (task.kind === "restock" && op === "complete")
            task.quantity = Math.max(
              0,
              Number(task.quantity) - Number(body.quantity),
            );
          if (task.kind === "restock" && task.quantity > 0 && op === "complete")
            o.version++;
          else {
            draft.occurrences = draft.occurrences.filter((x) => x.id !== o.id);
            const next = nextHomeDate(
              task,
              o,
              String(body.performed_on),
              op === "skip",
            );
            if (next)
              draft.occurrences.push({
                ...o,
                id: crypto.randomUUID(),
                sequence: o.sequence + 1,
                nominal_date: next,
                due_date: next,
                version: 1,
              });
            else if (task.kind === "restock")
              task.archived_at = new Date().toISOString();
          }
        }
      }
      data = draft;
      receipts.set(request, {
        fingerprint: JSON.stringify(body),
        result: structuredClone(result),
      });
      changed.forEach((fn) => fn());
      if (loseNextResponse) {
        loseNextResponse = false;
        throw new Error(
          "Preview response was lost after save. Your input is preserved; retry to confirm the result.",
        );
      }
      return result;
    },
  };
  return {
    service,
    setOffline: (value: boolean) => {
      offline = value;
    },
    loseNextResponse: () => {
      loseNextResponse = true;
    },
  };
}
