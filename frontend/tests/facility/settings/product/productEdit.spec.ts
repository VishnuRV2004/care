import { faker } from "@faker-js/faker";
import { type APIRequestContext, expect, test } from "@playwright/test";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

type ProductType = "medication" | "nutritional_product" | "consumable";

const EXPIRY_REQUIRED_MESSAGE =
  "Expiration date is required for medicines and nutritional products";

/**
 * Own the edited record so parallel inventory workflows cannot change it.
 * The API accepts a product without the two optional fields.
 */
async function createProduct(
  request: APIRequestContext,
  productType: ProductType,
  expirationDate: string | null = null,
) {
  const facilityId = getFacilityId();
  const headers = getApiHeaders();
  const knowledge = await request.get(
    `${getApiUrl()}/api/v1/product_knowledge/?facility=${facilityId}&product_type=${productType}&status=active&limit=1`,
    { headers },
  );
  await expect(knowledge).toBeOK();
  const { results } = await knowledge.json();
  expect(
    results.length,
    `The test facility must include a ${productType} fixture`,
  ).toBeGreaterThan(0);

  const listUrl = `${getApiUrl()}/api/v1/facility/${facilityId}/product/`;
  const created = await request.post(listUrl, {
    headers,
    data: {
      status: "active",
      product_knowledge: results[0].slug,
      batch: { lot_number: faker.string.uuid() },
      expiration_date: expirationDate,
      standard_pack_size: null,
      extensions: {},
    },
  });
  await expect(created).toBeOK();
  const product = await created.json();
  expect(product.product_knowledge.product_type).toBe(productType);
  expect(product.standard_pack_size).toBeNull();
  if (!expirationDate) expect(product.expiration_date).toBeNull();

  return {
    productUrl: `${listUrl}${product.id}/`,
    productPath: `/facility/${facilityId}/settings/product/${product.id}`,
  };
}

test.describe("Product Edit", () => {
  test.describe("consumable", () => {
    let productUrl: string;
    let productPath: string;

    test.beforeEach(async ({ request }) => {
      ({ productUrl, productPath } = await createProduct(
        request,
        "consumable",
      ));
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
              new URL(response.url()).pathname ===
                new URL(productUrl).pathname &&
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
              new URL(response.url()).pathname ===
                new URL(productUrl).pathname &&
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

  // Medicines and nutritional products are dispensed against their expiry
  // date, so the form insists on one for them.
  for (const productType of ["medication", "nutritional_product"] as const) {
    test.describe(productType, () => {
      test("should not let the expiration date be removed", async ({
        page,
        request,
      }) => {
        const { productUrl, productPath } = await createProduct(
          request,
          productType,
          "2031-06-29T00:00:00Z",
        );
        let updates = 0;
        page.on("request", (sent) => {
          if (
            sent.method() === "PUT" &&
            new URL(sent.url()).pathname === new URL(productUrl).pathname
          ) {
            updates += 1;
          }
        });

        await page.goto(`${productPath}/edit`);
        await expect(page.getByLabel("Expiration Date")).not.toHaveValue("");
        await page.getByLabel("Expiration Date").fill("");
        // Retiring the product is no way around the rule.
        await page.getByLabel("Status").click();
        await page.getByRole("option", { name: "Inactive" }).click();
        await page.getByRole("button", { name: "Update" }).click();

        await expect(page.getByText(EXPIRY_REQUIRED_MESSAGE)).toBeVisible();
        await expect(page).toHaveURL(new RegExp(`${productPath}/edit$`));
        expect(updates).toBe(0);

        await page.getByLabel("Expiration Date").fill("2032-01-15");
        await expect(page.getByText(EXPIRY_REQUIRED_MESSAGE)).toBeHidden();
        const update = page.waitForResponse(
          (response) =>
            new URL(response.url()).pathname === new URL(productUrl).pathname &&
            response.request().method() === "PUT",
        );
        await page.getByRole("button", { name: "Update" }).click();
        const updated = await update;
        expect(updated.ok(), await updated.text()).toBe(true);

        const selectedMidnight = await page.evaluate(() =>
          new Date(2032, 0, 15).toISOString(),
        );
        const saved = await request.get(productUrl, {
          headers: getApiHeaders(),
        });
        await expect(saved).toBeOK();
        const product = await saved.json();
        expect(product.status).toBe("inactive");
        expect(new Date(product.expiration_date).toISOString()).toBe(
          selectedMidnight,
        );
      });
    });
  }

  test("should retire an undated medicine but need a date to bring it back", async ({
    page,
    request,
  }) => {
    // Products saved without a date before the rule existed must stay usable.
    const { productUrl, productPath } = await createProduct(
      request,
      "medication",
    );
    const waitForUpdate = () =>
      page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === new URL(productUrl).pathname &&
          response.request().method() === "PUT",
      );

    await page.goto(`${productPath}/edit`);
    await expect(page.getByLabel("Expiration Date")).toHaveValue("");
    await page.getByLabel("Status").click();
    await page.getByRole("option", { name: "Inactive" }).click();
    const retire = waitForUpdate();
    await page.getByRole("button", { name: "Update" }).click();
    const retired = await retire;
    expect(retired.ok(), await retired.text()).toBe(true);
    await expect(page).toHaveURL(new RegExp(`${productPath}$`));

    await page.getByRole("link", { name: "Edit" }).click();
    await expect(page.getByLabel("Status")).toHaveText("Inactive");
    await page.getByLabel("Status").click();
    await page.getByRole("option", { name: "Active", exact: true }).click();
    await page.getByRole("button", { name: "Update" }).click();
    await expect(page.getByText(EXPIRY_REQUIRED_MESSAGE)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${productPath}/edit$`));

    // The message follows the status: an inactive product needs no date.
    await page.getByLabel("Status").click();
    await page.getByRole("option", { name: "Inactive" }).click();
    await expect(page.getByText(EXPIRY_REQUIRED_MESSAGE)).toBeHidden();
    await page.getByLabel("Status").click();
    await page.getByRole("option", { name: "Active", exact: true }).click();
    await expect(page.getByText(EXPIRY_REQUIRED_MESSAGE)).toBeVisible();

    await page.getByLabel("Expiration Date").fill("2031-06-29");
    const activate = waitForUpdate();
    await page.getByRole("button", { name: "Update" }).click();
    const activated = await activate;
    expect(activated.ok(), await activated.text()).toBe(true);

    const saved = await request.get(productUrl, { headers: getApiHeaders() });
    await expect(saved).toBeOK();
    const product = await saved.json();
    expect(product.status).toBe("active");
    expect(product.expiration_date).not.toBeNull();
  });
});
