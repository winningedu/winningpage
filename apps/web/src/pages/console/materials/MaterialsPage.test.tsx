// 콘솔 자료함: 담당 학생을 골라 자료를 올리고 지운다(RPT-007).

import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getSession: vi.fn(async () => ({ data: { session: null } })) },
  },
}));

import MaterialsPage from "@/pages/console/materials/MaterialsPage";
import { homeroomMe, renderRoutes, stubApi } from "@/pages/console/testUtils";

const API = "/api/console/materials";
const ROUND = "11111111-1111-4111-8111-111111111111";
const kim = {
  id: "s1",
  name: "김하늘",
  grade: "고2",
  className: "3",
  number: 7,
};
const lee = {
  id: "s2",
  name: "이바다",
  grade: null,
  className: "",
  number: null,
};

const material = (id: string, fileName: string) => ({
  id,
  kind: "정기",
  item: "내신결과 상담",
  roundId: ROUND,
  round: 1,
  fileName,
  sizeBytes: 1024,
  format: "pdf",
  createdAt: "2026-05-10T03:00:00.000Z",
});

const summary = (schoolYear: number) => ({
  schoolYear,
  items: PREMIUM_ITEMS.map(({ item, rounds }) => ({
    item,
    rounds: rounds.map((_, index) => {
      const made = item === "내신결과 상담" && index === 0;
      return {
        round: index + 1,
        roundId: made ? ROUND : null,
        status: made ? "등록" : null,
        materialCount: 0,
        lastUploadedAt: null,
      };
    }),
  })),
});

const routes = [{ path: "/teacher/materials", Component: MaterialsPage }];
const me = {
  ...homeroomMe,
  tenant: { ...homeroomMe.tenant, isPremium: true },
};

const students = (
  items: (typeof kim | typeof lee)[],
  total = items.length,
) => ({
  body: { items, total },
});

function api(extra: Parameters<typeof stubApi>[0] = {}) {
  return stubApi({
    [`GET ${API}/students`]: students([kim, lee]),
    [`GET ${API}/summary?studentId=s1`]: { body: summary(2026) },
    [`GET ${API}?studentId=s1`]: {
      body: { items: [material("m1", "하늘.pdf")] },
    },
    [`GET ${API}/summary?studentId=s2`]: { body: summary(2026) },
    [`GET ${API}?studentId=s2`]: {
      body: { items: [material("m2", "바다.pdf")] },
    },
    ...extra,
  });
}

const open = () => renderRoutes(routes, "/teacher/materials", me);
const picker = () => screen.getByRole("combobox", { name: "학생" });
async function pick(id: string) {
  await waitFor(() =>
    expect(within(picker()).getAllByRole("option").length).toBeGreaterThan(1),
  );
  fireEvent.change(picker(), { target: { value: id } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("담당 학생을 고르기 전에는 자료함이 없고, 고르면 그 학생의 자료와 올리기가 나온다", async () => {
  api();
  open();
  await waitFor(() =>
    expect(
      within(picker())
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["학생을 선택해 주세요", "김하늘 (2학년 3반 7번)", "이바다"]),
  );
  expect(screen.queryByRole("group", { name: "학교 안내문" })).toBeNull();

  await pick("s1");
  expect(await screen.findByText("하늘.pdf")).toBeTruthy();
  expect(screen.getByLabelText("1학기 중간고사 결과 상담 파일")).toBeTruthy();
});
