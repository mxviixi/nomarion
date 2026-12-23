import { useState } from "react";
export function HealthHeightFields({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [feet, setFeet] = useState(
    value === "" ? "" : String(Math.floor(Number(value) / 12)),
  );
  const [inches, setInches] = useState(
    value === "" ? "0" : String(Number((Number(value) % 12).toFixed(6))),
  );
  function update(nextFeet: string, nextInches: string) {
    setFeet(nextFeet);
    setInches(nextInches);
    onChange(
      nextFeet === "" ? "" : String(Number(nextFeet) * 12 + Number(nextInches)),
    );
  }
  return (
    <>
      <label>
        Feet
        <input
          type="number"
          min="0"
          step="1"
          required
          value={feet}
          onChange={(event) => update(event.target.value, inches)}
        />
      </label>
      <label>
        Inches
        <input
          type="number"
          min="0"
          max="11.999999"
          step="any"
          required
          value={inches}
          onChange={(event) => update(feet, event.target.value)}
        />
      </label>
    </>
  );
}
