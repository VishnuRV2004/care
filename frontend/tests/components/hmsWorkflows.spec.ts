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
    root: path.resolve("tests/fixtures/hms-workflows"),
    base: "/__hms-workflow-test/",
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
      assets.set(`/__hms-workflow-test/${file.fileName}`, {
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
  await page.clock.install({ time: new Date(2026, 10, 20, 12) });
  await page.route("**/__hms-workflow-test/**", (route) => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.abort();
    return route.fulfill(asset);
  });
});

async function open(page: Page, kind: string) {
  await page.goto("/__hms-workflow-test/index.html?case=" + kind);
}

function inventory(index: number) {
  return {
    id: `synthetic-lot-${index}`,
    status: "active",
    net_content: "1",
    product: {
      expiration_date: null,
      batch: { lot_number: `Batch-${index}` },
      product_knowledge: {
        id: "synthetic-product",
        base_unit: { code: "{tbl}", display: "tablets" },
      },
    },
  };
}

test("unknown dosage quantity leaves manual lots untouched and sends no auto-selection request", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/api/v1/**", (route) => {
    requests.push(route.request().url());
    return route.fulfill({ json: { count: 0, results: [] } });
  });
  await open(page, "auto-no-quantity");
  const selected = page.getByRole("status", { name: "Selected inventory" });
  await expect(selected).toHaveText('[["manual-lot","2"]]');
  await page.getByRole("button", { name: "Auto select lots" }).click();
  await expect(selected).toHaveText('[["manual-lot","2"]]');
  expect(requests).toEqual([]);
});

test("manual stock searches all pages and selects an undated lot after the first 100 rows", async ({
  page,
}) => {
  const offsets: number[] = [];
  const searches: string[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.has("product_expiration_date_before"))
      return route.fulfill({ json: { count: 0, results: [] } });
    expect(params.has("dispensable_after")).toBe(true);
    expect(params.has("product_expiration_date_after")).toBe(false);
    const search = params.get("lot_number");
    if (search) searches.push(search);
    const all = Array.from({ length: 105 }, (_, i) => inventory(i)).filter(
      (item) =>
        !search ||
        item.product.batch.lot_number
          .toLowerCase()
          .includes(search.toLowerCase()),
    );
    const offset = Number(params.get("offset"));
    offsets.push(offset);
    return route.fulfill({
      json: { count: all.length, results: all.slice(offset, offset + 100) },
    });
  });
  await open(page, "stock");
  await page.getByRole("button", { name: "Select stock" }).click();
  await expect(page.getByRole("row")).toHaveCount(106);
  expect(offsets).toContain(100);
  await page.getByPlaceholder("Search lot/batch").fill("bAtCh-104");
  await expect(page.getByRole("row")).toHaveCount(2);
  expect(searches).toContain("bAtCh-104");
  await page.getByRole("checkbox", { name: "Select Lot Batch" }).focus();
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("status", { name: "Selected inventory" }),
  ).toContainText("synthetic-lot-104");
});

test("stock transport failures preserve a selected value and retry without displaying no stock", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/v1/**", (route) =>
    fail
      ? route.abort()
      : route.fulfill({ json: { count: 1, results: [inventory(104)] } }),
  );
  await open(page, "stock-selected");
  await expect(page.getByRole("alert")).toContainText("Could not load stock");
  await expect(
    page.getByRole("button", { name: /Kept manual lot/ }),
  ).toBeVisible();
  await expect(page.getByText("No Stock", { exact: true })).toHaveCount(0);
  await expect(
    page.getByRole("status", { name: "Selected inventory" }),
  ).toContainText('["manual-lot","2"]');
  fail = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(
    page.getByRole("status", { name: "Selected inventory" }),
  ).toContainText('["manual-lot","2"]');
  await page.getByRole("button", { name: /Kept manual lot/ }).click();
  await expect(page.getByText("#Batch-104", { exact: true })).toBeVisible();
});

test("auto-selection crosses page 100 and retains selections when a later page fails", async ({
  page,
}) => {
  let fail = false;
  await page.route("**/api/v1/**", (route) => {
    const offset = Number(
      new URL(route.request().url()).searchParams.get("offset"),
    );
    if (fail && offset >= 100) return route.abort();
    return route.fulfill({
      json: {
        count: 105,
        results: Array.from(
          { length: Math.min(100, 105 - offset) },
          (_, index) => inventory(offset + index),
        ),
      },
    });
  });
  await open(page, "auto");
  const selected = page.getByRole("status", { name: "Selected inventory" });
  await expect(selected).toContainText("synthetic-lot-104");
  const before = await selected.textContent();
  fail = true;
  await page.getByRole("button", { name: "Refresh inventory" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Your selected lots have been kept",
  );
  await expect(selected).toHaveText(before!);
  fail = false;
  await page.getByRole("button", { name: "Auto select lots" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(selected).toHaveText(before!);
});

test("an explicit auto-select retry can replace manual lots after a failed request", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/v1/**", (route) =>
    fail
      ? route.abort()
      : route.fulfill({
          json: {
            count: 1,
            results: [{ ...inventory(104), net_content: "105" }],
          },
        }),
  );
  await open(page, "auto-manual");
  await page.getByRole("button", { name: "Auto select lots" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  const selected = page.getByRole("status", { name: "Selected inventory" });
  await expect(selected).toContainText('["manual-lot","2"]');
  fail = false;
  await page.getByRole("button", { name: "Auto select lots" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(selected).toHaveText('[["synthetic-lot-104","105"]]');
});

test("same-name appointment availabilities render their own free capacities", async ({
  page,
}) => {
  await open(page, "slots");
  await expect(
    page.getByRole("region", { name: "availability-0" }).getByRole("button"),
  ).toContainText("1 left");
  await expect(
    page.getByRole("region", { name: "availability-1" }).getByRole("button"),
  ).toContainText("9 left");
  await expect(
    page.getByRole("region", { name: "availability-1" }).getByRole("button"),
  ).toBeEnabled();
});

for (const kind of ["payment", "refund"]) {
  test(`${kind} uses remaining due, keeps edited amount on refresh and warns on signed outstanding`, async ({
    page,
  }) => {
    await page.route("**/api/v1/**", (route) =>
      route.fulfill({
        json: route.request().url().includes("/extensions/")
          ? {}
          : { count: 0, results: [] },
      }),
    );
    await open(page, kind);
    await page.getByRole("button", { name: "Open payment" }).click();
    const amount = page.getByRole("textbox", {
      name: kind === "refund" ? "Refund Amount" : "Amount Paid",
      exact: true,
    });
    await expect(amount).toHaveValue("60.00");
    await amount.fill("75");
    // A server refresh can replace the invoice object while the sheet stays open.
    await page
      .getByRole("button", { name: "Refresh invoice", includeHidden: true })
      .evaluate((button) => (button as HTMLButtonElement).click());
    await expect(amount).toHaveValue("75");
    if (kind === "payment")
      await page
        .getByRole("textbox", { name: "Amount Received", exact: true })
        .fill("100");
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await page
      .getByRole("button", { name: "Balance invoice", exact: true })
      .click();
    await expect(page.getByRole("alertdialog")).toContainText(
      "remaining amount will be moved to the account balance",
    );
    await expect(page.getByRole("alertdialog")).toContainText(
      kind === "refund" ? "-₹60.00" : "₹60.00",
    );
  });
}

test("organization user transport failure offers retry and then recovers the empty state", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/v1/**", (route) => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/users/"))
      return fail
        ? route.abort()
        : route.fulfill({ json: { count: 0, results: [] } });
    if (pathname.endsWith("/synthetic-organization/"))
      return route.fulfill({
        json: {
          id: "synthetic-organization",
          name: "Synthetic organization",
          org_type: "team",
          permissions: ["can_list_organization_users"],
          parent: null,
          children: [],
        },
      });
    return route.fulfill({ json: { count: 0, results: [] } });
  });
  await open(page, "users");
  await expect(page.getByRole("alert")).toContainText("Could not load users");
  await expect(page.getByText("No Users Found", { exact: true })).toHaveCount(
    0,
  );
  fail = false;
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByText("No Users Found", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

for (const kind of ["payment", "refund"]) {
  test(`cash ${kind} submits edited amounts with nonnegative returned cash`, async ({
    page,
  }) => {
    await page.route("**/api/v1/**", (route) => {
      if (route.request().method() === "POST")
        return route.fulfill({
          status: 400,
          json: { detail: "Synthetic rejection preserves the form" },
        });
      return route.fulfill({
        json: route.request().url().includes("/extensions/")
          ? {}
          : { count: 0, results: [] },
      });
    });
    await open(page, kind);
    await page.getByRole("button", { name: "Open payment" }).click();
    const amount = page.getByRole("textbox", {
      name: kind === "refund" ? "Refund Amount" : "Amount Paid",
      exact: true,
    });
    await expect(amount).toHaveValue("60.00");
    await amount.fill("75");
    await page
      .getByRole("radio", { name: "payment-type-payment", exact: true })
      .check();
    if (kind === "payment")
      await page
        .getByRole("textbox", { name: "Amount Received", exact: true })
        .fill("100");
    const submitted = page.waitForRequest(
      (request) =>
        request.method() === "POST" &&
        request.url().includes("/payment_reconciliation/"),
    );
    await page
      .getByRole("button", {
        name: kind === "refund" ? "Record Credit Note" : "Record Payment",
        exact: true,
      })
      .click();
    const body = (await submitted).postDataJSON();
    expect(body.amount).toBe("75.00");
    expect(body.tendered_amount).toBe(kind === "refund" ? "75.00" : "100.00");
    expect(body.returned_amount).toBe(kind === "refund" ? "0.00" : "25.00");
    expect(body.is_credit_note).toBe(kind === "refund");
    await expect(amount).toHaveValue("75");
  });
}
