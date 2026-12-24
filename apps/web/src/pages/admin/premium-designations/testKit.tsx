// 지정 화면 테스트 공용. 실제 라우터와 react-query 안에 그린다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toaster } from "@/components/ui/toast";
import PremiumDesignationsAdmin from "@/pages/admin/premium-designations/PremiumDesignationsAdmin";
import { PREMIUM_DESIGNATIONS_PATH } from "@/pages/admin/premium-designations/paths";
import { ConfirmAdminHost } from "@/pages/admin/shared/confirmAdmin";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

export const BASE = "admin/premium-designations";
export const PATH = PREMIUM_DESIGNATIONS_PATH;

export const item = {
  id: "d1",
  studentId: "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11",
  studentName: "김지원",
  tenantName: "위닝학원",
  startDate: "2026-03-01",
  endDate: "2027-02-28",
  timeZone: "Europe/Paris",
  releasedAt: null,
  version: 3,
  needsCleanup: false,
  restoreReason: null,
  classNeeded: false,
};

export function renderDesignations(initialPath = PATH, canEdit = true) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(
    [{ path: `${PATH}/*`, element: <PremiumDesignationsAdmin /> }],
    { initialEntries: [initialPath] },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <SectionEditAccessProvider value={canEdit}>
        <RouterProvider router={router} />
      </SectionEditAccessProvider>
      <ConfirmAdminHost />
      <Toaster />
    </QueryClientProvider>,
  );
  return { router, client, ...view };
}
