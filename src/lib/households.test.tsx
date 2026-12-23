import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HouseholdBootstrap } from "./householdBootstrap";

type Deferred = {
  promise: Promise<HouseholdBootstrap>;
  resolve: (result: HouseholdBootstrap) => void;
  reject: (reason: Error) => void;
};

const harness = vi.hoisted(() => ({
  user: { id: "account-a" } as { id: string } | null,
  requests: [] as Array<{ preferred: string | null; deferred: Deferred }>,
}));

function deferred(): Deferred {
  let resolve!: (result: HouseholdBootstrap) => void;
  let reject!: (reason: Error) => void;
  return {
    promise: new Promise((next, fail) => {
      resolve = next;
      reject = fail;
    }),
    resolve,
    reject,
  };
}

vi.mock("./auth", () => ({ useAuth: () => ({ user: harness.user }) }));
vi.mock("./householdBootstrap", () => ({
  loadHouseholdBootstrap: (preferred: string | null) => {
    const pending = deferred();
    harness.requests.push({ preferred, deferred: pending });
    return pending.promise;
  },
}));

import { HouseholdProvider, useHouseholds } from "./households";

function bootstrap(
  account: string,
  current: string,
  houses = [current],
): HouseholdBootstrap {
  return {
    currentHouseholdId: current,
    households: houses.map((id) => ({
      id,
      name: id === "house-a" ? "Maple" : "Cedar",
      created_by: account,
      created_at: "2026-01-01",
    })),
    members: [
      {
        household_id: current,
        user_id: account,
        is_admin: true,
        joined_at: "2026-01-01",
        profile: { id: account, display_name: account },
      },
    ],
    roles: [],
    assignments: [],
  };
}

function Viewer() {
  const value = useHouseholds();
  return (
    <>
      <output>
        {JSON.stringify({
          households: value.households.map((item) => item.id),
          current: value.current?.id ?? null,
          members: value.members.map((item) => item.user_id),
          loading: value.loading,
          error: value.error,
        })}
      </output>
      <button onClick={() => value.setCurrentId("house-b")}>Switch</button>
    </>
  );
}

afterEach(() => {
  cleanup();
  harness.user = { id: "account-a" };
  harness.requests.length = 0;
  localStorage.clear();
});

describe("HouseholdProvider scope safety", () => {
  it("uses one bootstrap request and suppresses a stale household response", async () => {
    localStorage.setItem("nomarion-household", "house-a");
    render(
      <HouseholdProvider>
        <Viewer />
      </HouseholdProvider>,
    );
    expect(harness.requests).toHaveLength(1);
    expect(harness.requests[0].preferred).toBe("house-a");
    harness.requests[0].deferred.resolve(
      bootstrap("account-a", "house-a", ["house-a", "house-b"]),
    );
    await screen.findByText(/"members":\["account-a"\]/);

    fireEvent.click(screen.getByText("Switch"));
    expect(screen.getByText(/"members":\[\]/)).toBeInTheDocument();
    await waitFor(() => expect(harness.requests).toHaveLength(2));
    expect(harness.requests[1].preferred).toBe("house-b");
    harness.requests[1].deferred.resolve(
      bootstrap("account-a", "house-b", ["house-a", "house-b"]),
    );
    await screen.findByText(/"current":"house-b"/);
    expect(localStorage.getItem("nomarion-household")).toBe("house-b");
  });

  it("hides the old account while its replacement load is slow, then stays clear on failure", async () => {
    const view = render(
      <HouseholdProvider>
        <Viewer />
      </HouseholdProvider>,
    );
    harness.requests[0].deferred.resolve(bootstrap("account-a", "house-a"));
    await screen.findByText(/"members":\["account-a"\]/);

    harness.user = { id: "account-b" };
    view.rerender(
      <HouseholdProvider>
        <Viewer />
      </HouseholdProvider>,
    );
    expect(screen.getByText(/"households":\[\]/)).toBeInTheDocument();
    await waitFor(() => expect(harness.requests).toHaveLength(2));
    harness.requests[1].deferred.reject(new Error("network unavailable"));
    await screen.findByText(/network unavailable/);
    expect(screen.getByText(/"households":\[\]/)).toBeInTheDocument();
    expect(screen.getByText(/"members":\[\]/)).toBeInTheDocument();
  });
});
