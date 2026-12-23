import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

const backend = vi.hoisted(() => {
  let authChange: ((event: string, session: Session | null) => void) | null =
    null;
  return {
    authChange: (event: string, session: Session | null) =>
      authChange?.(event, session),
    setAuthChange: (
      listener: (event: string, session: Session | null) => void,
    ) => {
      authChange = listener;
    },
    getSession: vi.fn(),
    signOut: vi.fn(),
    clearDrafts: vi.fn(),
  };
});

vi.mock("./supabase", () => ({
  supabase: {
    auth: {
      getSession: backend.getSession,
      signOut: backend.signOut,
      onAuthStateChange: (
        listener: (event: string, session: Session | null) => void,
      ) => {
        backend.setAuthChange(listener);
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
  },
}));
vi.mock("./nativeAuth", () => ({ installNativeAuthBridge: () => vi.fn() }));
vi.mock("./notes", () => ({ clearNoteDrafts: backend.clearDrafts }));

import { AuthProvider, useAuth } from "./auth";

const session = (id: string) => ({ user: { id } }) as Session;

function Viewer() {
  const { status, loading, user } = useAuth();
  return <output>{`${status}:${loading}:${user?.id ?? "none"}`}</output>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AuthProvider", () => {
  it("keeps explicit status compatible with loading during slow restoration", async () => {
    let resolve!: (value: unknown) => void;
    backend.getSession.mockReturnValueOnce(
      new Promise((next) => {
        resolve = next;
      }),
    );
    render(
      <AuthProvider>
        <Viewer />
      </AuthProvider>,
    );
    expect(screen.getByText("loading:true:none")).toBeInTheDocument();
    resolve({ data: { session: session("account-a") }, error: null });
    await screen.findByText("authenticated:false:account-a");
  });

  it("ignores a stale restore after an auth event replaces the account", async () => {
    let resolve!: (value: unknown) => void;
    backend.getSession.mockReturnValueOnce(
      new Promise((next) => {
        resolve = next;
      }),
    );
    render(
      <AuthProvider>
        <Viewer />
      </AuthProvider>,
    );
    act(() => backend.authChange("SIGNED_IN", session("account-b")));
    await screen.findByText("authenticated:false:account-b");
    resolve({ data: { session: session("account-a") }, error: null });
    await waitFor(() =>
      expect(
        screen.getByText("authenticated:false:account-b"),
      ).toBeInTheDocument(),
    );
    expect(screen.queryByText(/account-a/)).not.toBeInTheDocument();
  });

  it("clears the previous account synchronously on replacement or failure", async () => {
    backend.getSession.mockRejectedValueOnce(new Error("offline"));
    render(
      <AuthProvider>
        <Viewer />
      </AuthProvider>,
    );
    await screen.findByText("anonymous:false:none");
    act(() => backend.authChange("SIGNED_IN", session("account-a")));
    await screen.findByText("authenticated:false:account-a");
    act(() => backend.authChange("SIGNED_IN", session("account-b")));
    expect(screen.getByText("authenticated:false:account-b")).toBeInTheDocument();
    expect(backend.clearDrafts).toHaveBeenCalledWith("account-a");
  });
});
