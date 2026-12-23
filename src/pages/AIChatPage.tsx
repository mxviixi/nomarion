import { AIChat } from "../components/AIChat";
import { useHouseholds } from "../lib/households";
export function AIChatPage() {
  const { current } = useHouseholds();
  return (
    <main className="ai-page">
      {current ? (
        <AIChat
          key={current.id}
          household={current.id}
          householdName={current.name}
        />
      ) : (
        <p>Select a household to begin.</p>
      )}
    </main>
  );
}
