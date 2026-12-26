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
  vi.useRealTimers();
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

it("이름으로 찾아도 고른 학생의 자료함은 그대로이고, 다른 학생을 고르면 자료함이 바뀐다", async () => {
  const query = encodeURIComponent("바다");
  const calls = api({ [`GET ${API}/students?q=${query}`]: students([lee]) });
  open();
  await pick("s1");
  await screen.findByText("하늘.pdf");

  fireEvent.change(screen.getByRole("textbox", { name: "학생 이름 검색" }), {
    target: { value: " 바다 " },
  });
  await waitFor(() =>
    expect(calls.map((c) => c.key)).toContain(`GET ${API}/students?q=${query}`),
  );
  await waitFor(() =>
    expect(
      within(picker())
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["학생을 선택해 주세요", "김하늘 (2학년 3반 7번)", "이바다"]),
  );
  expect(screen.getByText("하늘.pdf")).toBeTruthy();

  await pick("s2");
  expect(await screen.findByText("바다.pdf")).toBeTruthy();
  expect(screen.queryByText("하늘.pdf")).toBeNull();
});

it("지운 자료는 목록에서 사라진다", async () => {
  let deleted = false;
  api({
    [`GET ${API}?studentId=s1`]: () => ({
      body: { items: deleted ? [] : [material("m1", "하늘.pdf")] },
    }),
    [`DELETE ${API}/m1`]: () => {
      deleted = true;
      return {};
    },
  });
  open();
  await pick("s1");
  await screen.findByText("하늘.pdf");

  fireEvent.click(screen.getByRole("button", { name: "지우기" }));
  fireEvent.click(screen.getByRole("button", { name: "지우기 확인" }));

  await waitFor(() => expect(screen.queryByText("하늘.pdf")).toBeNull());
});

it("이전 학년도를 골라 지난 자료를 보고, 학생을 바꾸면 지금 학년도로 돌아온다", async () => {
  api({
    [`GET ${API}/summary?studentId=s1&schoolYear=2025`]: {
      body: summary(2025),
    },
  });
  open();
  await pick("s1");

  fireEvent.click(await screen.findByRole("button", { name: "이전 학년도" }));
  expect(await screen.findByText("2025학년도")).toBeTruthy();

  await pick("s2");
  expect(await screen.findByText("바다.pdf")).toBeTruthy();
  expect(screen.getByText("2026학년도")).toBeTruthy();
});

const failed = { status: 500, body: {} };
const SUMMARY_ERROR = "자료 현황을 불러오지 못했어요.";

it("요약을 받은 뒤 다시 읽기가 실패해도 학년도 고르기와 자료함이 남는다", async () => {
  let deleted = false;
  api({
    [`GET ${API}/summary?studentId=s1`]: () =>
      deleted ? failed : { body: summary(2026) },
    [`DELETE ${API}/m1`]: () => {
      deleted = true;
      return {};
    },
  });
  open();
  await pick("s1");
  await screen.findByText("하늘.pdf");

  fireEvent.click(screen.getByRole("button", { name: "지우기" }));
  fireEvent.click(screen.getByRole("button", { name: "지우기 확인" }));

  expect(await screen.findByText(SUMMARY_ERROR)).toBeTruthy();
  expect(screen.getByText("2026학년도")).toBeTruthy();
  expect(screen.getByLabelText("1학기 중간고사 결과 상담 파일")).toBeTruthy();
});

it("다른 학년도를 읽지 못해도 학년도 고르기가 남아 다시 옮길 수 있다", async () => {
  api({
    [`GET ${API}/summary?studentId=s1&schoolYear=2025`]: failed,
    [`GET ${API}/summary?studentId=s1&schoolYear=2026`]: {
      body: summary(2026),
    },
  });
  open();
  await pick("s1");
  fireEvent.click(await screen.findByRole("button", { name: "이전 학년도" }));

  expect(await screen.findByText(SUMMARY_ERROR)).toBeTruthy();
  expect(screen.getByText("2025학년도")).toBeTruthy();
  expect(screen.queryByRole("group", { name: "학교 안내문" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "다음 학년도" }));
  expect(
    await screen.findByRole("group", { name: "학교 안내문" }),
  ).toBeTruthy();
});

