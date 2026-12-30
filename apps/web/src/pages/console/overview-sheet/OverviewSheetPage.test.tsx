// 컨설턴트의 학생종합현황표 화면. 표, 진행 확인, 코칭 메모를 검증한다.

import { focusManager, onlineManager } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ConsoleMe } from "@winning/shared/console/me.js";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));

import { currentEntry, releaseRequests } from "@/lib/premium-entry/state";
import OverviewSheetPage from "@/pages/console/overview-sheet/OverviewSheetPage";
import {
  type ApiHandler,
  adminMe,
  homeroomMe,
  problem,
  proxyMe,
  renderRoutes,
  stubApi,
} from "@/pages/console/testUtils";

const SHEET_URL = "GET /api/console/students/overview?studentId=s1";
const MEMO_URL = "GET /api/console/memos?studentId=s1";
const SERVICE_URL =
  "GET /api/console/coaching/service?studentId=s1&service=diagnosis";

const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
const studyTime = {
  days: weekdays.map((weekday, i) => ({
    date: `2026-03-0${i + 2}`,
    weekday,
    hours: i === 0 ? 3 : i === 1 ? 1.5 : 0,
  })),
  totalHours: 4.5,
  averageHours: 4.5 / 7,
  metDays: 2,
  setDays: 6,
};
const sheet = (over: Record<string, unknown> = {}) => ({
  student: { name: "김서연", loginId: "seoyeon", grade: "고2" },
  dday: 0,
  progress: {
    doneCount: 1,
    services: {
      diagnosis: "done",
      goal: "in_progress",
      growth: "not_started",
      performance: "in_progress",
      selfeval: "not_started",
      inquiry: "not_started",
    },
  },
  studyTime,
  ...over,
});

const ENTER = { name: "학생 계정으로 들어가기" };

/** 문서를 떠나는 동작을 지켜보며 화면을 연다. */
function stubEntry(routes: Record<string, ApiHandler> = {}) {
  const replace = vi.fn();
  const { href, origin } = window.location;
  vi.stubGlobal("location", { href, origin, replace, reload: vi.fn() });
  const { api } = renderPage(routes);
  return { api, replace };
}

function renderPage(
  routes: Record<string, ApiHandler> = {},
  me: ConsoleMe = homeroomMe,
) {
  mocks.getSession.mockResolvedValue({
    data: { session: { access_token: "token" } },
  });
  const api = stubApi({
    [SHEET_URL]: { body: sheet() },
    [MEMO_URL]: {
      body: {
        memos: [
          {
            id: "m1",
            authorName: "박지훈",
            body: "다음 상담 때 탐구 주제 확인",
            createdAt: "2026-03-05T03:00:00Z",
            canDelete: true,
          },
        ],
      },
    },
    ...routes,
  });
  renderRoutes(
    [{ path: "/teacher/overview-sheet", Component: OverviewSheetPage }],
    "/teacher/overview-sheet?studentId=s1",
    me,
  );
  return { api };
}

const rowOf = (name: string) =>
  screen.getByText(name).closest("li") as HTMLElement;

