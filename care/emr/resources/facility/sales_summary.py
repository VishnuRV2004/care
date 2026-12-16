"""Read-only owner reporting from posted billing records, in clinic local time."""

from calendar import monthrange
from datetime import datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db.models import Case, DecimalField, F, Sum, When
from django.db.models.functions import TruncDate
from django.utils import timezone

from care.emr.models.account import Account
from care.emr.models.invoice import Invoice
from care.emr.models.organization import FacilityOrganizationUser
from care.emr.models.payment_reconciliation import PaymentReconciliation
from care.security.roles.role import FACILITY_ADMIN_ROLE

CLINIC_TIMEZONE = ZoneInfo("Asia/Kolkata")
ZERO = Decimal(0)
MIN_REPORT_YEAR = 2000
MAX_REPORT_YEAR = 2100


def can_view_sales_summary(user, facility):
    return (
        user.is_superuser
        or FacilityOrganizationUser.objects.filter(
            user=user,
            organization__facility=facility,
            organization__org_type="root",
            organization__deleted=False,
            role__name=FACILITY_ADMIN_ROLE.name,
            role__is_archived=False,
            role__deleted=False,
        ).exists()
    )


def get_sales_summary(facility, selected_date):
    month_start = selected_date.replace(day=1)
    days = monthrange(selected_date.year, selected_date.month)[1]
    next_month = month_start + timedelta(days=days)
    start = datetime.combine(month_start, time.min, CLINIC_TIMEZONE)
    end = datetime.combine(next_month, time.min, CLINIC_TIMEZONE)
    # Drafts, cancellations, errors, deleted records and locked invoices are not sales.
    invoices = Invoice.objects.filter(
        facility=facility,
        status__in=["issued", "balanced"],
        locked=False,
        account__deleted=False,
        account__status__in=["active", "inactive", "on_hold"],
    )
    payments = PaymentReconciliation.objects.filter(
        facility=facility,
        status="active",
        outcome="complete",
        account__deleted=False,
        account__status__in=["active", "inactive", "on_hold"],
    )
    signed_payment = Case(
        When(is_credit_note=True, then=-F("amount")),
        default=F("amount"),
        output_field=DecimalField(),
    )
    sales_by_day = {
        row["day"]: row
        for row in invoices.filter(issue_date__gte=start, issue_date__lt=end)
        .annotate(day=TruncDate("issue_date", tzinfo=CLINIC_TIMEZONE))
        .values("day")
        .annotate(sales=Sum("total_gross"))
    }
    payments_by_day = {
        row["day"]: row
        for row in payments.filter(reconciliation_type__in=["payment", "advance"])
        .filter(payment_datetime__gte=start, payment_datetime__lt=end)
        .annotate(day=TruncDate("payment_datetime", tzinfo=CLINIC_TIMEZONE))
        .values("day")
        .annotate(
            receipts=Sum(
                Case(
                    When(is_credit_note=False, then=F("amount")),
                    default=ZERO,
                    output_field=DecimalField(),
                )
            ),
            refunds=Sum(
                Case(
                    When(is_credit_note=True, then=F("amount")),
                    default=ZERO,
                    output_field=DecimalField(),
                )
            ),
        )
    }
    trend = []
    for offset in range(days):
        day = month_start + timedelta(days=offset)
        sale = sales_by_day.get(day, {}).get("sales") or ZERO
        payment = payments_by_day.get(day, {})
        receipts, refunds = (
            payment.get("receipts") or ZERO,
            payment.get("refunds") or ZERO,
        )
        trend.append(
            {
                "date": day.isoformat(),
                "sales": sale,
                "receipts": receipts,
                "refunds": refunds,
                "collected": receipts - refunds,
            }
        )

    # Aggregate each side separately: joining invoices and payments would multiply totals.
    account_sales = dict(
        invoices.values("account_id")
        .annotate(total=Sum("total_gross"))
        .values_list("account_id", "total")
    )
    account_payments = dict(
        payments.values("account_id")
        .annotate(total=Sum(signed_payment))
        .values_list("account_id", "total")
    )
    accounts = list(
        Account.objects.filter(
            facility=facility, status__in=["active", "inactive", "on_hold"]
        )
        .select_related("patient")
        .order_by("patient__name", "id")
    )
    balances = {
        account.pk: account_sales.get(account.pk, ZERO)
        - account_payments.get(account.pk, ZERO)
        for account in accounts
    }
    pending_ids = {pk for pk, balance in balances.items() if balance > ZERO}
    treatments = {}
    for invoice in (
        invoices.filter(account_id__in=pending_ids)
        .only("account_id", "title", "charge_items_copy")
        .order_by("issue_date", "id")
    ):
        titles = [
            item.get("title")
            for item in invoice.charge_items_copy
            if isinstance(item, dict) and item.get("title")
        ]
        if not titles and invoice.title:
            titles = [invoice.title]
        treatments.setdefault(invoice.account_id, []).extend(titles)
    pending_details = [
        {
            "account_id": str(account.external_id),
            "account_name": account.name,
            "patient_id": str(account.patient.external_id),
            "patient_name": account.patient.name,
            "treatments": list(
                dict.fromkeys(treatments.get(account.pk) or [account.name])
            ),
            "total_bill": account_sales.get(account.pk, ZERO),
            "total_paid": account_payments.get(account.pk, ZERO),
            "balance": balances[account.pk],
        }
        for account in accounts
        if account.pk in pending_ids
    ]
    day_row = next(row for row in trend if row["date"] == selected_date.isoformat())
    keys = ["sales", "receipts", "refunds", "collected"]
    result = {
        "date": selected_date.isoformat(),
        "month": month_start.strftime("%Y-%m"),
        "timezone": str(CLINIC_TIMEZONE),
        "currency": "INR",
        "as_of": timezone.now().isoformat(),
        "day": {key: day_row[key] for key in keys},
        "month_totals": {key: sum((row[key] for row in trend), ZERO) for key in keys},
        "trend": trend,
        "pending_balance": sum(
            (balance for balance in balances.values() if balance > ZERO), ZERO
        ),
        "credit_balance": -sum(
            (balance for balance in balances.values() if balance < ZERO), ZERO
        ),
        "pending_accounts": len(pending_details),
        "pending_details": pending_details,
    }

    # Strings preserve decimal precision across JSON clients.
    def money_strings(value):
        if isinstance(value, Decimal):
            return format(value, ".2f")
        if isinstance(value, dict):
            return {key: money_strings(item) for key, item in value.items()}
        if isinstance(value, list):
            return [money_strings(item) for item in value]
        return value

    return money_strings(result)
