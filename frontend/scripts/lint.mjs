import { spawnSync } from "node:child_process";
import { readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { ESLint } = require("eslint");
const eslint = path.join(
  path.dirname(require.resolve("eslint/package.json")),
  "bin/eslint.js",
);
const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);

function run(files) {
  const result = spawnSync(
    process.execPath,
    ["--max-old-space-size=4096", eslint, ...files, ...args],
    { cwd: root, stdio: "inherit" },
  );
  if (result.error) console.error(result.error.message);
  // A later lint error must not hide an earlier ESLint/configuration failure.
  process.exitCode = Math.max(process.exitCode ?? 0, result.status ?? 1);
}

// Other CLI options can change discovery or require aggregate results (for
// example --ignore-pattern, --max-warnings and --output-file). Pass them to one
// original invocation, retaining ESLint semantics but without bounded batches.
if (args.some((arg) => arg !== "--fix")) {
  run(["src", "tests", "playwright.config.ts"]);
} else {
  try {
    const engine = new ESLint({ cwd: root });
    const files = [];
    for (const entry of await readdir(path.join(root, "src"), {
      recursive: true,
      withFileTypes: true,
    })) {
      if (!entry.isFile()) continue;
      const file = path.join(entry.parentPath, entry.name);
      // Use the actual flat config, including ignored generated files and
      // re-included search schemas, instead of maintaining an extension list.
      if (!(await engine.isPathIgnored(file))) files.push(file);
    }
    files.sort();

    // The app's TypeScript program retains expensive type-comparison caches
    // across files. Fresh sequential processes release them between batches.
    const batchSize = 100;
    for (let offset = 0; offset < files.length; offset += batchSize) {
      console.log(
        `Linting src batch ${offset / batchSize + 1}/${Math.ceil(files.length / batchSize)}`,
      );
      run(files.slice(offset, offset + batchSize));
    }
    // Preserve ESLint's no-files/all-ignored error instead of silently passing.
    if (files.length === 0) run(["src"]);
    run(["tests", "playwright.config.ts"]);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
