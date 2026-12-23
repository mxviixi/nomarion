import { useMemo, useState } from "react";
import { ThemeToggle } from "../components/ThemeToggle";
import { createHomePreview } from "../lib/homePreview";
import { localDemoHousehold, useOptionalLocalDemo } from "../lib/localDemo";
import { HomeWorkspace } from "./HomePage";
export function HomePreview() {
  const [offline, setOffline] = useState(false);
  const fallback = useMemo(
    () => createHomePreview(() => setOffline(false)),
    [],
  );
  const demo = useOptionalLocalDemo();
  const preview = demo?.home ?? fallback;
  return (
    <>
      {!demo && (
        <div className="home-preview-controls">
          <strong>Home preview · fictional household</strong>
          <label>
            <input
              type="checkbox"
              checked={offline}
              onChange={(e) => {
                setOffline(e.target.checked);
                preview.setOffline(e.target.checked);
              }}
            />{" "}
            Fail next save
          </label>
          <ThemeToggle compact />
        </div>
      )}
      <HomeWorkspace
        household="preview"
        name={localDemoHousehold.name}
        members={[...localDemoHousehold.members]}
        service={preview.service}
        basePath="/local/home"
        savedMessage={demo ? "Saved for this demo session." : undefined}
      />
    </>
  );
}
