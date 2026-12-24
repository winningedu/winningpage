// 연락처 원본은 서버 API 로만 받는다. 마스킹 해제와 다운로드가 각각 contact, export 를 부른다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: true } },
}));

// 게이트(비밀번호 재확인과 사유)는 바로 통과시킨다.
vi.mock("@/pages/admin/shared/SensitiveActionGate", () => ({
  useSensitiveActionGate: () => ({
    requestAccess: (options: { onGranted: () => void }) => options.onGranted(),
    gate: null,
  }),
}));

const csv = vi.hoisted(() => ({ downloadCsv: vi.fn() }));
vi.mock("@/pages/admin/shared/csvExport", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/pages/admin/shared/csvExport")>()),
  downloadCsv: csv.downloadCsv,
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

import { renderMembers, routeApi } from "@/pages/admin/members/testHelpers";

const KIM = {
  id: "p-kim",
  name: "김학생",
  member_type: "student",
  created_at: "2026-01-01T00:00:00Z",
  phone: "010-****-2222",
  email: "st*****@example.com",
  guardian_phone: "010-****-6666",
};

const CONTACT = {
  phone: "010-1111-2222",
  email: "student@example.com",
  landline: null,
  guardian_phone: "010-5555-6666",
  links: [
    { linkId: "l-1", phone: "010-7777-8888", email: "parent@example.com" },
  ],
};

beforeEach(() => {
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/export": {
      items: [
        { ...KIM, phone: "010-1111-2222", email: "student@example.com" },
        { ...KIM, id: "p-other", phone: "010-9999-0000" },
      ],
    },
    "admin/members/p-kim": KIM,
    "admin/members/p-kim/contact": CONTACT,
    "admin/members/p-kim/links": {
      items: [
        {
          linkId: "l-1",
          status: "approved",
          profile: {
            id: "p-parent",
            name: "학부모",
            phone: "010-****-8888",
            email: "pa****@example.com",
          },
        },
      ],
    },
    "admin/tenant-options": { items: [] },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const contactCalls = () =>
  http.get.mock.calls.filter((c) => c[0] === "admin/members/p-kim/contact");

describe("MembersAdmin 연락처 원본 (A4, A5, REV-01#16.3)", () => {
  test("해제 전에는 contact 를 부르지 않고, 해제하면 본인과 연결 상대 원본이 보인다 (A4)", async () => {
    renderMembers("/admin/members/p-kim", true);
    await screen.findByText("pa****@example.com");
    expect(contactCalls()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "마스킹 해제" }));

    expect(await screen.findByText("parent@example.com")).toBeInTheDocument();
    expect(screen.getByText("student@example.com")).toBeInTheDocument();
    expect(screen.getByLabelText("학부모 핸드폰")).toHaveValue("010-5555-6666");
    expect(contactCalls()).toHaveLength(1);
  });

  test("다시 가리면 원본이 화면에서 사라진다 (A4)", async () => {
    renderMembers("/admin/members/p-kim", true);
    await screen.findByText("pa****@example.com");
    fireEvent.click(screen.getByRole("button", { name: "마스킹 해제" }));
    await screen.findByText("parent@example.com");

    fireEvent.click(screen.getByRole("button", { name: "개인정보 마스킹" }));

    expect(screen.queryByText("parent@example.com")).toBeNull();
    expect(screen.queryByText("student@example.com")).toBeNull();
  });

  test("다운로드는 목록과 같은 검색 조건으로 서버가 보낸 원본 전체를 내보낸다 (A5)", async () => {
    renderMembers("/admin/members?q=김&type=student&page=1", true);
    await waitFor(() =>
      expect(screen.queryByLabelText("회원 목록을 불러오는 중")).toBeNull(),
    );

    fireEvent.click(screen.getByRole("button", { name: "엑셀 다운로드" }));

    await waitFor(() => expect(csv.downloadCsv).toHaveBeenCalledTimes(1));
    expect(csv.downloadCsv.mock.calls[0]?.[1]).toEqual([
      expect.objectContaining({ id: "p-kim", phone: "010-1111-2222" }),
      expect.objectContaining({ id: "p-other" }),
    ]);
    expect(http.get).toHaveBeenCalledWith("admin/members/export", {
      searchParams: { q: "김", type: "student" },
    });
  });
});
