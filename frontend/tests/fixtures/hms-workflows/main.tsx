import careConfig from "@careConfig";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import i18next from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";

import { PermissionProvider } from "@/context/PermissionContext";
import { ShortcutProvider } from "@/context/ShortcutContext";
import { AuthUserContext, type AuthContextType } from "@/hooks/useAuthUser";
import { CareAppsContext } from "@/hooks/useCareApps";
import { setRouter } from "@/lib/router/routerRef";
import { TokenSlotButton } from "@/pages/Appointments/BookAppointment/AppointmentSlotPicker";
import { groupSlotsByAvailability } from "@/pages/Appointments/utils";
import { MarkInvoiceAsBalancedDialog } from "@/pages/Facility/billing/invoice/components/MarkInvoiceAsBalancedDialog";
import { PaymentReconciliationSheet } from "@/pages/Facility/billing/PaymentReconciliationSheet";
import { DispenseLotSelector } from "@/pages/Facility/services/inventory/DispenseLotSelector";
import { LotSelection } from "@/pages/Facility/services/pharmacy/billMedications/formSchema";
import { useInventoryItemsAutoSelect } from "@/pages/Facility/services/pharmacy/billMedications/utils/useInventoryItemsAutoSelect";
import OrganizationUsers from "@/pages/Organization/OrganizationUsers";
import { InvoiceRead, InvoiceStatus } from "@/types/billing/invoice/invoice";
import { PaymentReconciliationPaymentMethod } from "@/types/billing/paymentReconciliation/paymentReconciliation";
import { InventoryRead } from "@/types/inventory/product/inventory";
import { ProductKnowledgeBase } from "@/types/inventory/productKnowledge/productKnowledge";
import { TokenSlot } from "@/types/scheduling/schedule";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});
careConfig.defaultPaymentMethod = PaymentReconciliationPaymentMethod.cash;
careConfig.paymentLocationRequired = false;
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
const auth: AuthContextType = {
  user: undefined,
  isAuthenticating: false,
  isVerifyingMFA: false,
  isUserLoading: false,
  signIn: async () => {
    throw new Error("Synthetic fixture has no sign-in");
  },
  verifyMFA: async () => {
    throw new Error("Synthetic fixture has no sign-in");
  },
  signOut: async () => {},
  endSessionKeepingDrafts: async () => {},
  patientLogin: () => {},
  patientToken: null,
};
const product = {
  id: "synthetic-product",
  name: "Synthetic medicine",
  base_unit: {
    code: "{tbl}",
    display: "tablets",
    system: "http://unitsofmeasure.org",
  },
} as ProductKnowledgeBase;
const manualLot = {
  id: "manual-lot",
  net_content: "10",
  status: "active",
  product: {
    batch: { lot_number: "Kept manual lot" },
    product_knowledge: product,
  },
} as InventoryRead;
const invoiceBase = {
  id: "synthetic-invoice",
  number: "SYN-1",
  status: InvoiceStatus.issued,
  is_refund: false,
  total_gross: "100",
  total_payments: "40",
  total_credit_notes: "0",
  account: { id: "synthetic-account" },
  charge_items: [],
  note: "",
  payment_terms: "",
} as InvoiceRead;

