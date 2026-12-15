import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function fixture() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "care-lint-")));
  for (const dir of ["scripts", "src/lib/router/search", "tests"]) {
    mkdirSync(path.join(root, dir), { recursive: true });
  }
  symlinkSync(
    fileURLToPath(new URL("../node_modules", import.meta.url)),
    path.join(root, "node_modules"),
    "dir",
  );
  copyFileSync(
    new URL("./lint.mjs", import.meta.url),
    path.join(root, "scripts/lint.mjs"),
  );
  writeFileSync(
    path.join(root, "eslint.config.mjs"),
    `import { appendFileSync } from "node:fs";
import path from "node:path";
export default [
  { ignores: ["**/lib/*", "!src/lib/router", "src/lib/router/*", "!src/lib/router/search"] },
  { files: ["**/*.{js,ts,mts}"],
    plugins: { coverage: { rules: { visit: { create(context) {
      appendFileSync(process.env.LINT_TEST_VISITED, path.relative(process.cwd(), context.filename) + "\\n");
      return {};
    } } } } },
    rules: { "coverage/visit": "error", semi: ["error", "always"], "no-undef": "error" }
  }
];`,
  );
  const files = Array.from(
    { length: 201 },
    (_, index) => `src/${String(index).padStart(3, "0")}.js`,
  );
  files.push(
    "src/lib/router/search/schema.mts",
    "tests/example.ts",
    "playwright.config.ts",
  );
  for (const file of files) {
    writeFileSync(path.join(root, file), "const value = 1;\n");
  }
  writeFileSync(path.join(root, "src/lib/ignored.js"), "const ignored = 1\n");
  writeFileSync(path.join(root, "src/ignored.txt"), "not JavaScript");
  const visited = path.join(root, "visited.txt");
  function run(args: string[] = []) {
    writeFileSync(visited, "");
    return spawnSync(process.execPath, ["scripts/lint.mjs", ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, LINT_TEST_VISITED: visited },
    });
  }
  return {
    root,
    files,
    run,
    visited: () => readFileSync(visited, "utf8").trim().split("\n"),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("batches cover every configured file once, including the final partial batch", () => {
  const f = fixture();
  try {
    const result = f.run();
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, /Linting src batch 3\/3/);
    assert.deepEqual(f.visited().sort(), f.files.sort());
  } finally {
    f.cleanup();
  }
});

test("lint errors fail the run without skipping later source or test files", () => {
  const f = fixture();
  try {
    writeFileSync(path.join(f.root, "src/000.js"), "missing;\n");
    const result = f.run();
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.deepEqual(f.visited().sort(), f.files.sort());
  } finally {
    f.cleanup();
  }
});

test("--fix reaches the last source batch and tests while preserving ignored files", () => {
  const f = fixture();
  try {
    for (const name of ["src/200.js", "tests/example.ts"]) {
      writeFileSync(path.join(f.root, name), "const value = 1\n");
    }
    const result = f.run(["--fix"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    for (const name of ["src/200.js", "tests/example.ts"]) {
      assert.equal(
        readFileSync(path.join(f.root, name), "utf8"),
        "const value = 1;\n",
      );
    }
    assert.equal(
      readFileSync(path.join(f.root, "src/lib/ignored.js"), "utf8"),
      "const ignored = 1\n",
    );
  } finally {
    f.cleanup();
  }
});

test("global CLI flags retain one aggregate invocation and unknown flags fail", () => {
  const f = fixture();
  try {
    const result = f.run(["--format", "json"]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const results = JSON.parse(result.stdout) as { filePath: string }[];
    assert.deepEqual(
      results.map((r) => path.relative(f.root, r.filePath)).sort(),
      f.files.sort(),
    );
    assert.equal(f.run(["--not-a-real-option"]).status, 2);
  } finally {
    f.cleanup();
  }
});