it("첫 요약부터 실패하면 오류 한 줄만 보인다", async () => {
  api({ [`GET ${API}/summary?studentId=s1`]: failed });
  open();
  await pick("s1");
  expect(await screen.findByText(SUMMARY_ERROR)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "이전 학년도" })).toBeNull();
});

it("학생 목록을 다시 읽지 못해도 고른 학생의 자료함은 남는다", async () => {
  api({
    [`GET ${API}/students?q=${encodeURIComponent("바다")}`]: failed,
  });
  open();
  await pick("s1");
  await screen.findByText("하늘.pdf");

  fireEvent.change(screen.getByRole("textbox", { name: "학생 이름 검색" }), {
    target: { value: "바다" },
  });
  expect(await screen.findByText("학생을 불러오지 못했어요.")).toBeTruthy();
  expect(screen.getByText("하늘.pdf")).toBeTruthy();
});

it.each([
  ["담당 학생이 없으면 없다고 알린다", [], 0, "담당 학생이 없어요"],
  [
    "다 보이지 않으면 이름으로 찾으라고 알린다",
    [kim],
    21,
    "21명 중 1명만 보여요. 이름으로 찾아 주세요",
  ],
])("%s", async (_label, items, total, text) => {
  api({ [`GET ${API}/students`]: students(items, total) });
  open();
  expect(await screen.findByText(text)).toBeTruthy();
});

const openAt = (studentId: string) =>
  renderRoutes(routes, `/teacher/materials?studentId=${studentId}`, me);
const selectedLabel = () =>
  (picker() as HTMLSelectElement).selectedOptions[0]?.textContent;

it("주소의 studentId 로 열면 그 학생의 자료함이 바로 보인다", async () => {
  api();
  openAt("s2");

  expect(await screen.findByText("바다.pdf")).toBeTruthy();
  await waitFor(() => expect(selectedLabel()).toBe("이바다"));
});

it("학생을 고르면 기록을 쌓지 않고 주소가 바뀌고, 비우면 주소에서 빠진다", async () => {
  api();
  const { router } = open();

  await pick("s1");
  expect(router.state.location.search).toBe("?studentId=s1");
  expect(router.state.historyAction).toBe("REPLACE");

  await pick("s2");
  expect(router.state.location.search).toBe("?studentId=s2");

  await pick("");
  expect(router.state.location.search).toBe("");
  expect(screen.queryByRole("group", { name: "학교 안내문" })).toBeNull();
});

it("주소의 학생이 받은 목록에 없고 이름을 모르면 선택한 학생으로 보인다", async () => {
  api({ [`GET ${API}/students`]: students([lee], 21) });
  openAt("s1");

  expect(await screen.findByText("하늘.pdf")).toBeTruthy();
  await screen.findByText(/21명 중 1명만 보여요/);
  expect(selectedLabel()).toBe("선택한 학생");
});

it("주소로 연 학생이 검색으로 목록에서 빠져도 마지막으로 안 이름을 보인다", async () => {
  const query = encodeURIComponent("바다");
  api({ [`GET ${API}/students?q=${query}`]: students([lee]) });
  openAt("s1");
  await waitFor(() => expect(selectedLabel()).toBe("김하늘 (2학년 3반 7번)"));

  fireEvent.change(screen.getByRole("textbox", { name: "학생 이름 검색" }), {
    target: { value: "바다" },
  });

  await waitFor(() =>
    expect(
      within(picker())
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["학생을 선택해 주세요", "김하늘 (2학년 3반 7번)", "이바다"]),
  );
  expect(selectedLabel()).toBe("김하늘 (2학년 3반 7번)");
});
