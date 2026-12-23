import { useState } from "react";
import { sampleTransactions, type Transaction } from "../lib/recurringFinance";
import {
  RecurringFinanceWorkspace,
  localToday,
} from "./RecurringFinanceWorkspace";

export default function RecurringFinancePreview() {
  const [items, setItems] = useState(() => sampleTransactions(localToday()));
  function commit(item: Transaction, remove: boolean) {
    setItems((previous) =>
      remove
        ? previous.filter((row) => row.id !== item.id)
        : previous.some((row) => row.id === item.id)
          ? previous.map((row) => (row.id === item.id ? item : row))
          : [...previous, item],
    );
  }
  return <RecurringFinanceWorkspace items={items} commit={commit} />;
}
