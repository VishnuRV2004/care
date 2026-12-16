import { HttpMethod, Type } from "@/Utils/request/types";

export interface SalesTotals {
  sales: string;
  receipts: string;
  refunds: string;
  collected: string;
}

export interface SalesSummary {
  date: string;
  month: string;
  timezone: string;
  currency: string;
  as_of: string;
  day: SalesTotals;
  month_totals: SalesTotals;
  trend: (SalesTotals & { date: string })[];
  pending_balance: string;
  credit_balance: string;
  pending_accounts: number;
  pending_details: PendingBalanceDetail[];
}

export interface PendingBalanceDetail {
  account_id: string;
  account_name: string;
  patient_id: string;
  patient_name: string;
  treatments: string[];
  total_bill: string;
  total_paid: string;
  balance: string;
}

export const salesSummaryApi = {
  path: "/api/v1/facility/{facilityId}/sales_summary/",
  method: HttpMethod.GET,
  TRes: Type<SalesSummary>(),
} as const;
