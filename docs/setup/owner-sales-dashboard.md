# Clinic owner sales dashboard

Open a facility's **Overview** page while signed in as a Facility Admin on its
root organization, or as a system administrator. Other staff do not see the
dashboard, and the summary API rejects their requests.

Select **Daily** or **Monthly**, then choose a date or month. Reporting dates use
India time (`Asia/Kolkata`) and amounts use INR. The selector and API support
2000 through 2100. Refresh manually or leave the dashboard open for its
one-minute refresh.

- **Billed sales:** signed gross amounts of issued/balanced invoices by issue
  date, including discounts and taxes. Refund invoices reduce sales. Draft,
  cancelled, erroneous, deleted and locked invoices are excluded.
- **Net collected:** completed active payments and advances by payment date,
  less refunds/credits. Internal account adjustments are not new collections.
- **Total pending balance:** current positive invoiced debt on each account,
  across all dates. Unissued charges are not included. A credit on one account
  does not hide another account's debt; remaining credits appear separately.

Click **Total pending balance** or **View patients** to open the unpaid accounts.
Each row shows the patient, billed treatment descriptions, total bill, net paid
amount and remaining balance. For example, a fictional root canal bill of
₹20,000 with ₹10,000 paid shows ₹10,000 outstanding. Multiple invoices on one
account are combined, and fully paid accounts are excluded. **Open account**
opens the existing billing workflow. On mobile the same figures appear in
scrollable cards. Escape or **Close details** closes the dialog and returns
focus to its trigger.

The monthly chart also has an accessible daily table. A failed summary request
shows an error and retry control instead of presenting zero sales.

## Implementation and verification

`GET /api/v1/facility/{facility_id}/sales_summary/?date=YYYY-MM-DD` returns the
daily/monthly totals, current pending account details and a daily trend for the
selected month. Monetary values are decimal strings. The facility response's
`can_view_sales_summary` capability controls the UI; access is also enforced on
the server. Invoice and payment sums are aggregated separately to avoid
multiplying totals when an account has several of each.

No database migrations, automatic sample records or new user credentials are
required. Existing Facility Admin assignments work without a role migration.

Backend regression tests:

```sh
python manage.py test care.emr.tests.test_owner_sales_summary --settings=config.settings.test
```

Frontend browser tests use the repository's standard synthetic facility and
authenticated storage setup. They stub report amounts, not authentication, and
never create or modify billing records:

```sh
cd frontend
npx playwright test tests/facility/overview/ownerSalesDashboard.spec.ts --project=chromium
```

Backend tests cover partial payments, exclusions and refunds, advances,
adjustments, midnight/month/year/leap boundaries, access restrictions, clinic
isolation, invalid dates and reconciliation of unpaid rows with the headline.
Browser tests cover period selection, account links, keyboard/focus behavior,
mobile layout, empty/error states and hiding the report without its capability.

## Screenshots

These examples use fictional patients and stubbed billing totals.

![Pending account details on desktop](../images/owner-sales-pending-desktop.png)

![Pending account details on mobile](../images/owner-sales-pending-mobile.png)
