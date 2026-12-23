import { readFile, writeFile, chmod } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

// The key is read from an owner-provided file, never a command-line argument.
// No Vite configuration is written and no secret contents are printed.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
try {
  if (process.argv.length !== 3)
    throw new Error("Provide the path to the replacement-key file.");
  const contents = await readFile(resolve(process.argv[2]), "utf8");
  const keys = [...new Set(contents.match(/\bsk-[A-Za-z0-9_-]{20,}\b/g) ?? [])];
  if (keys.length !== 1)
    throw new Error("The file must contain exactly one API key.");
  const destination = resolve(root, ".dev.vars");
  let config;
  try {
    config = await readFile(destination, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT")
      throw new Error("Could not read the existing server configuration.");
    config = await readFile(resolve(root, ".dev.vars.example"), "utf8");
  }
  const line = `OPENAI_API_KEY=${keys[0]}`;
  config = /^OPENAI_API_KEY=.*$/m.test(config)
    ? config.replace(/^OPENAI_API_KEY=.*$/m, () => line)
    : `${config.trimEnd()}\n${line}\n`;
  await writeFile(destination, config, { mode: 0o600 });
  await chmod(destination, 0o600);
  console.log(
    "Replacement key installed in ignored server-only .dev.vars. AI activation flags are unchanged.",
  );
} catch (error) {
  // Filesystem errors can contain paths; avoid serializing the original error.
  console.error(
    error.code
      ? "Could not access the key file or server configuration in this workspace."
      : error.message,
  );
  process.exitCode = 1;
}
