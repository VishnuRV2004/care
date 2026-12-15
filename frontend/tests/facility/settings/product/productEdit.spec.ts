import { faker } from "@faker-js/faker";
import { expect, test } from "@playwright/test";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test.describe("Product Edit", () => {
  let facilityId: string;
  let productUrl: string;
  let productPath: string;

  test.beforeEach(async ({ request }) => {
    facilityId = getFacilityId();
    const listUrl = `${getApiUrl()}/api/v1/facility/${facilityId}/product/`;
    const headers = getApiHeaders();
    const products = await request.get(`${listUrl}?status=active&limit=1`, {
      headers,
    });
    await expect(products).toBeOK();
    const { results } = await products.json();
    expect(results.length).toBeGreaterThan(0);

    // Own the edited record so parallel inventory workflows cannot change it.
    // The API legitimately returns null for both optional fields.
    const created = await request.post(listUrl, {
      headers,
      data: {
        status: "active",
        product_knowledge: results[0].product_knowledge.slug,
        batch: { lot_number: faker.string.uuid() },
        expiration_date: null,
        standard_pack_size: null,
        extensions: {},
      },
    });
    await expect(created).toBeOK();
    const product = await created.json();
    expect(product).toMatchObject({
      expiration_date: null,
      standard_pack_size: null,
    });
    productUrl = `${listUrl}${product.id}/`;
    productPath = `/facility/${facilityId}/settings/product/${product.id}`;
  });

  test("should update product status and revert with unset optional fields", async ({
    page,
    request,
  }) => {
    await page.goto(productPath);
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(page.getByLabel("Expiration Date")).toHaveValue("");
    await expect(page.getByLabel("Standard Pack Size")).toHaveValue("");

    await page.getByLabel("Status").click();
    await page.getByRole("option", { name: "Inactive" }).click();
    const update = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === new URL(productUrl).pathname &&
        response.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Update" }).click();
    const updated = await update;
    expect(updated.ok(), await updated.text()).toBe(true);

    await expect(page).toHaveURL(new RegExp(`${productPath}$`));

    await expect(page.getByText("Back to list")).toBeVisible();
    const updatedToast = page.getByText("Product updated successfully");
    await expect(updatedToast).toBeVisible();
    await expect(updatedToast).toBeHidden();

    // Revert status to active as part of cleanup
    await page.getByRole("link", { name: "Edit" }).click();
    await page.getByLabel("Status").click();
    await page.getByRole("option", { name: "Active", exact: true }).click();
    const revert = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === new URL(productUrl).pathname &&
        response.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Update" }).click();
    const reverted = await revert;
    expect(reverted.ok(), await reverted.text()).toBe(true);

    await expect(updatedToast).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${productPath}$`));
    await page.getByRole("link", { name: "Edit" }).click();
    await expect(page.getByLabel("Status")).toHaveText("Active");
    await expect(page.getByLabel("Expiration Date")).toHaveValue("");
    await expect(page.getByLabel("Standard Pack Size")).toHaveValue("");

    const saved = await request.get(productUrl, { headers: getApiHeaders() });
    await expect(saved).toBeOK();
    expect(await saved.json()).toMatchObject({
      status: "active",
      expiration_date: null,
      standard_pack_size: null,
    });
  });

  for (const timezoneId of ["UTC", "Asia/Kolkata"]) {
    test.describe(`expiration dates in ${timezoneId}`, () => {
      test.use({ timezoneId });

      test("should save and clear optional expiration date and pack size", async ({
        page,
        request,
      }) => {
        await page.goto(`${productPath}/edit`);
        await page.getByLabel("Expiration Date").fill("2031-06-29");
        await page.getByLabel("Standard Pack Size").fill("12");
        const update = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === new URL(productUrl).pathname &&
            response.request().method() === "PUT",
        );
        await page.getByRole("button", { name: "Update" }).click();
        const updated = await update;
        expect(updated.ok(), await updated.text()).toBe(true);
        const selectedMidnight = await page.evaluate(() =>
          new Date(2031, 5, 29).toISOString(),
        );
        expect(updated.request().postDataJSON()).toMatchObject({
          expiration_date: selectedMidnight,
        });
        const persisted = await request.get(productUrl, {
          headers: getApiHeaders(),
        });
        await expect(persisted).toBeOK();
        expect(
          new Date((await persisted.json()).expiration_date).toISOString(),
        ).toBe(selectedMidnight);
        await expect(page).toHaveURL(new RegExp(`${productPath}$`));
        await page.getByRole("link", { name: "Edit" }).click();
        await expect(page.getByLabel("Expiration Date")).toHaveValue(
          "2031-06-29",
        );
        await expect(page.getByLabel("Standard Pack Size")).toHaveValue("12");

        await page.getByLabel("Expiration Date").fill("");
        await page.getByLabel("Standard Pack Size").fill("");
        const clear = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === new URL(productUrl).pathname &&
            response.request().method() === "PUT",
        );
        await page.getByRole("button", { name: "Update" }).click();
        const cleared = await clear;
        expect(cleared.ok(), await cleared.text()).toBe(true);
        expect(cleared.request().postDataJSON()).toMatchObject({
          expiration_date: null,
          standard_pack_size: null,
        });
        await expect(page).toHaveURL(new RegExp(`${productPath}$`));
        await page.getByRole("link", { name: "Edit" }).click();
        await expect(page.getByLabel("Expiration Date")).toHaveValue("");
        await expect(page.getByLabel("Standard Pack Size")).toHaveValue("");

        const saved = await request.get(productUrl, {
          headers: getApiHeaders(),
        });
        await expect(saved).toBeOK();
        expect(await saved.json()).toMatchObject({
          expiration_date: null,
          standard_pack_size: null,
        });
      });
    });
  }
});
