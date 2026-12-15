import careConfig from "@careConfig";
import { addMonths, endOfMonth } from "date-fns";

/**
 * Gets the expiration date threshold for dispensing products. Products with an
 * expiration date after this threshold is only allowed to be dispensed.
 */
export const getExpirationDateThresholdForDispensing = () => {
  const offset = careConfig.inventory.expiryMonthOffset;
  let date = new Date();

  if (offset) {
    date = addMonths(date, offset);
  }

  return endOfMonth(date);
};

/** Include undated stock as well as dated lots beyond the dispensing threshold. */
export const getDispensableInventoryQueryParams = (
  productKnowledgeId: string,
  lotNumber?: string,
) => ({
  product_knowledge: productKnowledgeId,
  status: "active",
  net_content_gt: 0,
  ordering: "product__expiration_date,created_date",
  dispensable_after: getExpirationDateThresholdForDispensing().toISOString(),
  lot_number: lotNumber?.trim() || undefined,
});
