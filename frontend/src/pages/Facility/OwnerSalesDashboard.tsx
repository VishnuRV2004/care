import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { HrefLink } from "@/lib/router/HrefLink";

import query from "@/Utils/request/query";
import { salesSummaryApi } from "@/types/facility/salesSummary";

import PendingBalancesDialog from "./PendingBalancesDialog";

interface OwnerSalesDashboardProps {
  facilityId: string;
}

const billingLinks = [
  { path: "invoices", label: "owner_sales.invoices" },
  { path: "payments", label: "owner_sales.payments" },
  { path: "account", label: "owner_sales.accounts" },
];

export default function OwnerSalesDashboard({
  facilityId,
}: OwnerSalesDashboardProps) {
  const { t, i18n } = useTranslation();
  const [period, setPeriod] = useState<"day" | "month">("day");
  const [date, setDate] = useState(() =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
      new Date(),
    ),
  );
  const { data, isPending, isError, isFetching, refetch } = useQuery({
    queryKey: ["owner-sales-summary", facilityId, date],
    queryFn: query(salesSummaryApi, {
      pathParams: { facilityId },
      queryParams: { date },
    }),
    refetchInterval: 60_000,
  });
  const money = (value: string | number) =>
    new Intl.NumberFormat(i18n.language, {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 2,
    }).format(Number(value));
  const totals = period === "day" ? data?.day : data?.month_totals;
  const billing = `/facility/${facilityId}/billing`;
  const chartData = data?.trend.map((row) => ({
    day: row.date.slice(-2),
    sales: Number(row.sales),
    collected: Number(row.collected),
  }));

  return (
    <section
      aria-labelledby="owner-sales-title"
      className="space-y-5"
      data-cy="owner-sales-dashboard"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-primary-700">
            {t("owner_sales.eyebrow")}
          </p>
          <h2
            id="owner-sales-title"
            className="text-2xl font-semibold tracking-tight text-foreground"
          >
            {t("owner_sales.title")}
          </h2>
          <p className="mt-1 text-sm text-soft-foreground">
            {t("owner_sales.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex rounded-lg border bg-card p-1"
            role="group"
            aria-label={t("owner_sales.period")}
          >
            {(["day", "month"] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={period === value ? "primary" : "ghost"}
                aria-pressed={period === value}
                onClick={() => setPeriod(value)}
              >
                {t(`owner_sales.${value}`)}
              </Button>
            ))}
          </div>
          <Input
            aria-label={t(
              period === "day"
                ? "owner_sales.select_date"
                : "owner_sales.select_month",
            )}
            type={period === "day" ? "date" : "month"}
            className="w-auto bg-card"
            min={period === "day" ? "2000-01-01" : "2000-01"}
            max={period === "day" ? "2100-12-31" : "2100-12"}
            value={period === "day" ? date : date.slice(0, 7)}
            onChange={(event) => {
              if (event.target.value)
                setDate(
                  period === "day"
                    ? event.target.value
                    : `${event.target.value}-01`,
                );
            }}
          />
          <Button
            variant="outline"
            size="icon"
            aria-label={t("owner_sales.refresh")}
            disabled={isFetching}
            onClick={() => refetch()}
          >
            <RefreshCw
              className={`size-4 ${isFetching ? "animate-spin" : ""}`}
            />
          </Button>
        </div>
      </div>

      {isPending ? (
        <p
          role="status"
          className="rounded-xl border bg-card p-8 text-soft-foreground"
        >
          {t("owner_sales.loading")}
        </p>
      ) : isError || !data || !totals ? (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-5"
        >
          <p>{t("owner_sales.error")}</p>
          <Button variant="outline" className="mt-3" onClick={() => refetch()}>
            {t("owner_sales.retry")}
          </Button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <div
              className="rounded-xl border bg-card p-5 shadow-xs"
              data-cy="sales-billed"
            >
              <p className="text-sm font-medium text-soft-foreground">
                {t("owner_sales.billed")}
              </p>
              <p className="my-3 break-words text-3xl font-semibold tracking-tight tabular-nums text-foreground">
                {money(totals.sales)}
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t("owner_sales.billed_help")}
              </p>
            </div>
            <div
              className="rounded-xl border border-primary-200 bg-primary-50 p-5 shadow-xs"
              data-cy="sales-collected"
            >
              <p className="text-sm font-medium text-primary-800">
                {t("owner_sales.collected")}
              </p>
              <p className="my-3 break-words text-3xl font-semibold tracking-tight tabular-nums text-primary-900">
                {money(totals.collected)}
              </p>
              <p className="text-xs leading-relaxed text-primary-800">
                {t("owner_sales.collected_help", {
                  receipts: money(totals.receipts),
                  refunds: money(totals.refunds),
                })}
              </p>
            </div>
            <PendingBalancesDialog
              facilityId={facilityId}
              rows={data.pending_details ?? []}
              total={data.pending_balance}
              money={money}
            />
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
            <span>{t("owner_sales.timezone")}</span>
            <span>
              {t("owner_sales.credit", { amount: money(data.credit_balance) })}
            </span>
            <span>
              {t("owner_sales.updated", {
                time: new Intl.DateTimeFormat(i18n.language, {
                  timeZone: data.timezone,
                  hour: "2-digit",
                  minute: "2-digit",
                }).format(new Date(data.as_of)),
              })}
            </span>
          </div>
          {period === "month" && (
            <div className="rounded-xl border bg-card p-5">
              <h3 className="font-semibold text-foreground">
                {t("owner_sales.trend")}
              </h3>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("owner_sales.trend_help")}
              </p>
              <div
                className="mt-5 h-64 w-full"
                role="img"
                aria-label={t("owner_sales.chart_label")}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 0, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} stroke="#e5e7eb" />
                    <XAxis
                      dataKey="day"
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11 }}
                    />
                    <YAxis
                      width={60}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fontSize: 11 }}
                    />
                    <Tooltip formatter={(value) => money(Number(value))} />
                    <Legend />
                    <Bar
                      dataKey="sales"
                      name={t("owner_sales.billed")}
                      fill="#64748b"
                      radius={[3, 3, 0, 0]}
                    />
                    <Bar
                      dataKey="collected"
                      name={t("owner_sales.collected")}
                      fill="#047857"
                      radius={[3, 3, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <details className="mt-4 border-t pt-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {t("owner_sales.breakdown")}
                </summary>
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <caption className="sr-only">
                      {t("owner_sales.breakdown")}
                    </caption>
                    <thead>
                      <tr className="border-b">
                        <th className="py-2">{t("owner_sales.date")}</th>
                        <th className="py-2 text-right">
                          {t("owner_sales.billed")}
                        </th>
                        <th className="py-2 text-right">
                          {t("owner_sales.collected")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.trend.map((row) => (
                        <tr key={row.date} className="border-b last:border-0">
                          <td className="py-2">{row.date}</td>
                          <td className="py-2 text-right tabular-nums">
                            {money(row.sales)}
                          </td>
                          <td className="py-2 text-right tabular-nums">
                            {money(row.collected)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            {billingLinks.map(({ path, label }) => (
              <HrefLink
                key={path}
                href={`${billing}/${path}`}
                className="inline-flex items-center gap-1 rounded-lg border bg-card px-3 py-2 text-sm font-medium text-soft-foreground hover:bg-muted-background focus-visible:ring-2 focus-visible:ring-primary-600"
              >
                {t(label)}
                <ArrowUpRight className="size-4" />
              </HrefLink>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("owner_sales.definitions")}
          </p>
        </>
      )}
    </section>
  );
}
