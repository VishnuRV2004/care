import { ArrowUpRight } from "lucide-react";
import { KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

import { HrefLink } from "@/lib/router/HrefLink";

import { PendingBalanceDetail } from "@/types/facility/salesSummary";

interface PendingBalancesDialogProps {
  facilityId: string;
  rows: PendingBalanceDetail[];
  total: string;
  money: (value: string | number) => string;
}

// Let focused controls activate normally instead of the app's global Enter shortcut.
function keepNativeActivation(event: KeyboardEvent<HTMLElement>) {
  if (event.key === "Enter" || event.key === " ") event.stopPropagation();
}

export default function PendingBalancesDialog({
  facilityId,
  rows,
  total,
  money,
}: PendingBalancesDialogProps) {
  const { t } = useTranslation();
  const accountUrl = (row: PendingBalanceDetail) =>
    `/facility/${facilityId}/billing/account/${row.account_id}`;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          onKeyDown={keepNativeActivation}
          className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-left shadow-xs transition-colors hover:border-amber-400 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 focus-visible:ring-offset-2"
          data-cy="sales-pending"
          aria-label={t("owner_sales.view_pending")}
        >
          <span className="flex items-center justify-between gap-2 text-sm font-medium text-amber-900">
            {t("owner_sales.pending")}
            <ArrowUpRight className="size-4 shrink-0" aria-hidden="true" />
          </span>
          <span className="my-3 block break-words text-3xl font-semibold tracking-tight text-amber-950 tabular-nums">
            {money(total)}
          </span>
          <span className="block text-xs leading-relaxed text-amber-900">
            {t("owner_sales.pending_help", { count: rows.length })}
          </span>
          <span className="mt-3 block text-xs font-semibold text-amber-900 underline underline-offset-2">
            {t("owner_sales.view_patients")}
          </span>
        </button>
      </DialogTrigger>
      <DialogContent
        onKeyDown={keepNativeActivation}
        className="flex max-h-[85dvh] flex-col overflow-hidden sm:max-w-5xl"
        data-cy="pending-balances-dialog"
      >
        <DialogHeader className="pr-5 text-left">
          <DialogTitle>{t("owner_sales.pending_title")}</DialogTitle>
          <DialogDescription>
            {t("owner_sales.pending_description")}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
          <span>{t("owner_sales.pending_help", { count: rows.length })}</span>
          <span className="font-semibold tabular-nums">
            {t("owner_sales.outstanding", { amount: money(total) })}
          </span>
        </div>
        <div className="min-h-0 min-w-0 overflow-y-auto">
          {rows.length === 0 ? (
            <p
              role="status"
              className="py-8 text-center text-sm text-soft-foreground"
            >
              {t("owner_sales.no_pending")}
            </p>
          ) : (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">
                    {t("owner_sales.pending_title")}
                  </caption>
                  <thead className="sticky top-0 bg-card text-xs text-soft-foreground">
                    <tr className="border-b">
                      <th scope="col" className="p-3">
                        {t("owner_sales.patient")}
                      </th>
                      <th scope="col" className="p-3">
                        {t("owner_sales.treatment")}
                      </th>
                      <th
                        scope="col"
                        className="whitespace-nowrap p-3 text-right"
                      >
                        {t("owner_sales.total_bill")}
                      </th>
                      <th
                        scope="col"
                        className="whitespace-nowrap p-3 text-right"
                      >
                        {t("owner_sales.paid")}
                      </th>
                      <th scope="col" className="p-3 text-right">
                        {t("owner_sales.balance")}
                      </th>
                      <th scope="col" className="p-3">
                        <span className="sr-only">
                          {t("owner_sales.open_account")}
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr
                        key={row.account_id}
                        className="border-b align-top last:border-0"
                        data-cy="pending-account-row"
                      >
                        <td className="p-3 font-medium text-foreground">
                          {row.patient_name}
                        </td>
                        <td className="max-w-64 p-3 text-soft-foreground">
                          <ul className="space-y-1">
                            {row.treatments.map((title) => (
                              <li key={title}>{title}</li>
                            ))}
                          </ul>
                        </td>
                        <td className="whitespace-nowrap p-3 text-right tabular-nums">
                          {money(row.total_bill)}
                        </td>
                        <td className="whitespace-nowrap p-3 text-right tabular-nums">
                          {money(row.total_paid)}
                        </td>
                        <td className="whitespace-nowrap p-3 text-right font-semibold text-amber-900 tabular-nums">
                          {money(row.balance)}
                        </td>
                        <td className="p-3">
                          <HrefLink
                            href={accountUrl(row)}
                            className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-primary-700 underline underline-offset-2"
                          >
                            {t("owner_sales.open_account")}
                            <ArrowUpRight
                              className="size-3"
                              aria-hidden="true"
                            />
                          </HrefLink>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="space-y-3 md:hidden">
                {rows.map((row) => (
                  <article
                    key={row.account_id}
                    className="rounded-lg border p-4"
                    data-cy="pending-account-mobile"
                  >
                    <h3 className="font-semibold text-foreground">
                      {row.patient_name}
                    </h3>
                    <p className="mt-1 text-sm text-soft-foreground">
                      {row.treatments.join(", ")}
                    </p>
                    <dl className="mt-4 space-y-2 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt>{t("owner_sales.total_bill")}</dt>
                        <dd className="tabular-nums">
                          {money(row.total_bill)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt>{t("owner_sales.paid")}</dt>
                        <dd className="tabular-nums">
                          {money(row.total_paid)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3 font-semibold text-amber-900">
                        <dt>{t("owner_sales.balance")}</dt>
                        <dd className="tabular-nums">{money(row.balance)}</dd>
                      </div>
                    </dl>
                    <HrefLink
                      href={accountUrl(row)}
                      className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary-700 underline underline-offset-2"
                    >
                      {t("owner_sales.open_account")}
                      <ArrowUpRight className="size-4" aria-hidden="true" />
                    </HrefLink>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="flex justify-end border-t pt-3">
          <DialogClose asChild>
            <Button variant="outline">{t("owner_sales.close_pending")}</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}
