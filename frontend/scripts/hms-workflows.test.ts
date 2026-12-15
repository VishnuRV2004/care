import assert from "node:assert/strict";
import { test } from "node:test";

import { groupSlotsByAvailability } from "../src/pages/Appointments/utils";
import {
  getInvoiceOutstanding,
  getInvoicePaymentDefault,
} from "../src/pages/Facility/billing/invoice/balance";
import { getDispensableInventoryQueryParams } from "../src/pages/Facility/services/inventory/utils";
import { selectLots } from "../src/pages/Facility/services/pharmacy/billMedications/utils/useInventoryItemsAutoSelect";
import { buildDispenseUpdate } from "../src/pages/Facility/services/pharmacy/hooks/useUpdateDispenseOrderStatus";
import { DispenseOrderStatus } from "../src/types/emr/dispenseOrder/dispenseOrder";
import {
  MedicationDispenseRead,
  MedicationDispenseStatus,
} from "../src/types/emr/medicationDispense/medicationDispense";
import { MedicationCategory } from "../src/types/emr/medicationRequest/medicationRequest";
import { InventoryRead } from "../src/types/inventory/product/inventory";
import inventoryApi from "../src/types/inventory/product/inventoryApi";
import { TokenSlot } from "../src/types/scheduling/schedule";
import { decimal } from "../src/Utils/decimal";
import query from "../src/Utils/request/query";

const scenarios = [
  ["partial payment", "100", "40", "0", "60", "60", "0"],
  ["refund reduces net paid", "100", "100", "20", "20", "20", "0"],
  ["settled ordinary invoice", "100", "120", "20", "0", "0", "0"],
  ["ordinary overpayment", "100", "140", "0", "-40", "0", "40"],
  ["refund invoice", "-100", "0", "0", "-100", "0", "100"],
  ["partially refunded invoice", "-100", "0", "40", "-60", "0", "60"],
  ["settled refund invoice", "-100", "0", "100", "0", "0", "0"],
  ["receipt on a refund invoice", "-100", "20", "40", "-80", "0", "80"],
  ["excessive refund", "-100", "0", "120", "20", "20", "0"],
  [
    "decimal precision",
    "100.123456",
    "40.000001",
    "0.000001",
    "60.123456",
    "60.123456",
    "0",
  ],
];
for (const [name, gross, paid, refunded, due, collect, refund] of scenarios) {
  test(`invoice balance and directional default: ${name}`, () => {
    const invoice = {
      total_gross: gross,
      total_payments: paid,
      total_credit_notes: refunded,
    };
    assert.equal(getInvoiceOutstanding(invoice).toString(), due);
    assert.equal(getInvoicePaymentDefault(invoice, false).toString(), collect);
    assert.equal(getInvoicePaymentDefault(invoice, true).toString(), refund);
  });
}

test("status changes preserve inpatient, community and discharge categories", () => {
  for (const category of [
    MedicationCategory.inpatient,
    MedicationCategory.community,
    MedicationCategory.discharge,
  ]) {
    const dispense = {
      id: `synthetic-${category}`,
      category,
      status: MedicationDispenseStatus.preparation,
      when_prepared: "2099-01-01T09:00:00Z",
      dosage_instruction: [],
    } as unknown as MedicationDispenseRead;
    for (const newStatus of [
      DispenseOrderStatus.draft,
      DispenseOrderStatus.in_progress,
      DispenseOrderStatus.completed,
    ]) {
      const request = buildDispenseUpdate({ newStatus }, [dispense]);
      assert.equal(request?.body?.datapoints[0].category, category);
      assert.equal(request?.body?.datapoints[0].id, dispense.id);
    }
    assert.equal(
      buildDispenseUpdate({ newStatus: DispenseOrderStatus.in_progress }, [
        { ...dispense, status: MedicationDispenseStatus.completed },
        { ...dispense, status: MedicationDispenseStatus.cancelled },
      ]),
      null,
    );
    assert.equal(
      buildDispenseUpdate({ newStatus: DispenseOrderStatus.abandoned }, [
        dispense,
      ]),
      null,
    );
  }
});

