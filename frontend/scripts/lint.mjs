import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const eslint = path.join(
  path.dirname(require.resolve("eslint/package.json")),
  "bin/eslint.js",
);
const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);

// Release each TypeScript program before loading the other tsconfig.
for (const files of [["src"], ["tests", "playwright.config.ts"]]) {
  const result = spawnSync(
    process.execPath,
    ["--max-old-space-size=4096", eslint, ...files, ...args],
    { cwd: root, stdio: "inherit" },
  );
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) process.exitCode = result.status ?? 1;
}
