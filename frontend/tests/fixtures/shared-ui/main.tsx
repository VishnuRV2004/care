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

import { RouteErrorBoundary } from "@/components/Common/ErrorBoundary";
import { ResponseCard } from "@/components/Facility/ConsultationDetails/QuestionnaireResponsesList";
import { AllergyQuestion } from "@/components/Questionnaire/QuestionTypes/AllergyQuestion";
import { BackupCodesDialog } from "@/components/Users/BackupCodesDialog";
import { TOTPSetupDialog } from "@/components/Users/TOTPSetupDialog";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ShortcutProvider } from "@/context/ShortcutContext";
import { type AuthContextType, AuthUserContext } from "@/hooks/useAuthUser";
import { useCurrentLocation } from "@/lib/router/location";
import { getRouter, setRouter } from "@/lib/router/routerRef";
import TagConfigTable from "@/pages/Admin/TagConfig/components/TagConfigTable";
import {
  TagCategory,
  type TagConfig,
  TagResource,
  TagStatus,
} from "@/types/emr/tagConfig/tagConfig";
import type { QuestionnaireResponse as FormResponse } from "@/types/questionnaire/form";
import {
  type QuestionnaireResponse,
  QuestionnaireResponseStatus,
} from "@/types/questionnaire/questionnaireResponse";

import type { UserReadMinimal } from "@/types/user/user";

import "@/style/index.css";
import en from "../../../public/locale/en.json";

