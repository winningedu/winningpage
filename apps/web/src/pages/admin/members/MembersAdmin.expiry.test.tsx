// MembersAdmin 서비스 탭의 이용기간 끝 날짜. expires_at 은 배타 상한이라 마지막 이용일을 보인다.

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

import { renderMembers, routeApi } from "@/pages/admin/members/testHelpers";

const KIM = {
  id: "p-kim",
  name: "김학생",
  member_type: "student",
  created_at: "2026-01-01T00:00:00Z",
};

function mockServices(expiresAt: Date) {
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-kim": KIM,
    "admin/members/p-kim/links": { items: [] },
    "admin/members/p-kim/services": {
      items: [
        {
          id: "a-1",
          program_key: "growth",
          access_status: "active",
          payment_status: "paid",
          paid_amount: 18000,
          starts_at: new Date(2026, 10, 1).toISOString(),
          expires_at: expiresAt.toISOString(),
        },
      ],
    },
    "admin/tenant-options": { items: [] },
  });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test("자정이 아닌 만료 값은 그날을 마지막 이용일로 보인다", async () => {
  mockServices(new Date(2026, 11, 1, 10, 0, 0));
  renderMembers("/admin/members/p-kim/services");

  expect(
    await screen.findByText("2026. 11. 1. ~ 2026. 12. 1."),
  ).toBeInTheDocument();
});

test("현지 자정 만료 값은 전날을 마지막 이용일로 보인다", async () => {
  mockServices(new Date(2026, 11, 1));
  renderMembers("/admin/members/p-kim/services");

  expect(
    await screen.findByText("2026. 11. 1. ~ 2026. 11. 30."),
  ).toBeInTheDocument();
});
