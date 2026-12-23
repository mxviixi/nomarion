import { useCallback, useEffect, useRef, useState } from "react";
import {
  categories,
  firstDay,
  lastDay,
  type Transaction,
} from "./recurringFinance";
import { supabase } from "./supabase";

export type ScheduleMember = {
  id: string;
  name: string | null;
  income: number | null;
  spending: number | null;
};
export type SavedSchedule = Transaction & { ownerId: string; version: number };
export type ScheduleSnapshot = {
  householdId: string;
  viewerId: string;
  members: ScheduleMember[];
  items: SavedSchedule[];
};

function validDate(date: string) {
  return (
    typeof date === "string" &&
    /^\d{4}-\d\d-\d\d$/.test(date) &&
    date >= firstDay &&
    date <= lastDay &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date
  );
}

function validSchedule(item: SavedSchedule) {
  const repeat = item.interval;
  return (
    typeof item.id === "string" &&
    !!item.id &&
    Number.isSafeInteger(item.version) &&
    item.version > 0 &&
    typeof item.name === "string" &&
    item.name.trim().length > 0 &&
    categories.includes(item.category) &&
    (item.kind === "Income" || item.kind === "Expense") &&
    typeof item.paused === "boolean" &&
    Number.isSafeInteger(item.cents) &&
    item.cents > 0 &&
    item.cents <= 9999999999 &&
    validDate(item.start) &&
    (item.end === undefined ||
      (validDate(item.end) && item.end >= item.start)) &&
    (repeat.unit === "twiceMonthly" ||
      (["days", "weeks", "months", "years"].includes(repeat.unit) &&
        Number.isInteger(repeat.every) &&
        repeat.every >= 1 &&
        repeat.every <= 999))
  );
}

export function decodeSchedules(
  value: unknown,
  householdId: string,
  viewerId: string,
) {
  const data = value as ScheduleSnapshot;
  if (
    !data ||
    data.householdId !== householdId ||
    data.viewerId !== viewerId ||
    !Array.isArray(data.members) ||
    !Array.isArray(data.items) ||
    !data.members.every(
      (m) =>
        typeof m.id === "string" &&
        !!m.id &&
        (m.name === null || typeof m.name === "string") &&
        ((m.income === null && m.spending === null) ||
          (Number.isFinite(m.income) && Number.isFinite(m.spending))),
    )
  )
    throw new Error("Invalid schedule response");
  const ids = new Set(data.members.map((m) => m.id));
  if (
    !ids.has(viewerId) ||
    ids.size !== data.members.length ||
    !data.items.every((item) => ids.has(item.ownerId) && validSchedule(item)) ||
    new Set(data.items.map((item) => item.id)).size !== data.items.length
  )
    throw new Error("Invalid schedule data");
  return data;
}

export class ScheduleConflict extends Error {}
class AccessLost extends Error {}

async function request(
  householdId: string,
  viewerId: string,
  change?: { item: Transaction; remove: boolean },
) {
  if (!supabase) throw new Error("Unavailable");
  const scope = { p_household_id: householdId, p_actor_id: viewerId };
  let result;
  if (change) {
    const {
      id,
      version,
      name,
      category,
      cents,
      kind,
      start,
      end,
      paused,
      interval,
    } = change.item;
    result = await supabase.rpc("change_recurring_transaction", {
      ...scope,
      p_id: id,
      p_expected_version: version ?? 0,
      p_delete: change.remove,
      p_details: change.remove
        ? null
        : { name, category, cents, kind, start, end, paused, interval },
    });
  } else result = await supabase.rpc("recurring_finance_snapshot", scope);
  if (result.error) {
    if (
      result.error.code === "42501" ||
      result.status === 401 ||
      result.status === 403
    )
      throw new AccessLost();
    if (result.error.code === "PT409") throw new ScheduleConflict();
    throw new Error("Schedule request failed");
  }
  const data = decodeSchedules(result.data, householdId, viewerId);
  if (change) {
    const { item, remove } = change;
    const saved = data.items.find((row) => row.id === item.id);
    if (
      remove
        ? !!saved
        : !saved ||
          saved.ownerId !== viewerId ||
          saved.version !== (item.version ?? 0) + 1
    )
      throw new Error("Unconfirmed change");
  }
  return data;
}

// Mounted under a household + account key. A prior read must never replace a
// more recent edit. Refreshes do not change the version held by an open draft.
export function useRecurringFinance(householdId: string, viewerId: string) {
  const [data, setData] = useState<ScheduleSnapshot | null>(null);
  const [error, setError] = useState("");
  const sequence = useRef(0);
  const writing = useRef(false);
  const refresh = useCallback(async () => {
    if (writing.current) return;
    const token = ++sequence.current;
    try {
      const next = await request(householdId, viewerId);
      if (token !== sequence.current) return;
      setData(next);
      setError("");
    } catch (reason) {
      if (token !== sequence.current) return;
      if (reason instanceof AccessLost) setData(null);
      setError(
        reason instanceof AccessLost
          ? "You no longer have access to these schedules."
          : "Couldn’t refresh schedules. Any figures shown may be out of date.",
      );
    }
  }, [householdId, viewerId]);
  useEffect(() => {
    void refresh();
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(visible, 60000);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", refresh);
    window.addEventListener("nomarion-finance-updated", refresh);
    return () => {
      sequence.current++;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("nomarion-finance-updated", refresh);
    };
  }, [refresh]);

  async function commit(item: Transaction, remove: boolean) {
    if (writing.current || (item.ownerId && item.ownerId !== viewerId))
      throw new Error("Cannot save");
    writing.current = true;
    sequence.current++;
    try {
      const next = await request(householdId, viewerId, { item, remove });
      setData(next);
      setError("");
    } catch (reason) {
      if (reason instanceof AccessLost) {
        setData(null);
        setError("You no longer have access to these schedules.");
      }
      throw reason;
    } finally {
      writing.current = false;
    }
  }
  return { data, error, refresh, commit };
}
