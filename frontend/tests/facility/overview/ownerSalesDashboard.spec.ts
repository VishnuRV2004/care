import { expect, test } from "@playwright/test";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

const report = {
  date: "2026-12-16",
  month: "2026-12",
  timezone: "Asia/Kolkata",
  currency: "INR",
  as_of: "2026-12-16T10:00:00Z",
  day: {
    sales: "32000.00",
    receipts: "15000.00",
    refunds: "0.00",
    collected: "15000.00",
  },
  month_totals: {
    sales: "42000.00",
    receipts: "25000.00",
    refunds: "0.00",
    collected: "25000.00",
  },
  trend: [
    {
      date: "2026-12-01",
      sales: "10000.00",
      receipts: "10000.00",
      refunds: "0.00",
      collected: "10000.00",
    },
    {
      date: "2026-12-16",
      sales: "32000.00",
      receipts: "15000.00",
      refunds: "0.00",
      collected: "15000.00",
    },
  ],
  pending_balance: "17000.00",
  credit_balance: "0.00",
  pending_accounts: 2,
  pending_details: [
    {
      account_id: "10000000-0000-4000-8000-000000000001",
      account_name: "Root canal account",
      patient_id: "20000000-0000-4000-8000-000000000001",
      patient_name: "Demo Patient One",
      treatments: ["Root canal"],
      total_bill: "20000.00",
      total_paid: "10000.00",
      balance: "10000.00",
    },
    {
      account_id: "10000000-0000-4000-8000-000000000002",
      account_name: "Crown account",
      patient_id: "20000000-0000-4000-8000-000000000002",
      patient_name: "Demo Patient Two",
      treatments: ["Dental crown"],
      total_bill: "12000.00",
      total_paid: "5000.00",
      balance: "7000.00",
    },
  ],
};

test.describe("Owner sales dashboard", () => {
  let facilityId: string;

  test.beforeEach(async ({ page }) => {
    facilityId = getFacilityId();
    await page.route(
      (url) => url.pathname === `/api/v1/facility/${facilityId}/`,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), can_view_sales_summary: true },
        });
      },
    );
    await page.route(
      (url) => url.pathname === `/api/v1/facility/${facilityId}/sales_summary/`,
      (route) => route.fulfill({ json: report }),
    );
  });

  test("shows daily and monthly amounts without changing current pending debt", async ({
    page,
  }) => {
    await page.goto(`/facility/${facilityId}/overview`);
    await expect(page.locator('[data-cy="sales-billed"]')).toContainText(
      "₹32,000.00",
    );
    await expect(page.locator('[data-cy="sales-collected"]')).toContainText(
      "₹15,000.00",
    );
    await expect(page.locator('[data-cy="sales-pending"]')).toContainText(
      "₹17,000.00",
    );
    await page.getByRole("button", { name: "Monthly", exact: true }).click();
    await expect(page.locator('[data-cy="sales-billed"]')).toContainText(
      "₹42,000.00",
    );
    await expect(page.locator('[data-cy="sales-collected"]')).toContainText(
      "₹25,000.00",
    );
    await expect(page.locator('[data-cy="sales-pending"]')).toContainText(
      "₹17,000.00",
    );
    await expect(
      page.getByRole("heading", { name: "Daily sales and collections" }),
    ).toBeVisible();
  });

  test("opens patient treatments and matching balances with account links", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(`/facility/${facilityId}/overview`);
    const trigger = page.getByRole("button", {
      name: "View patients with pending balances",
      exact: true,
    });
    await trigger.click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByRole("heading", { name: "Patients with pending balances" }),
    ).toBeVisible();
    await expect(dialog).toContainText("Outstanding: ₹17,000.00");
    const rows = dialog.locator('[data-cy="pending-account-row"]');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("Demo Patient One");
    await expect(rows.nth(0)).toContainText("Root canal");
    await expect(rows.nth(0).getByRole("cell").nth(2)).toHaveText("₹20,000.00");
    await expect(rows.nth(0).getByRole("cell").nth(3)).toHaveText("₹10,000.00");
    await expect(rows.nth(0).getByRole("cell").nth(4)).toHaveText("₹10,000.00");
    await expect(
      rows.nth(0).getByRole("link", { name: "Open account" }),
    ).toHaveAttribute(
      "href",
      `/facility/${facilityId}/billing/account/${report.pending_details[0].account_id}`,
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", { name: "Close details", exact: true })
      .click();
    await expect(dialog).toBeHidden();
  });

  test("keeps pending details readable on mobile", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/facility/${facilityId}/overview`);
    await page
      .getByRole("button", {
        name: "View patients with pending balances",
        exact: true,
      })
      .click();
    const dialog = page.getByRole("dialog");
    const cards = dialog.locator('[data-cy="pending-account-mobile"]');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toBeVisible();
    await expect(cards.nth(0)).toContainText("Demo Patient One");
    await expect(cards.nth(0)).toContainText("Root canal");
    await expect(cards.nth(0)).toContainText("₹20,000.00");
    await expect(cards.nth(0)).toContainText("₹10,000.00");
    await expect
      .poll(() =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
    await dialog
      .getByRole("button", { name: "Close details", exact: true })
      .click();
    await expect(dialog).toBeHidden();
  });

  test("shows an explicit empty list when no accounts owe money", async ({
    page,
  }) => {
    await page.route(
      (url) => url.pathname === `/api/v1/facility/${facilityId}/sales_summary/`,
      (route) =>
        route.fulfill({
          json: {
            ...report,
            pending_balance: "0.00",
            pending_accounts: 0,
            pending_details: [],
          },
        }),
    );
    await page.goto(`/facility/${facilityId}/overview`);
    await page
      .getByRole("button", {
        name: "View patients with pending balances",
        exact: true,
      })
      .click();
    await expect(page.getByRole("dialog").getByRole("status")).toHaveText(
      "No patients have a pending balance.",
    );
  });

  test("does not request owner data without the capability", async ({
    page,
  }) => {
    let reportRequests = 0;
    await page.route(
      (url) => url.pathname === `/api/v1/facility/${facilityId}/sales_summary/`,
      (route) => {
        reportRequests++;
        return route.fulfill({ status: 403, json: { detail: "Forbidden" } });
      },
    );
    await page.route(
      (url) => url.pathname === `/api/v1/facility/${facilityId}/`,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: { ...(await response.json()), can_view_sales_summary: false },
        });
      },
    );
    const capabilityResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname ===
          `/api/v1/facility/${facilityId}/` &&
        response.request().method() === "GET",
    );
    await page.goto(`/facility/${facilityId}/overview`);
    expect(
      (await (await capabilityResponse).json()).can_view_sales_summary,
    ).toBe(false);
    await expect(
      page.getByRole("heading", { name: /^quick links$/i }),
    ).toBeVisible();
    await expect(page.locator('[data-cy="owner-sales-dashboard"]')).toHaveCount(
      0,
    );
    expect(reportRequests).toBe(0);
  });

  test("shows an error instead of misleading zero amounts", async ({
    page,
  }) => {
    await page.route(
      (url) => url.pathname === `/api/v1/facility/${facilityId}/sales_summary/`,
      (route) =>
        route.fulfill({
          status: 503,
          json: { detail: "Temporarily unavailable" },
        }),
    );
    await page.goto(`/facility/${facilityId}/overview`);
    await expect(
      page.locator('[data-cy="owner-sales-dashboard"]').getByRole("alert"),
    ).toContainText("Could not load sales totals");
    await expect(page.locator('[data-cy="sales-billed"]')).toHaveCount(0);
  });
});
