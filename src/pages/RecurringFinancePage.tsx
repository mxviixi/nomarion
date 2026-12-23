import { Link } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useHouseholds } from "../lib/households";
import { useRecurringFinance } from "../lib/recurringFinanceStore";
import { RecurringFinanceWorkspace } from "./RecurringFinanceWorkspace";
import { RoutePlaceholder } from "../components/RoutePlaceholder";

export default function RecurringFinancePage() {
  const { user } = useAuth();
  const { current, membership, loading } = useHouseholds();
  if (loading) return <RoutePlaceholder label="Loading household" />;
  if (
    !current ||
    !user ||
    membership?.user_id !== user.id ||
    membership.household_id !== current.id
  )
    return (
      <main className="empty">
        <h2>Choose a household first</h2>
        <Link to="/apps/finance">Back to Finance</Link>
      </main>
    );
  return (
    <ConnectedSchedules
      key={user.id + ":" + current.id}
      householdId={current.id}
      viewerId={user.id}
    />
  );
}

function ConnectedSchedules({
  householdId,
  viewerId,
}: {
  householdId: string;
  viewerId: string;
}) {
  const { data, error, refresh, commit } = useRecurringFinance(
    householdId,
    viewerId,
  );
  if (!data && !error)
    return <RoutePlaceholder label="Loading recurring transactions" />;
  return (
    <>
      {error && (
        <div role="alert" className="finance-error">
          {error}{" "}
          <button className="secondary" onClick={() => void refresh()}>
            Retry loading
          </button>
        </div>
      )}
      {data ? (
        <RecurringFinanceWorkspace
          items={data.items}
          connection={{ data, refresh }}
          commit={commit}
        />
      ) : (
        <Link to="/apps/finance">Back to Finance</Link>
      )}
    </>
  );
}
