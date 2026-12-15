import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const assets = new Map<
  string,
  { body: string | Buffer; contentType: string }
>();

test.describe.configure({ mode: "default" });

test.beforeAll(async () => {
  const { build } = await import("vite");
  const { default: react } = await import("@vitejs/plugin-react");
  const { default: tailwindcss } = await import("@tailwindcss/vite");
  const result = await build({
    configFile: false,
    root: path.resolve("tests/fixtures/shared-ui"),
    base: "/__shared-ui-test/",
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve("src"),
        "@careConfig": path.resolve("care.config.ts"),
      },
    },
    logLevel: "error",
    build: { write: false, target: "esnext" },
  });
  for (const bundle of Array.isArray(result) ? result : [result]) {
    if (!("output" in bundle))
      throw new Error("Expected an in-memory Vite build");
    for (const file of bundle.output) {
      assets.set(`/__shared-ui-test/${file.fileName}`, {
        body: file.type === "chunk" ? file.code : Buffer.from(file.source),
        contentType: file.fileName.endsWith(".html")
          ? "text/html"
          : file.fileName.endsWith(".css")
            ? "text/css"
            : "application/javascript",
      });
    }
  }
});

test.beforeEach(async ({ page }) => {
  await page.route("**/__shared-ui-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

async function open(page: Page, kind: string) {
  await page.goto("/__shared-ui-test/index.html?case=" + kind);
}

test("clinical response collapse, title action and action menu have independent keyboard controls", async ({
  page,
}) => {
  await open(page, "responses");
  const entered = page.getByRole("region", {
    name: "Entered in error response",
  });
  const toggle = entered.getByRole("button", {
    name: /^(Expand|Collapse) Synthetic clinical response$/,
  });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(
    entered.getByText("Synthetic Author", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const completed = page.getByRole("region", { name: "Completed response" });
  const title = completed.getByRole("button", {
    name: "Synthetic clinical response",
    exact: true,
  });
  const collapse = completed.getByRole("button", {
    name: "Collapse Synthetic clinical response",
  });
  await title.focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("status", { name: "Opened questionnaire" }),
  ).toHaveText("latest-revision");
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await title.press("Space");
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await completed
    .getByRole("button", { name: "More Actions", exact: true })
    .press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(collapse).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(
    completed.getByRole("button", { name: "More Actions", exact: true }),
  ).toBeFocused();
});

test("an asChild div collapse trigger exposes nonnative keyboard semantics", async ({
  page,
}) => {
  await open(page, "div-trigger");
  const toggle = page.getByRole("button", { name: "Custom div trigger" });
  await toggle.focus();
  await toggle.press("Enter");
  await expect(page.getByText("Expanded custom content")).toBeVisible();
  await toggle.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

for (const viewport of [
  { width: 360, height: 640 },
  { width: 844, height: 390 },
]) {
  test(
    "MFA manual setup, named verification errors and actions work at " +
      viewport.width +
      "x" +
      viewport.height,
    async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", {
          value: { writeText: async () => {} },
        });
      });
      await open(page, "mfa");
      await page.getByRole("button", { name: "Open MFA setup" }).click();
      const dialog = page.getByRole("dialog");
      // Wait for the opening popup to settle before walking its focus order.
      await dialog.evaluate(async (element) => {
        await Promise.all(
          element.getAnimations().map((animation) => animation.finished),
        );
      });
      const input = page.getByRole("textbox", {
        name: "Enter the verification code",
        exact: true,
      });
      await expect(input).toHaveAttribute("autocomplete", "one-time-code");
      await expect(input).toBeFocused();
      const reveal = page.getByRole("button", {
        name: "Copy setup key",
        exact: true,
      });
      // Reach the manual route through the tab order, without using a pointer.
      for (
        let step = 0;
        step < 8 &&
        !(await reveal.evaluate((el) => el === document.activeElement));
        step++
      ) {
        await page.keyboard.press("Tab");
      }
      await expect(reveal).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("code")).toHaveText("SYNTHETICKEYONLY");
      await reveal.press("Space");
      await page
        .getByRole("button", { name: "Copy", exact: true })
        .press("Enter");
      await input.fill("123456");
      const verify = page.getByRole("button", {
        name: "Verify Code",
        exact: true,
      });
      await verify.scrollIntoViewIfNeeded();
      await expect(verify).toBeInViewport({ ratio: 1 });
      await verify.click();
      await expect(input).toHaveAttribute("aria-invalid", "true");
      const error = page.getByRole("alert");
      await expect(error).toHaveText("Synthetic invalid verification code");
      await expect(input).toHaveAttribute(
        "aria-describedby",
        (await error.getAttribute("id")) as string,
      );
      await expect(dialog).toBeInViewport({ ratio: 1 });
      const close = page.getByRole("button", { name: "Close", exact: true });
      await close.scrollIntoViewIfNeeded();
      await expect(close).toBeInViewport({ ratio: 1 });
      await close.click();
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: "Open MFA setup" }),
      ).toBeFocused();
    },
  );

  test(
    "backup code actions and Done remain reachable at " +
      viewport.width +
      "x" +
      viewport.height,
    async ({ page }) => {
      await page.setViewportSize(viewport);
      await open(page, "backup");
      await page.getByRole("button", { name: "Open backup codes" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeInViewport({ ratio: 1 });
      for (const name of ["Copy", "Download", "Print", "Done"]) {
        const action = dialog.getByRole("button", { name, exact: true });
        await action.scrollIntoViewIfNeeded();
        await expect(action).toBeInViewport({ ratio: 1 });
      }
      await dialog.getByRole("button", { name: "Done", exact: true }).click();
      await expect(dialog).toHaveCount(0);
    },
  );
}

for (const width of [1280, 360]) {
  test(
    "one selected tag archive confirmation and focus restoration at " +
      width +
      "px",
    async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, "tags");
      const archive =
        width === 360
          ? page.getByRole("button", { name: "Archive Beta", exact: true })
          : page
              .getByRole("row")
              .filter({ hasText: "Beta" })
              .getByRole("button", { name: "Archive", exact: true });
      await archive.click();
      await expect(page.getByRole("alertdialog")).toHaveCount(1);
      await expect(page.getByRole("alertdialog")).toContainText(
        "Are you sure you want to archive Beta child tag?",
      );
      await page.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(archive).toBeFocused();
      await archive.press("Enter");
      await page
        .getByRole("alertdialog")
        .getByRole("button", { name: /^Archive(?:\s|$)/ })
        .click();
      await expect(
        page.getByRole("status", { name: "Archived tag" }),
      ).toHaveText("beta");
      await expect(page.getByRole("alertdialog")).toHaveCount(0);
      await expect(archive).toBeFocused();
    },
  );
}