function AutoStock({
  initiallyManual,
  withoutQuantity = false,
}: {
  initiallyManual: boolean;
  withoutQuantity?: boolean;
}) {
  const [lots, setLots] = useState<LotSelection[]>(
    initiallyManual
      ? [{ item: manualLot, quantity: "2", autoSelected: false }]
      : [],
  );
  const {
    autoSelectInventoryItems,
    isAutoSelectingInventoryItems,
    isAutoSelectInventoryError,
  } = useInventoryItemsAutoSelect({
    facilityId: "synthetic-facility",
    locationId: "synthetic-location",
    productKnowledge: product,
    dosageInstructions: withoutQuantity
      ? []
      : [
          {
            as_needed_boolean: true,
            dose_and_rate: {
              type: "ordered",
              dose_quantity: { value: "105", unit: product.base_unit },
            },
          },
        ],
    onSelect: setLots,
    enabled: lots.every((lot) => lot.autoSelected),
  });
  return (
    <>
      <button
        disabled={isAutoSelectingInventoryItems}
        onClick={() => autoSelectInventoryItems()}
      >
        Auto select lots
      </button>
      {isAutoSelectInventoryError && (
        <p role="alert">{i18next.t("auto_select_inventory_error")}</p>
      )}
      <output aria-label="Selected inventory">
        {JSON.stringify(lots.map(({ item, quantity }) => [item.id, quantity]))}
      </output>
      <button
        onClick={() =>
          client.invalidateQueries({ queryKey: ["dispensableItems"] })
        }
      >
        Refresh inventory
      </button>
    </>
  );
}
function ManualStock({ initiallySelected }: { initiallySelected: boolean }) {
  const [lots, setLots] = useState<LotSelection[]>(
    initiallySelected
      ? [{ item: manualLot, quantity: "2", autoSelected: false }]
      : [],
  );
  return (
    <>
      <DispenseLotSelector
        facilityId="synthetic-facility"
        locationId="synthetic-location"
        productKnowledgeId={product.id}
        value={lots[0]}
        selected={lots}
        onChange={setLots}
      />
      <output aria-label="Selected inventory">
        {JSON.stringify(lots.map(({ item, quantity }) => [item.id, quantity]))}
      </output>
      <button
        onClick={() =>
          client.invalidateQueries({ queryKey: ["dispensableItems"] })
        }
      >
        Refresh inventory
      </button>
    </>
  );
}
function Billing({ refund }: { refund: boolean }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [invoice, setInvoice] = useState<InvoiceRead>({
    ...invoiceBase,
    ...(refund
      ? {
          total_gross: "-100",
          total_payments: "0",
          total_credit_notes: "40",
          is_refund: true,
        }
      : {}),
  });
  return (
    <>
      <button onClick={() => setOpen(true)}>Open payment</button>
      <button onClick={() => setConfirm(true)}>Balance invoice</button>
      <PaymentReconciliationSheet
        open={open}
        onOpenChange={setOpen}
        facilityId="synthetic-facility"
        accountId="synthetic-account"
        invoice={invoice}
        isCreditNote={refund}
      />
      <MarkInvoiceAsBalancedDialog
        invoice={invoice}
        open={confirm}
        onOpenChange={setConfirm}
        onConfirm={() => {}}
      />
      <button onClick={() => setInvoice({ ...invoice })}>
        Refresh invoice
      </button>
    </>
  );
}
function Fixture() {
  const kind = new URLSearchParams(location.search).get("case");
  if (kind === "auto" || kind === "auto-manual" || kind === "auto-no-quantity")
    return (
      <AutoStock
        initiallyManual={kind !== "auto"}
        withoutQuantity={kind === "auto-no-quantity"}
      />
    );
  if (kind === "stock" || kind === "stock-selected")
    return <ManualStock initiallySelected={kind === "stock-selected"} />;
  if (kind === "payment" || kind === "refund")
    return <Billing refund={kind === "refund"} />;
  if (kind === "users")
    return <OrganizationUsers id="synthetic-organization" />;
  const slots = [1, 10].map((capacity, index) => ({
    id: `slot-${index}`,
    allocated: index,
    start_datetime: "2099-01-01T09:00:00Z",
    end_datetime: "2099-01-01T10:00:00Z",
    availability: {
      id: `availability-${index}`,
      name: "Morning",
      tokens_per_slot: capacity,
      schedule: { id: `schedule-${index}`, name: "Same" },
    },
  })) as TokenSlot[];
  return (
    <>
      {groupSlotsByAvailability(slots).map(({ availability, slots }) => (
        <section key={availability.id} aria-label={availability.id}>
          {slots.map((slot) => (
            <TokenSlotButton
              key={slot.id}
              slot={slot}
              availability={availability}
              selectedSlotId={undefined}
              onClick={() => {}}
            />
          ))}
        </section>
      ))}
    </>
  );
}
const root = createRootRoute({ component: Fixture });
const route = createRoute({ getParentRoute: () => root, path: "$" });
const router = createRouter({
  routeTree: root.addChildren([route]),
  history: createMemoryHistory({ initialEntries: ["/workflow"] }),
});
setRouter(router);
createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18next}>
    <QueryClientProvider client={client}>
      <AuthUserContext.Provider value={auth}>
        <CareAppsContext.Provider value={[]}>
          <PermissionProvider userPermissions={[]}>
            <ShortcutProvider>
              <RouterProvider router={router} />
            </ShortcutProvider>
          </PermissionProvider>
        </CareAppsContext.Provider>
      </AuthUserContext.Provider>
    </QueryClientProvider>
  </I18nextProvider>,
);
