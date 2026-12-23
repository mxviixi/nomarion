import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RoutePlaceholder } from "./RoutePlaceholder";

describe("RoutePlaceholder", () => {
  afterEach(() => vi.useRealTimers());

  it("does not flash progress for fast route loads", () => {
    vi.useFakeTimers();
    const view = render(<RoutePlaceholder label="Loading Notes" />);

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(299));
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("status")).toHaveTextContent("Loading Notes");
    view.unmount();
  });

  it("can render immediately for an already-known slow boundary", () => {
    render(<RoutePlaceholder label="Preparing your spaces" delay={0} />);

    expect(screen.getByRole("status")).toHaveTextContent(
      "Preparing your spaces",
    );
  });
});
