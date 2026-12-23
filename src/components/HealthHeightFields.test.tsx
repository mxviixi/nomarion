import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HealthHeightFields } from "./HealthHeightFields";
import { formatHealthMeasurement } from "../lib/healthMeasurement";

afterEach(cleanup);

describe("height entry", () => {
  it("edits stored inches as feet and inches and preserves fractional inches", () => {
    const change = vi.fn();
    render(
      <form>
        <HealthHeightFields value="69.5" onChange={change} />
      </form>,
    );
    expect(screen.getByLabelText("Feet")).toHaveValue(5);
    expect(screen.getByLabelText("Inches")).toHaveValue(9.5);
    fireEvent.change(screen.getByLabelText("Feet"), { target: { value: "6" } });
    expect(change).toHaveBeenLastCalledWith("81.5");
    fireEvent.change(screen.getByLabelText("Inches"), {
      target: { value: "0" },
    });
    expect(change).toHaveBeenLastCalledWith("72");
    expect(formatHealthMeasurement("height", 72, null, "", "in")).toBe(
      "6 ft 0 in",
    );
  });
  it("requires feet and keeps out-of-range inches invalid instead of silently changing feet", () => {
    render(
      <form>
        <HealthHeightFields value="" onChange={() => {}} />
      </form>,
    );
    expect(screen.getByLabelText("Feet")).toBeInvalid();
    fireEvent.change(screen.getByLabelText("Feet"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Inches"), {
      target: { value: "12" },
    });
    expect(screen.getByLabelText("Inches")).toBeInvalid();
    expect(screen.getByLabelText("Feet")).toHaveValue(5);
  });
});
