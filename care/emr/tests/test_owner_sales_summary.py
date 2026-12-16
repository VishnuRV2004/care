from datetime import date, datetime
from decimal import Decimal

from django.test import TestCase
from rest_framework.test import APIClient

from care.emr.models.account import Account
from care.emr.models.invoice import Invoice
from care.emr.models.organization import FacilityOrganizationUser
from care.emr.models.patient import Patient
from care.emr.models.payment_reconciliation import PaymentReconciliation
from care.emr.resources.facility.sales_summary import CLINIC_TIMEZONE, get_sales_summary
from care.facility.models import Facility
from care.security.models import RoleModel
from care.users.models import User


class OwnerSalesSummaryTests(TestCase):
    def setUp(self):
        self.owner = User.objects.create(username="owner", phone_number="+447700900101")
        self.facility = Facility.objects.create(
            name="Test dental clinic", facility_type=3, created_by=self.owner
        )
        self.patient = Patient.objects.create(
            name="Test patient", blood_group="unknown"
        )
        self.account = Account.objects.create(
            facility=self.facility,
            patient=self.patient,
            name="Treatment",
            status="active",
            billing_status="open",
        )
        self.day = date(2026, 12, 16)
        self.now = datetime(2026, 12, 16, 10, tzinfo=CLINIC_TIMEZONE)
        self.url = f"/api/v1/facility/{self.facility.external_id}/sales_summary/"
        self.client = APIClient()
        self.client.force_authenticate(self.owner)

    def invoice(self, amount, **kwargs):
        values = {
            "facility": self.facility,
            "patient": self.patient,
            "account": self.account,
            "status": "issued",
            "total_gross": Decimal(amount),
            "issue_date": self.now,
        }
        values.update(kwargs)
        return Invoice.objects.create(**values)

    def payment(self, amount, **kwargs):
        values = {
            "facility": self.facility,
            "account": self.account,
            "status": "active",
            "outcome": "complete",
            "reconciliation_type": "payment",
            "kind": "deposit",
            "issuer_type": "patient",
            "method": "cash",
            "tendered_amount": Decimal(amount),
            "returned_amount": 0,
            "amount": Decimal(amount),
            "payment_datetime": self.now,
        }
        values.update(kwargs)
        return PaymentReconciliation.objects.create(**values)

    def test_partial_payment_and_daily_monthly_totals(self):
        self.invoice("20000")
        self.invoice(
            "5000", issue_date=datetime(2026, 12, 15, 10, tzinfo=CLINIC_TIMEZONE)
        )
        self.payment("10000")
        self.payment(
            "2000", payment_datetime=datetime(2026, 12, 15, 10, tzinfo=CLINIC_TIMEZONE)
        )
        response = self.client.get(self.url, {"date": "2026-12-16"})
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["day"]["sales"], "20000.00")
        self.assertEqual(data["day"]["collected"], "10000.00")
        self.assertEqual(data["month_totals"]["sales"], "25000.00")
        self.assertEqual(data["month_totals"]["collected"], "12000.00")
        self.assertEqual(data["pending_balance"], "13000.00")
        self.assertEqual(len(data["trend"]), 31)

    def test_exclusions_refunds_and_no_join_multiplication(self):
        self.invoice("20000")
        self.invoice("-2000", is_refund=True)
        for status in ["draft", "cancelled", "entered_in_error"]:
            self.invoice("9999", status=status)
        self.invoice("9999", locked=True)
        self.invoice("9999", deleted=True)
        self.payment("10000")
        self.payment("1000", is_credit_note=True)
        for overrides in [
            {"status": "cancelled"},
            {"status": "draft"},
            {"outcome": "queued"},
            {"outcome": "error"},
            {"outcome": "partial"},
            {"deleted": True},
        ]:
            self.payment("9999", **overrides)
        result = get_sales_summary(self.facility, self.day)
        self.assertEqual(result["day"]["sales"], "18000.00")
        self.assertEqual(result["day"]["collected"], "9000.00")
        self.assertEqual(result["day"]["refunds"], "1000.00")
        self.assertEqual(result["pending_balance"], "9000.00")

    def test_advances_do_not_hide_another_account_debt(self):
        self.invoice("20000")
        advance = Account.objects.create(
            facility=self.facility,
            patient=self.patient,
            name="Advance",
            status="active",
            billing_status="open",
        )
        self.payment("10000", account=advance, reconciliation_type="advance")
        result = get_sales_summary(self.facility, self.day)
        self.assertEqual(result["pending_balance"], "20000.00")
        self.assertEqual(result["credit_balance"], "10000.00")
        self.assertEqual(result["pending_accounts"], 1)

    def test_india_midnight_month_and_year_boundaries(self):
        from datetime import UTC

        self.invoice("100", issue_date=datetime(2026, 11, 30, 18, 29, tzinfo=UTC))
        self.invoice("200", issue_date=datetime(2026, 11, 30, 18, 30, tzinfo=UTC))
        self.invoice("400", issue_date=datetime(2026, 12, 31, 18, 30, tzinfo=UTC))
        result = get_sales_summary(self.facility, date(2026, 12, 1))
        self.assertEqual(result["day"]["sales"], "200.00")
        self.assertEqual(result["month_totals"]["sales"], "200.00")
        january = get_sales_summary(self.facility, date(2027, 1, 1))
        self.assertEqual(january["day"]["sales"], "400.00")
        self.assertEqual(
            len(get_sales_summary(self.facility, date(2028, 2, 1))["trend"]), 29
        )

    def test_internal_adjustments_are_not_money_collected(self):
        self.invoice("20000")
        self.payment("10000")
        self.payment("3000", reconciliation_type="adjustment")
        result = get_sales_summary(self.facility, self.day)
        self.assertEqual(result["day"]["collected"], "10000.00")
        self.assertEqual(result["pending_balance"], "7000.00")

    def test_pending_details_match_ledger_and_exclude_paid_accounts(self):
        self.invoice(
            "20000", title="Root canal", charge_items_copy=[{"title": "Root canal"}]
        )
        self.invoice("5000", title="Crown", charge_items_copy=[{"title": "Crown"}])
        self.invoice("9999", status="draft", title="Unissued treatment")
        self.payment("10000")
        self.payment("1000", is_credit_note=True)
        paid_account = Account.objects.create(
            facility=self.facility,
            patient=self.patient,
            name="Paid scaling",
            status="active",
            billing_status="closed_completed",
        )
        self.invoice("3000", account=paid_account)
        self.payment("3000", account=paid_account)
        result = self.client.get(self.url, {"date": "2026-12-16"}).json()
        self.assertEqual(len(result["pending_details"]), 1)
        row = result["pending_details"][0]
        self.assertEqual(row["account_id"], str(self.account.external_id))
        self.assertEqual(row["patient_name"], self.patient.name)
        self.assertEqual(row["treatments"], ["Root canal", "Crown"])
        self.assertEqual(row["total_bill"], "25000.00")
        self.assertEqual(row["total_paid"], "9000.00")
        self.assertEqual(row["balance"], "16000.00")
        self.assertEqual(row["balance"], result["pending_balance"])

    def test_owner_only_and_facility_isolation(self):
        other_owner = User.objects.create(
            username="other-owner", phone_number="+447700900102"
        )
        other_facility = Facility.objects.create(
            name="Other clinic", facility_type=3, created_by=other_owner
        )
        self.invoice("9999", facility=other_facility)
        self.assertEqual(self.client.get(self.url).status_code, 200)
        self.assertEqual(
            get_sales_summary(self.facility, self.day)["day"]["sales"], "0.00"
        )
        staff = User.objects.create(username="staff", phone_number="+447700900103")
        role = RoleModel.objects.create(name="Dental staff test")
        FacilityOrganizationUser.objects.create(
            organization=self.facility.default_internal_organization,
            user=staff,
            role=role,
        )
        self.client.force_authenticate(staff)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        self.client.force_authenticate(other_owner)
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(self.url).status_code, [401, 403])

    def test_invalid_date_and_empty_month(self):
        self.assertEqual(
            self.client.get(self.url, {"date": "2026-02-30"}).status_code, 400
        )
        self.assertEqual(
            self.client.get(self.url, {"date": "20261216"}).status_code, 400
        )
        self.assertEqual(
            self.client.get(self.url, {"date": "9999-12-31"}).status_code, 400
        )
        result = get_sales_summary(self.facility, date(2026, 2, 1))
        self.assertEqual(result["month_totals"]["sales"], "0.00")
        self.assertEqual(result["pending_balance"], "0.00")
        self.assertEqual(len(result["trend"]), 28)