test("routed page boundary recovers after navigation and preserves the surrounding shell and healthy page state", async ({
  page,
}) => {
  await open(page, "boundary");
  await page.getByRole("button", { name: "Shell count 0" }).click();
  await page.getByRole("button", { name: "Open broken page" }).click();
  await expect(page.getByRole("alert")).toHaveText("Synthetic page fallback");
  await page.getByRole("button", { name: "Open healthy page" }).click();
  await expect(
    page.getByRole("button", { name: "Healthy child count 0" }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Shell count 1" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Healthy child count 0" }).click();
  await page.getByRole("button", { name: "Change healthy query" }).click();
  await expect(
    page.getByRole("button", { name: "Healthy child count 1" }),
  ).toBeVisible();
});

test("the real mobile allergy CardHeader has one native toggle with Enter/Space and independent removal", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await open(page, "allergy");
  const toggle = page.getByRole("button", { name: /Synthetic allergy/ });
  await expect(toggle).toHaveCount(1);
  await expect(toggle).toHaveJSProperty("tagName", "BUTTON");
  await expect(toggle.getByRole("button")).toHaveCount(0);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const contentId = await toggle.getAttribute("aria-controls");
  const panel = page.locator(`[id="${contentId}"]`);
  await expect(panel.getByText("Criticality", { exact: true })).toBeVisible();
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  // Removal is a sibling control, so it never activates the header toggle.
  await page
    .getByRole("button", { name: "Remove Allergy", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("status", { name: "Allergy response" }),
  ).toContainText('"verification_status":"entered_in_error"');
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
});
