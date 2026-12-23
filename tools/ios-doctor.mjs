import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const env = { ...process.env };
if (!env.DEVELOPER_DIR && existsSync("/Applications/Xcode.app")) {
  env.DEVELOPER_DIR = "/Applications/Xcode.app/Contents/Developer";
}
let failed = false;
function check(label, command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", env });
  const ok = result.status === 0;
  console.log(`${ok ? "OK" : "NEEDS SETUP"}: ${label}`);
  console.log(
    (result.stdout || result.stderr || result.error?.message || "").trim(),
  );
  if (!ok) failed = true;
  return ok ? result.stdout : null;
}
check("Node.js (22 or newer required)", "node", ["--version"]);
if (Number(process.versions.node.split(".")[0]) < 22) failed = true;
const xcode = check("Xcode (26 or newer required)", "xcodebuild", ["-version"]);
if (xcode && Number(xcode.match(/Xcode (\d+)/)?.[1] ?? 0) < 26) {
  console.log("NEEDS SETUP: Update Xcode to version 26 or newer.");
  failed = true;
}
const devices = check("Available iPhone simulators", "xcrun", [
  "simctl",
  "list",
  "devices",
  "available",
  "--json",
]);
if (devices) {
  const phones = Object.values(JSON.parse(devices).devices)
    .flat()
    .filter((device) => device.name.includes("iPhone"));
  if (!phones.length) {
    console.log(
      "NEEDS SETUP: Download an iOS runtime in Xcode > Settings > Components.",
    );
    failed = true;
  }
}
console.log(
  failed
    ? "Next: install/open Xcode, complete its setup, and download iOS in Settings > Components. See docs/ios-local-demo.md."
    : "Ready: run npm run ios:open, choose an iPhone simulator in Xcode, and click the Run triangle.",
);
process.exitCode = failed ? 1 : 0;