describe("OverviewSheetPage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
    releaseRequests();
  });

  it("학생, D-day, 완료 수, 6대 서비스 상태를 보이고 학습진단, 목표관리, 성장설계에만 진행 확인을 두고 나머지 3종에는 들어가기를 둔다", async () => {
    renderPage();

    expect(await screen.findByText("김서연")).toBeTruthy();
    expect(screen.getByText("D-0")).toBeTruthy();
    expect(screen.getByText("완료 1/6")).toBeTruthy();
    expect(within(rowOf("학습진단")).getByText("완료")).toBeTruthy();
    expect(within(rowOf("목표관리")).getByText("진행")).toBeTruthy();
    expect(within(rowOf("성장설계")).getByText("작성 전")).toBeTruthy();
    for (const name of ["학습진단", "목표관리", "성장설계"]) {
      const row = within(rowOf(name));
      expect(row.getByRole("button", { name: "진행 확인" })).toBeTruthy();
      expect(row.queryByRole("button", ENTER)).toBeNull();
    }
    for (const name of ["수행평가", "심화탐구", "자기평가"]) {
      const row = within(rowOf(name));
      expect(row.getByRole("button", ENTER)).toBeTruthy();
      expect(row.queryByRole("button", { name: "진행 확인" })).toBeNull();
    }
  });

  it("담임이 세 서비스 줄의 학생 계정으로 들어가기를 누르면 그 학생으로 시작하고 서비스 화면을 새로 연다", async () => {
    const calls = stubEntry({
      "POST /api/console/entry/start": {
        body: {
          sessionId: "7b0c2f3e-7d8a-4c9e-9a3b-1f2e3d4c5b6a",
          studentName: "김서연",
          service: "심화탐구",
          expiresAt: "2026-12-24T18:00:00.000Z",
        },
      },
    });

    await screen.findByText("김서연");
    for (const name of ["수행평가", "자기평가", "심화탐구"]) {
      expect(within(rowOf(name)).getByRole("button", ENTER)).toBeTruthy();
    }
    expect(screen.getAllByRole("button", ENTER)).toHaveLength(3);
    fireEvent.click(within(rowOf("심화탐구")).getByRole("button", ENTER));

    await waitFor(() =>
      expect(calls.replace).toHaveBeenCalledWith("/app/inquiry"),
    );
    expect(calls.api).toContainEqual({
      key: "POST /api/console/entry/start",
      body: { studentId: "s1", service: "심화탐구" },
    });
    expect(currentEntry()?.studentName).toBe("김서연");
  });

  it.each([
    ["본사 대행", proxyMe, 0],
    ["학교 관리자", adminMe, 0],
    ["이용이 끝난 학생", homeroomMe, -1],
    ["이용 기간이 없는 학생", homeroomMe, null],
  ])("%s 에게는 들어가기 버튼이 없다", async (_, me, dday) => {
    renderPage({ [SHEET_URL]: { body: sheet({ dday }) } }, me);

    await screen.findByText("김서연");
    expect(screen.queryByRole("button", ENTER)).toBeNull();
  });

  const materials = { schoolYear: 2026, items: [] };
  const withMaterials = (dday: number | null) => ({
    [SHEET_URL]: { body: sheet({ dday, materials }) },
  });

  it.each([-1, 0])(
    "담임에게는 이용 기간이 있는 학생(dday %s)의 자료함 링크가 있다",
    async (dday) => {
      renderPage(withMaterials(dday));

      const link = await screen.findByRole("link", { name: "자료함" });
      expect(link.getAttribute("href")).toBe("/teacher/materials?studentId=s1");
    },
  );

  it.each([
    ["본사 대행", proxyMe, 0],
    ["학교 관리자", adminMe, 0],
    ["이용 기간이 없는 학생", homeroomMe, null],
  ])("%s 에게는 자료함 링크가 없다", async (_, me, dday) => {
    renderPage(withMaterials(dday), me);

    await screen.findByText("리포트와 옵션 서비스");
    expect(screen.queryByRole("link", { name: "자료함" })).toBeNull();
  });

  it("시작이 거절되면 그 까닭을 알리고 화면에 남는다", async () => {
    const calls = stubEntry({
      "POST /api/console/entry/start": problem(
        403,
        "FORBIDDEN",
        "지금은 이 학생 계정에 들어갈 수 없어요.",
      ),
    });

    await screen.findByText("김서연");
    fireEvent.click(within(rowOf("수행평가")).getByRole("button", ENTER));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "지금은 이 학생 계정에 들어갈 수 없어요.",
    );
    expect(calls.replace).not.toHaveBeenCalled();
  });

  it("연달아 눌러도, 다른 서비스 줄을 눌러도 시작은 한 번만 나간다", async () => {
    const calls = stubEntry({
      "POST /api/console/entry/start": {
        body: {
          sessionId: "7b0c2f3e-7d8a-4c9e-9a3b-1f2e3d4c5b6a",
          studentName: "김서연",
          service: "수행평가",
          expiresAt: "2026-12-24T18:00:00.000Z",
        },
      },
    });

    await screen.findByText("김서연");
    const button = within(rowOf("수행평가")).getByRole("button", ENTER);
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(within(rowOf("심화탐구")).getByRole("button", ENTER));

    await waitFor(() => expect(calls.replace).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.api.filter(({ key }) => key.startsWith("POST"))).toHaveLength(
      1,
    );
    expect(calls.replace).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("최근 7일 공부시간을 숫자와 함께 보이고 합계, 하루 평균, 달성 일수를 보인다", async () => {
    renderPage();

    expect(await screen.findByText("03.02 (월)")).toBeTruthy();
    expect(screen.getByText("3시간")).toBeTruthy();
    expect(screen.getByText("1.5시간")).toBeTruthy();
    expect(screen.getAllByText("0시간")).toHaveLength(5);
    expect(screen.getByText("주간 합계 4.5시간")).toBeTruthy();
    expect(screen.getByText("하루 평균 0.6시간")).toBeTruthy();
    expect(screen.getByText("목표 달성 2/6일")).toBeTruthy();
  });

  it("목표가 없으면 달성 일수 대신 목표 없음을 보인다", async () => {
    renderPage({
      [SHEET_URL]: {
        body: sheet({ studyTime: { ...studyTime, metDays: null } }),
      },
    });

    expect(await screen.findByText("등록한 목표가 없어요")).toBeTruthy();
    expect(screen.queryByText(/목표 달성/)).toBeNull();
  });

  it("학생 시간대를 모르면 공부시간 대신 이유를 보인다", async () => {
    renderPage({ [SHEET_URL]: { body: sheet({ studyTime: null }) } });

    expect(
      await screen.findByText(
        "학생의 시간대 정보가 없어 공부시간을 계산할 수 없어요",
      ),
    ).toBeTruthy();
  });

  it("진행 확인을 누르면 읽기 전용 서비스 창을 연다", async () => {
    renderPage({
      [SERVICE_URL]: {
        body: {
          detail: {
            service: "diagnosis",
            title: "학습진단 상세",
            metrics: [],
            table: null,
            points: [],
          },
        },
      },
    });

    await screen.findByText("학습진단");
    fireEvent.click(
      within(rowOf("학습진단")).getByRole("button", { name: "진행 확인" }),
    );

    expect(
      await screen.findByRole("dialog", { name: "학습진단 상세" }),
    ).toBeTruthy();
  });

  it("코칭 메모를 같은 화면에서 보인다", async () => {
    renderPage();

    expect(await screen.findByText("다음 상담 때 탐구 주제 확인")).toBeTruthy();
  });

  it("탭으로 돌아와도 표를 다시 읽지 않는다", async () => {
    let reads = 0;
    renderPage({
      [SHEET_URL]: () => {
        reads++;
        return { body: sheet() };
      },
    });
    await screen.findByText("김서연");

    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    focusManager.setFocused(undefined);

    expect(reads).toBe(1);
  });

  it("다시 읽기에 실패하면 보던 표와 쓰던 메모를 두고 한 줄로 알린다", async () => {
    let reads = 0;
    renderPage({
      [SHEET_URL]: () =>
        reads++ === 0 ? { body: sheet() } : { status: 500, body: {} },
    });
    const field = await screen.findByLabelText<HTMLTextAreaElement>("메모");
    fireEvent.change(field, { target: { value: "적는 중" } });
    expect(screen.queryByText("최신 내용을 불러오지 못했어요")).toBeNull();

    onlineManager.setOnline(false);
    onlineManager.setOnline(true);

    expect(
      await screen.findByText("최신 내용을 불러오지 못했어요"),
    ).toBeTruthy();
    expect(screen.getByText("김서연")).toBeTruthy();
    expect(screen.getByDisplayValue("적는 중")).toBeTruthy();
  });

  it("읽지 못하면 안내를 보이고 메모 칸을 열지 않는다", async () => {
    renderPage({ [SHEET_URL]: { status: 404, body: {} } });

    expect(
      await screen.findByText(
        "종합현황표를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
    expect(screen.queryByText("선생님 메모")).toBeNull();
  });
});
