// 온라인문의 관리 화면 테스트 공용. 실제 라우터와 react-query 안에 그린다.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toaster } from "@/components/ui/toast";
import QnaPostsAdmin from "@/pages/admin/qna/QnaPostsAdmin";
import { ConfirmAdminHost } from "@/pages/admin/shared/confirmAdmin";
import { SectionEditAccessProvider } from "@/pages/admin/shared/sectionEditAccess";

export const PATH = "/admin/qnaPosts";
export const LIST = "admin/qna/posts";

export const ID1 = "7f3c2a10-5b1e-4c55-9a52-0f6d1f8f9b11";
export const ID2 = "8a4d3b21-6c2f-4d66-8b63-1a7e2a9a0c22";
export const ATT1 = "9b5e4c32-7d3a-4e77-9c74-2b8f3b0b1d33";
const ATT2 = "ac6f5d43-8e4b-4f88-8d85-3c9a4c1c2e44";
export const ADMIN1 = "bd7a6e54-9f5c-4a99-9e96-4dab5d2d3f55";

export const usageRow = {
  id: ID1,
  number: 7,
  kind: "usage",
  title: "이용권 결제 영수증 재발급 문의",
  authorName: "김민준",
  status: "waiting",
  isSecret: true,
  hidden: false,
  deleted: false,
  redacted: false,
  answered: false,
  intro: null,
  assigneeName: null,
  createdAt: "2026-11-29T03:00:00Z",
};

export const introRow = {
  ...usageRow,
  id: ID2,
  number: 6,
  kind: "intro",
  title: "학교 단위 도입 견적 문의",
  authorName: "이수희",
  status: "consulting",
  hidden: true,
  deleted: true,
  intro: {
    orgName: "위닝고등학교",
    orgType: "school",
    contactName: "이수희",
    expectedUsers: 120,
  },
  assigneeName: "박담당",
  createdAt: "2026-11-28T03:00:00Z",
};

export function listBody(items: unknown[], total = items.length, page = 1) {
  return { items, total, page, pageSize: 20 };
}

export const usageDetail = {
  id: ID1,
  number: 7,
  kind: "usage",
  status: "waiting",
  title: "이용권 결제 영수증 재발급 문의",
  body: "영수증을 다시 받고 싶어요.\n연락처 010-1234-5678",
  isSecret: true,
  authorName: "김민준",
  authorOrg: "위닝고등학교",
  intro: null,
  answer: null,
  adminMemo: null,
  assigneeId: null,
  hiddenAt: null,
  redactedAt: null,
  original: null,
  deletedAt: null,
  createdAt: "2026-11-29T03:00:00Z",
  updatedAt: "2026-11-29 03:00:00.123456+00",
  attachments: [
    {
      id: ATT1,
      originalName: "영수증.pdf",
      mime: "application/pdf",
      byteSize: 2048,
      detached: false,
      createdAt: "2026-11-29T02:59:00Z",
    },
    {
      id: ATT2,
      originalName: "예전.png",
      mime: "image/png",
      byteSize: 1024,
      detached: true,
      createdAt: "2026-11-29T02:58:00Z",
    },
  ],
};

export const introDetail = {
  ...usageDetail,
  id: ID2,
  number: 6,
  kind: "intro",
  status: "received",
  intro: introRow.intro,
  attachments: [],
};

export function renderQna(
  initialPath = PATH,
  canEdit = true,
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
) {
  const router = createMemoryRouter(
    [{ path: `${PATH}/*`, element: <QnaPostsAdmin /> }],
    { initialEntries: [initialPath] },
  );
  const view = render(
    <QueryClientProvider client={client}>
      <SectionEditAccessProvider value={canEdit}>
        <RouterProvider router={router} />
      </SectionEditAccessProvider>
      <Toaster />
      <ConfirmAdminHost />
    </QueryClientProvider>,
  );
  return { router, client, ...view };
}
