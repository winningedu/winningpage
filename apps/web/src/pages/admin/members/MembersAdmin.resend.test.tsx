// 회원 상세 발송 이력의 프리미엄 발송 이름과 재발송(ADM-013).

import "@testing-library/jest-dom/vitest";
import { screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: true } },
}));

const http = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  put: vi.fn(),
}));

vi.mock("@/lib/http/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/http/client")>()),
  api: http,
}));

vi.mock("@/pages/admin/shared/AdminEngine", () => ({
  AdminTable: ({
    rows,
    onEdit,
  }: {
    rows: { id: string; name: string }[];
    onEdit: (row: unknown) => void;
  }) => (
    <div>
      {rows.map((row) => (
        <button key={row.id} type="button" onClick={() => onEdit(row)}>
          {`열기 ${row.name}`}
        </button>
      ))}
    </div>
  ),
}));

import { toast } from "@/components/ui/toast";
import { renderMembers, routeApi } from "@/pages/admin/members/testHelpers";

const KIM = {
  id: "p-student",
  name: "김학생",
  member_type: "student",
  created_at: "2026-01-01T00:00:00Z",
};

const log = (id: number, template_key: string, status = "failed") => ({
  id,
  template_key,
  channel: "알림톡",
  subject: null,
  message: `본문 ${id}`,
  status,
  provider_message: null,
  sent_at: "2026-12-20T00:00:00Z",
});
const HISTORY = [log(1, "premiumReport")];

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-student": KIM,
    "admin/members/p-student/messages": { items: HISTORY },
  });
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test.each([
  ["premiumDesignated", "프리미엄 회원 지정"],
  ["premiumEnding", "프리미엄 이용 종료 예정"],
  ["premiumGuide", "프리미엄 학교 안내문 등록"],
  ["premiumReport", "프리미엄 리포트 자료 등록"],
  ["premiumConsult", "프리미엄 상담 요청"],
  ["premiumConsultantChanged", "프리미엄 담당 컨설턴트 변경"],
])("%s 발송은 %s 로 보인다", async (key, label) => {
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-student": KIM,
    "admin/members/p-student/messages": { items: [log(1, key, "sent")] },
  });
  renderMembers("/admin/members/p-student/msg");
  expect(await screen.findByRole("cell", { name: label })).toBeInTheDocument();
});