await i18next.init({
  lng: "en",
  fallbackLng: "en",
  resources: { en: { translation: en } },
});
const auth: AuthContextType = {
  user: undefined,
  isAuthenticating: false,
  isVerifyingMFA: false,
  isUserLoading: false,
  signIn: async () => {
    throw new Error("No sign-in in this synthetic fixture");
  },
  verifyMFA: async () => {
    throw new Error("No sign-in in this synthetic fixture");
  },
  signOut: async () => {},
  endSessionKeepingDrafts: async () => {},
  patientLogin: () => {},
  patientToken: null,
};
const author: UserReadMinimal = {
  id: "synthetic-author",
  username: "fixture",
  first_name: "Synthetic",
  last_name: "Author",
  phone_number: "",
  last_login: "2026-12-15T10:00:00Z",
  profile_picture_url: "",
  gender: "male",
  mfa_enabled: false,
  deleted: false,
  communication: [],
  qualification: [],
};
const response: QuestionnaireResponse = {
  id: "synthetic-response",
  created_date: "2026-12-15T10:00:00Z",
  modified_date: "2026-12-15T10:00:00Z",
  subject_id: "synthetic-patient",
  encounter: null,
  status: QuestionnaireResponseStatus.Completed,
  questionnaire: {
    id: "filed-revision",
    title: "Synthetic clinical response",
    slug: "synthetic",
    questions: [],
    status: "active",
    subject_type: "patient",
  },
  questionnaire_latest_revision_id: "latest-revision",
  responses: [],
  created_by: author,
  updated_by: author,
};
const tags: TagConfig[] = ["Alpha", "Beta", "Gamma"].map((display, index) => ({
  id: display.toLowerCase(),
  display,
  description: "Synthetic tag",
  category: TagCategory.CLINICAL,
  resource: TagResource.PATIENT,
  status: TagStatus.ACTIVE,
  priority: index,
  metadata: {},
  system_generated: false,
  has_children: false,
  level_cache: 1,
  cache_expiry: "2026-12-15T10:00:00Z",
}));
function Crash({ fail }: { fail: boolean }) {
  const [count, setCount] = useState(0);
  if (fail) throw new Error("Synthetic route render failure");
  return (
    <button onClick={() => setCount(count + 1)}>
      Healthy child count {count}
    </button>
  );
}
function AllergyFixture() {
  const [response, setResponse] = useState<FormResponse>({
    question_id: "synthetic-allergy-question",
    structured_type: "allergy_intolerance",
    link_id: "synthetic-allergy",
    values: [
      {
        type: "allergy_intolerance",
        value: [
          {
            id: "synthetic-allergy",
            clinical_status: "active",
            verification_status: "confirmed",
            category: "food",
            criticality: "low",
            code: {
              code: "synthetic",
              system: "synthetic",
              display: "Synthetic allergy",
            },
            encounter: "synthetic-encounter",
          },
        ],
      },
    ],
  });
  return (
    <>
      <AllergyQuestion
        patientId="preview"
        question={{
          id: response.question_id,
          link_id: response.link_id,
          text: "Synthetic allergy question",
          type: "structured",
          structured_type: "allergy_intolerance",
        }}
        questionnaireResponse={response}
        updateQuestionnaireResponseCB={(values) =>
          setResponse({ ...response, values })
        }
      />
      <output aria-label="Allergy response">
        {JSON.stringify(response.values)}
      </output>
    </>
  );
}
function Fixture() {
  const kind = new URLSearchParams(window.location.search).get("case");
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [titleAction, setTitleAction] = useState("");
  const [archived, setArchived] = useState("");
  const [shellCount, setShellCount] = useState(0);
  const location = useCurrentLocation();
  if (kind === "allergy") return <AllergyFixture />;
  if (kind === "mfa")
    return (
      <>
        <button onClick={() => setOpen(true)}>Open MFA setup</button>
        <TOTPSetupDialog
          open={open}
          onOpenChange={setOpen}
          setupData={{
            secret_key: "SYNTHETICKEYONLY",
            uri: "otpauth://totp/Synthetic?secret=JBSWY3DPEHPK3PXP",
          }}
          onVerify={() => setError("Synthetic invalid verification code")}
          verificationError={error}
          isVerifying={false}
        />
      </>
    );
  if (kind === "backup")
    return (
      <>
        <button onClick={() => setOpen(true)}>Open backup codes</button>
        <BackupCodesDialog
          open={open}
          onOpenChange={setOpen}
          backupCodes={Array.from(
            { length: 12 },
            (_, i) => "TEST-" + String(i).padStart(4, "0"),
          )}
        />
      </>
    );
  if (kind === "tags")
    return (
      <>
        <TagConfigTable
          configs={tags}
          isLoading={false}
          onView={() => {}}
          onArchive={(tag) => setArchived(tag.id)}
          showArchiveAction
        />
        <output aria-label="Archived tag">{archived}</output>
      </>
    );
  if (kind === "boundary")
    return (
      <>
        <button onClick={() => setShellCount(shellCount + 1)}>
          Shell count {shellCount}
        </button>
        <button onClick={() => getRouter().navigate({ href: "/broken" })}>
          Open broken page
        </button>
        <button onClick={() => getRouter().navigate({ href: "/healthy" })}>
          Open healthy page
        </button>
        <button
          onClick={() => getRouter().navigate({ href: "/healthy?tab=details" })}
        >
          Change healthy query
        </button>
        <RouteErrorBoundary
          fallback={<p role="alert">Synthetic page fallback</p>}
        >
          <Crash fail={location.pathname === "/broken"} />
        </RouteErrorBoundary>
      </>
    );
  if (kind === "div-trigger")
    return (
      <Collapsible>
        <CollapsibleTrigger asChild>
          <div>Custom div trigger</div>
        </CollapsibleTrigger>
        <CollapsibleContent>Expanded custom content</CollapsibleContent>
      </Collapsible>
    );
  return (
    <>
      <section aria-label="Entered in error response">
        <ResponseCard
          item={{
            ...response,
            status: QuestionnaireResponseStatus.EnteredInError,
          }}
          patientId="synthetic-patient"
          readOnly
          onTitleClick={setTitleAction}
        />
      </section>
      <section aria-label="Completed response">
        <ResponseCard
          item={response}
          patientId="synthetic-patient"
          readOnly
          onTitleClick={setTitleAction}
        />
      </section>
      <output aria-label="Opened questionnaire">{titleAction}</output>
    </>
  );
}
const root = createRootRoute({ component: Fixture });
const route = createRoute({ getParentRoute: () => root, path: "$" });
const router = createRouter({
  routeTree: root.addChildren([route]),
  history: createMemoryHistory({ initialEntries: ["/healthy"] }),
});
setRouter(router);
createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18next}>
    <QueryClientProvider client={new QueryClient()}>
      <AuthUserContext.Provider value={auth}>
        <ShortcutProvider>
          <RouterProvider router={router} />
        </ShortcutProvider>
      </AuthUserContext.Provider>
    </QueryClientProvider>
  </I18nextProvider>,
);