function slot(
  id: string,
  availabilityId: string,
  capacity: number,
  allocated: number,
  start = "2099-01-01T09:00:00Z",
): TokenSlot {
  return {
    id,
    allocated,
    start_datetime: start,
    end_datetime: "2099-01-01T12:00:00Z",
    availability: {
      id: availabilityId,
      name: "Morning",
      tokens_per_slot: capacity,
      schedule: {
        id: `schedule-${availabilityId}`,
        name: "Same schedule name",
      },
    },
  } as TokenSlot;
}

test("same-name availabilities retain capacities, schedules and slot ordering", () => {
  const groups = groupSlotsByAvailability([
    slot("a-late", "availability-a", 1, 0, "2099-01-01T11:00:00Z"),
    slot("b", "availability-b", 10, 1),
    slot("a-early", "availability-a", 1, 0, "2099-01-01T08:00:00Z"),
    slot("full", "availability-full", 1, 1),
    slot("overallocated", "availability-over", 1, 2),
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups[0].slots.map(({ id }) => id),
    ["a-early", "a-late"],
  );
  assert.equal(groups[1].availability.id, "availability-b");
  assert.equal(
    groups[1].availability.tokens_per_slot - groups[1].slots[0].allocated,
    9,
  );
  assert.equal(groups[1].availability.schedule.id, "schedule-availability-b");
});

function lot(index: number, quantity = "1", expiry?: string): InventoryRead {
  return {
    id: `synthetic-lot-${index}`,
    status: "active",
    net_content: quantity,
    product: {
      expiration_date: expiry,
      batch: { lot_number: `Batch-${index}` },
    },
  } as InventoryRead;
}

test("dispensing queries traverse all pages with server lot search and include undated stock", async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    "localStorage",
  );
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: () => null },
  });
  t.after(() => {
    if (descriptor)
      Object.defineProperty(globalThis, "localStorage", descriptor);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  const inventory = Array.from({ length: 105 }, (_, index) => lot(index));
  const offsets: number[] = [];
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const params = new URL(input, "http://localhost").searchParams;
    const offset = Number(params.get("offset"));
    offsets.push(offset);
    assert.equal(params.get("lot_number"), "BATCH");
    assert.equal(params.has("dispensable_after"), true);
    assert.equal(params.has("product_expiration_date_after"), false);
    // The server may cap pages below the client's requested size.
    return Response.json({
      count: inventory.length,
      results: inventory.slice(offset, offset + 37),
    });
  });
  const result = await query.paginated(inventoryApi.list, {
    pathParams: {
      facilityId: "synthetic-facility",
      locationId: "synthetic-location",
    },
    queryParams: getDispensableInventoryQueryParams(
      "synthetic-product",
      "  BATCH  ",
    ),
  })({ signal: new AbortController().signal });
  assert.deepEqual(offsets, [0, 37, 74]);
  assert.equal(result.results.length, 105);
  const selected = selectLots(result.results, decimal("104.2"));
  assert.equal(selected.length, 105);
  assert.equal(selected.at(-1)?.item.id, "synthetic-lot-104");
  assert.equal(
    selected.every(({ autoSelected }) => autoSelected),
    true,
  );
});

test("auto-selection skips restricted and fractional-empty lots and rounds required quantity up", () => {
  const result = selectLots(
    [
      lot(1, "100", "2000-01-01"),
      lot(2, "0"),
      lot(3, "0.9"),
      lot(4, "1.9"),
      lot(5, "10", "2099-01-01"),
    ],
    decimal("2.2"),
  );
  assert.deepEqual(
    result.map(({ item, quantity }) => [item.id, quantity]),
    [
      ["synthetic-lot-4", "1"],
      ["synthetic-lot-5", "2"],
    ],
  );
});
