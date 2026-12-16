import { ChargeItemDefinitionBase } from "@/types/billing/chargeItemDefinition/chargeItemDefinition";
import {
  ProductKnowledgeBase,
  ProductKnowledgeType,
} from "@/types/inventory/productKnowledge/productKnowledge";

export enum ProductStatusOptions {
  active = "active",
  inactive = "inactive",
  entered_in_error = "entered_in_error",
}

export const PRODUCT_STATUS_COLORS = {
  active: "primary",
  inactive: "secondary",
  entered_in_error: "destructive",
} as const satisfies Record<ProductStatusOptions, string>;

/**
 * Medicines and nutritional products are dispensed against their expiry date,
 * so they must carry one. Consumables such as gloves may have none.
 */
export const productTypeRequiresExpiry = (productType?: ProductKnowledgeType) =>
  productType === ProductKnowledgeType.medication ||
  productType === ProductKnowledgeType.nutritional_product;

export type ProductBatch = {
  lot_number?: string;
};

export interface ProductBase {
  id: string;
  status: ProductStatusOptions;
  batch?: ProductBatch;
  expiration_date?: string | null;
  standard_pack_size?: number | null;
  purchase_price?: string;
}

export interface ProductCreate extends Omit<ProductBase, "id"> {
  product_knowledge: string;
  charge_item_definition?: string;
  extensions: Record<string, unknown>;
}

export interface ProductUpdate extends ProductBase {
  charge_item_definition?: string;
  product_knowledge: string;
  extensions: Record<string, unknown>;
}

export interface ProductRead extends ProductBase {
  product_knowledge: ProductKnowledgeBase;
  charge_item_definition?: ChargeItemDefinitionBase;
  extensions?: Record<string, unknown>;
}
