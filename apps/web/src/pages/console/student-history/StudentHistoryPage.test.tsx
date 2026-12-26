// W13 학생조회-변경-이력. 승인 대기, 학생 조회와 이력, 졸업생 탭과 W13a, W13b, W13c 창을 검증한다.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));
vi.mock("@/pages/console/useIdleLogout", () => ({ useIdleLogout: vi.fn() }));

import ConsoleGate from "@/pages/console/ConsoleGate";
import ConsoleLayout from "@/pages/console/ConsoleLayout";
import StudentHistoryPage from "@/pages/console/student-history/StudentHistoryPage";
import {
  type ApiHandler,
  adminMe,
  homeroomMe,
  problem,
  renderRoutes,
  stubApi,
} from "@/pages/console/testUtils";

const routes = [
  {
    path: "/teacher",
    Component: ConsoleGate,
    children: [
      {
        Component: ConsoleLayout,
        children: [
          { path: "student-history", Component: StudentHistoryPage },
          { path: "coaching", Component: () => <p>코칭 화면</p> },
        ],
      },
    ],
  },
];

const slot = (
  className: string | null,
  number: number | null,
  grade: string | null = "고2",
  groupName: string | null = null,
) => ({ grade, groupName, className, number });

const request = (n: number, over: Record<string, unknown> = {}) => ({
  changeId: `ch${n}`,
  studentId: `s${n}`,
  studentName: n === 1 ? "김서연" : "정도윤",
  from: slot("4", 7),
  to: slot("3", 12),
  gradeChanges: false,
  createdAt: "2026-11-01T00:00:00Z",
  ...over,
});

const PENDING_URL = "GET /api/console/enrollment-requests?page=1";

function pendingBody(items: unknown[], total = items.length) {
  return { total, page: 1, pageCount: Math.ceil(total / 50), items };
}

function stubPage(
  routesOver: Record<string, ApiHandler> = {},
  me: unknown = homeroomMe,
) {
  return stubApi({
    "GET /api/console/me": { body: me },
    "GET /api/console/enrollment-requests/count": { body: { count: 2 } },
    [PENDING_URL]: { body: pendingBody([request(1), request(2)]) },
    ...routesOver,
  });
}

beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});
function useMobileScreen() {
  // useIsMobile 은 innerWidth 로 가른다(768 미만)
  window.innerWidth = 500;
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  window.innerWidth = 1024;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("W13 승인 대기 탭", () => {
  it("승인 대기 요청을 기존 자리와 요청한 자리로 보여 준다", async () => {
    stubPage();

    renderRoutes(routes, "/teacher/student-history");

    expect(await screen.findByText("승인 대기 2건")).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 1, name: "학생조회-변경-이력" }),
    ).toBeTruthy();
    expect(
      screen.getByText(
        "승인 대기 요청을 처리하고 학생의 학년과 반 이력을 확인합니다",
      ),
    ).toBeTruthy();
    for (const head of [
      "학생명",
      "기존 학년/반/번호",
      "요청한 학년/반/번호",
      "처리",
    ]) {
      expect(screen.getByRole("columnheader", { name: head })).toBeTruthy();
    }
    const row = screen.getByText("김서연").closest("tr") as HTMLElement;
    expect(within(row).getByText("2학년 4반 7번")).toBeTruthy();
    expect(within(row).getByText("2학년 3반 12번")).toBeTruthy();
    expect(within(row).getByText("신청 중")).toBeTruthy();
    expect(within(row).getByRole("button", { name: "승인" })).toBeTruthy();
    expect(within(row).getByRole("button", { name: "거절" })).toBeTruthy();
    // 담임은 졸업생 탭이 없다
    expect(screen.getByRole("tab", { name: "승인 대기" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "학생 조회와 이력" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "졸업생" })).toBeNull();
  });
});

describe("W13 승인 대기 빈 상태", () => {
  it("승인 대기 목록을 읽지 못하면 다시 시도 안내를 보인다", async () => {
    stubPage({ [PENDING_URL]: { status: 500, body: {} } });

    renderRoutes(routes, "/teacher/student-history");

    expect(
      await screen.findByText(
        "신청 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
  });

  it("승인 대기가 없으면 머리와 안내 문장만 보인다", async () => {
    stubPage({ [PENDING_URL]: { body: pendingBody([]) } });

    renderRoutes(routes, "/teacher/student-history");

    expect(await screen.findByText("승인 대기 0건")).toBeTruthy();
    expect(
      screen.getByText(
        "승인 대기가 없어요. 학생 조회와 이력 탭에서 학생의 학년과 반 이력을 볼 수 있어요",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "학생명" })).toBeTruthy();
    expect(screen.queryByText(/\d+ \/ \d+ 페이지/)).toBeNull();
  });
});

const DECIDE = "POST /api/console/enrollment-requests/decide";
const row = (name: string) =>
  screen.getByText(name).closest("tr") as HTMLElement;
const navLink = () =>
  screen
    .getAllByRole("link")
    .find((a) => a.textContent?.startsWith("학생조회-변경-이력"));

describe("W13 승인", () => {
  it("승인하면 행이 사라지고 사이드바 배지와 알림이 바뀐다", async () => {
    let approved = false;
    const calls = stubPage({
      "GET /api/console/enrollment-requests/count": () => ({
        body: { count: approved ? 1 : 2 },
      }),
      [PENDING_URL]: () => ({
        body: pendingBody(approved ? [request(2)] : [request(1), request(2)]),
      }),
      [DECIDE]: () => {
        approved = true;
        return {
          body: {
            status: "approved",
            studentName: "김서연",
            to: slot("3", 12),
          },
        };
      },
    });
    renderRoutes(routes, "/teacher/student-history");
    await screen.findByText("승인 대기 2건");
    expect(navLink()?.textContent).toBe("학생조회-변경-이력2");

    fireEvent.click(
      within(row("김서연")).getByRole("button", { name: "승인" }),
    );

    expect(
      await screen.findByText("김서연 학생의 변경을 승인했어요"),
    ).toBeTruthy();
    expect(await screen.findByText("승인 대기 1건")).toBeTruthy();
    expect(screen.queryByText("김서연", { selector: "td *, td" })).toBeNull();
    await vi.waitFor(() =>
      expect(navLink()?.textContent).toBe("학생조회-변경-이력1"),
    );
    expect(calls.find((c) => c.key === DECIDE)?.body).toEqual({
      changeId: "ch1",
      approve: true,
    });
  });
});

describe("W13 승인 오류", () => {
  it("번호가 이미 쓰이면 쓰는 학생을 안내 문구에 넣고 행은 남긴다", async () => {
    stubPage(
      {
        [PENDING_URL]: {
          body: pendingBody([request(1, { studentName: "김*연" })]),
        },
        [DECIDE]: problem(409, "NUMBER_TAKEN", "이미 사용 중인 번호예요.", {
          occupant: {
            grade: "고2",
            className: "3",
            number: 7,
            displayName: "윤*린",
          },
        }),
      },
      adminMe,
    );
    renderRoutes(routes, "/teacher/student-history");
    await screen.findByText("승인 대기 1건");

    fireEvent.click(within(row("김*연")).getByRole("button", { name: "승인" }));

    expect(
      await screen.findByText(
        "이미 사용 중인 번호예요(2학년 3반 7번, 윤*린). 김*연 학생이 요청한 번호라 승인할 수 없어요. 거절 사유에 비어 있는 번호를 적어 다시 요청하게 해 주세요",
      ),
    ).toBeTruthy();
    expect(row("김*연")).toBeTruthy();
  });

  it("다른 분이 먼저 처리했으면 안내를 보이고 목록을 다시 불러온다", async () => {
    const calls = stubPage({
      [DECIDE]: problem(
        409,
        "VERSION_CONFLICT",
        "다른 분이 먼저 바꿨어요. 새로 고침해 주세요.",
      ),
    });
    renderRoutes(routes, "/teacher/student-history");
    await screen.findByText("승인 대기 2건");

    fireEvent.click(
      within(row("김서연")).getByRole("button", { name: "승인" }),
    );

    expect(
      await screen.findByText("다른 분이 먼저 바꿨어요. 새로 고침해 주세요"),
    ).toBeTruthy();
    await vi.waitFor(() =>
      expect(calls.filter((c) => c.key === PENDING_URL)).toHaveLength(2),
    );
  });
});

const REASON_PLACEHOLDER = "거절 사유를 입력해요";
const openReject = async (name = "김서연") => {
  await screen.findByText("승인 대기 2건");
  fireEvent.click(within(row(name)).getByRole("button", { name: "거절" }));
  return screen.findByRole("dialog", { name: "거절 사유" });
};

describe("W13c 거절 사유", () => {
  it("사유가 비어 있으면 서버에 보내지 않고 안내와 함께 확정을 막는다", async () => {
    const calls = stubPage();
    renderRoutes(routes, "/teacher/student-history");
    const dialog = await openReject();
    expect(
      within(dialog).getByText("사유는 학생에게 알림으로 가요"),
    ).toBeTruthy();
    const box = within(dialog).getByPlaceholderText(REASON_PLACEHOLDER);
    expect(box.getAttribute("maxlength")).toBe("200");

    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "거절 확정" }));

    expect(
      within(dialog).getByText("사유를 적어야 거절할 수 있어요"),
    ).toBeTruthy();
    expect(
      (
        within(dialog).getByRole("button", {
          name: "거절 확정",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(calls.some((c) => c.key === DECIDE)).toBe(false);

    fireEvent.change(box, { target: { value: "번호 확인" } });
    expect(
      (
        within(dialog).getByRole("button", {
          name: "거절 확정",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(
      within(dialog).queryByText("사유를 적어야 거절할 수 있어요"),
    ).toBeNull();
  });
});

describe("W13c 거절 확정", () => {
  const confirm = (dialog: HTMLElement, text: string) => {
    fireEvent.change(within(dialog).getByPlaceholderText(REASON_PLACEHOLDER), {
      target: { value: text },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "거절 확정" }));
  };

  it("앞뒤 공백을 뺀 사유를 보내고 창을 닫고 알림을 띄운다", async () => {
    const calls = stubPage({
      [DECIDE]: {
        body: {
          status: "rejected",
          studentName: "김서연",
          to: slot("3", 12),
        },
      },
    });
    renderRoutes(routes, "/teacher/student-history");
    const dialog = await openReject();

    confirm(dialog, "  7번은 비어 있지 않아요  ");

    expect(
      await screen.findByText("김서연 학생의 변경을 거절했어요"),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.find((c) => c.key === DECIDE)?.body).toEqual({
      changeId: "ch1",
      approve: false,
      rejectReason: "7번은 비어 있지 않아요",
    });
  });

  it("이미 처리된 신청이면 창을 닫고 안내를 보인다", async () => {
    stubPage({
      [DECIDE]: problem(404, "REQUEST_NOT_FOUND", "없어요"),
    });
    renderRoutes(routes, "/teacher/student-history");
    const dialog = await openReject();

    confirm(dialog, "사유");

    expect(
      await screen.findByText("다른 분이 먼저 바꿨어요. 새로 고침해 주세요"),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("서버가 사유를 비었다고 하면 확정을 막는 상태가 된다", async () => {
    stubPage({
      [DECIDE]: problem(400, "REJECT_REASON_REQUIRED", "x"),
    });
    renderRoutes(routes, "/teacher/student-history");
    const dialog = await openReject();

    confirm(dialog, "사유");

    expect(
      await within(dialog).findByText("사유를 적어야 거절할 수 있어요"),
    ).toBeTruthy();
  });
});

describe("W13 승인 대기 쪽 나누기와 안내", () => {
  it("쪽 표시와 다음 쪽 이동을 쿼리스트링에 둔다", async () => {
    const PAGE2 = "GET /api/console/enrollment-requests?page=2";
    stubPage({
      [PENDING_URL]: {
        body: { total: 120, page: 1, pageCount: 3, items: [request(1)] },
      },
      [PAGE2]: {
        body: { total: 120, page: 2, pageCount: 3, items: [request(2)] },
      },
    });
    const { router } = renderRoutes(routes, "/teacher/student-history");
    expect(await screen.findByText("1 / 3 페이지")).toBeTruthy();
    expect(screen.getByText("승인 대기 120건")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "이전 페이지" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));

    expect(await screen.findByText("2 / 3 페이지")).toBeTruthy();
    expect(screen.getByText("정도윤")).toBeTruthy();
    expect(router.state.location.search).toBe("?page=2");
  });

  it("다음 쪽이 올 때까지 이전 쪽을 흐리게 두고 다시 눌러도 쪽을 건너뛰지 않는다", async () => {
    stubPage({
      [PENDING_URL]: {
        body: { total: 120, page: 1, pageCount: 3, items: [request(1)] },
      },
    });
    const answered = globalThis.fetch;
    vi.stubGlobal("fetch", (input: Request, init?: RequestInit) =>
      input.url.includes("enrollment-requests?page=2")
        ? new Promise(() => {})
        : answered(input, init),
    );
    const { router } = renderRoutes(routes, "/teacher/student-history");
    const table = await screen.findByRole("table");
    expect(table.closest("[aria-busy='true']")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    await waitFor(() => {
      expect(table.closest("[aria-busy='true']")).not.toBeNull();
    });
    expect(screen.getByText("김서연")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "다음 페이지" }));
    expect(router.state.location.search).toBe("?page=2");
  });

  it("마지막 쪽의 마지막 행을 처리해 없는 쪽이 되면 1쪽을 보인다", async () => {
    const PAGE3 = "GET /api/console/enrollment-requests?page=3";
    stubPage({
      [PENDING_URL]: {
        body: { total: 51, page: 1, pageCount: 2, items: [request(2)] },
      },
      [PAGE3]: { body: { total: 51, page: 3, pageCount: 2, items: [] } },
    });
    const { router } = renderRoutes(routes, "/teacher/student-history?page=3");

    expect(await screen.findByText("정도윤")).toBeTruthy();
    expect(router.state.location.search).toBe("?page=1");
  });

  it("주소의 쪽 번호가 너무 크거나 형식이 틀리면 1쪽을 읽는다", async () => {
    stubPage();
    renderRoutes(routes, "/teacher/student-history?page=99999999");

    expect(await screen.findByText("김서연")).toBeTruthy();
  });

  it("학년이 바뀌는 신청마다 한 줄씩 안내한다", async () => {
    stubPage({
      [PENDING_URL]: {
        body: pendingBody([request(1, { gradeChanges: true }), request(2)]),
      },
    });
    renderRoutes(routes, "/teacher/student-history");

    expect(
      await screen.findByText(
        "김서연: 학년이 바뀌면 목표관리 D-day와 내신 기준이 바뀌어요",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/^정도윤: 학년이/)).toBeNull();
  });
});

describe("W13 승인 대기 휴대폰", () => {
  it("표 대신 카드로 보이고 더 보기로 다음 쪽을 이어 붙인다", async () => {
    useMobileScreen();
    const PAGE2 = "GET /api/console/enrollment-requests?page=2";
    stubPage({
      [PENDING_URL]: {
        body: { total: 2, page: 1, pageCount: 2, items: [request(1)] },
      },
      [PAGE2]: {
        body: { total: 2, page: 2, pageCount: 2, items: [request(2)] },
      },
    });
    renderRoutes(routes, "/teacher/student-history");

    expect(await screen.findByText("김서연")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("기존 학년/반/번호")).toBeTruthy();
    expect(screen.getByText("2학년 3반 12번")).toBeTruthy();
    expect(screen.getByText("1 / 2건")).toBeTruthy();
    expect(
      screen.queryByRole("navigation", { name: "페이지 이동" }),
    ).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));

    expect(await screen.findByText("정도윤")).toBeTruthy();
    expect(screen.getByText("김서연")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "더 보기" })).toBeNull();
  });

  it("이어 붙인 두 쪽에 같은 신청이 걸치면 한 번만 보인다", async () => {
    useMobileScreen();
    const PAGE2 = "GET /api/console/enrollment-requests?page=2";
    const repeated = request(2, { studentName: "정도윤" });
    stubPage({
      [PENDING_URL]: {
        body: {
          total: 3,
          page: 1,
          pageCount: 2,
          items: [request(1), repeated],
        },
      },
      [PAGE2]: {
        body: {
          total: 3,
          page: 2,
          pageCount: 2,
          items: [repeated, request(3, { studentName: "박지호" })],
        },
      },
    });
    renderRoutes(routes, "/teacher/student-history");

    fireEvent.click(await screen.findByRole("button", { name: "더 보기" }));

    expect(await screen.findByText("박지호")).toBeTruthy();
    expect(screen.getAllByText("정도윤")).toHaveLength(1);
  });
});

const student = (n: number, over: Record<string, unknown> = {}) => ({
  studentId: `s${n}`,
  name: n === 1 ? "김서연" : "정도윤",
  grade: "고2",
  groupName: null,
  history: [
    { schoolYear: 2026, grade: "고2", groupName: null, className: "3" },
    { schoolYear: 2025, grade: "고1", groupName: null, className: "5" },
  ],
  servicesUsed: 6,
  servicesTotal: 6,
  enrollment: {
    grade: "고2",
    groupId: null,
    classId: "c3",
    className: "3",
    number: n,
    version: 4,
  },
  ...over,
});

const klass = (
  id: string,
  grade: string,
  name: string,
  group: { id: string; name: string } | null = null,
) => ({
  id,
  grade,
  groupId: group?.id ?? null,
  groupName: group?.name ?? null,
  name,
  hasHomeroom: true,
});

const CLASSES = "GET /api/console/classes";
const STUDENTS_URL = "GET /api/console/students/history?page=1";

function studentsBody(items: unknown[], total = items.length) {
  return { total, page: 1, pageCount: Math.ceil(total / 50), items };
}

function stubStudents(
  routesOver: Record<string, ApiHandler> = {},
  me: unknown = homeroomMe,
) {
  return stubPage(
    {
      [CLASSES]: {
        body: {
          classes: [
            klass("c3", "고2", "3"),
            klass("c5", "고2", "5"),
            klass("c9", "고1", "9"),
          ],
        },
      },
      [STUDENTS_URL]: { body: studentsBody([student(1), student(2)]) },
      ...routesOver,
    },
    me,
  );
}

describe("W13 학생 조회와 이력 탭", () => {
  it("학생마다 학년, 학년도별 반 이력, 이용 서비스 수를 보여 준다", async () => {
    stubStudents();

    renderRoutes(routes, "/teacher/student-history?tab=students");

    expect(await screen.findByText("검색 결과 2명")).toBeTruthy();
    for (const head of ["이름", "학년", "학년/반 이력", "이용 서비스 수"]) {
      expect(screen.getByRole("columnheader", { name: head })).toBeTruthy();
    }
    const r = row("김서연");
    expect(within(r).getByText("2학년")).toBeTruthy();
    expect(within(r).getByText("2026 2학년 3반 / 2025 1학년 5반")).toBeTruthy();
    expect(within(r).getByText("6/6")).toBeTruthy();
    expect(
      screen.getByText("담임 선생님은 현재 반만, 전체 관리자는 전체가 보여요"),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "직접 변경" })).toBeNull();
    expect(screen.getByText("1 / 1 페이지, 1~2번째")).toBeTruthy();
  });

  it("프리미엄 기관의 안내 줄은 프리미엄 컨설턴트로 부른다", async () => {
    stubStudents(
      {},
      { ...homeroomMe, tenant: { ...homeroomMe.tenant, isPremium: true } },
    );

    renderRoutes(routes, "/teacher/student-history?tab=students");

    expect(
      await screen.findByText(
        "프리미엄 컨설턴트는 현재 반만, 전체 관리자는 전체가 보여요",
      ),
    ).toBeTruthy();
  });

  it("전체 관리자에게는 행마다 직접 변경 버튼이 있다", async () => {
    stubStudents({}, adminMe);

    renderRoutes(routes, "/teacher/student-history?tab=students");

    await screen.findByText("검색 결과 2명");
    expect(screen.getAllByRole("button", { name: "직접 변경" })).toHaveLength(
      2,
    );
  });

  it("관리자의 그룹 칸에 반이 없는 그룹도 나온다", async () => {
    stubStudents(
      {
        "GET /api/console/groups": {
          body: { groups: [{ id: "g1", name: "A레벨", studentCount: 0 }] },
        },
      },
      adminMe,
    );

    renderRoutes(routes, "/teacher/student-history?tab=students");

    const select = (await screen.findByLabelText("그룹")) as HTMLSelectElement;
    await waitFor(() =>
      expect([...select.options].map((o) => o.text)).toEqual(["전체", "A레벨"]),
    );
  });

  it("학생 목록을 읽지 못하면 다시 시도 안내를 보인다", async () => {
    stubStudents({ [STUDENTS_URL]: { status: 500, body: {} } });

    renderRoutes(routes, "/teacher/student-history?tab=students");

    expect(
      await screen.findByText(
        "학생 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
  });

  it("학생이 없으면 안내만 보이고 쪽 이동은 없다", async () => {
    stubStudents({ [STUDENTS_URL]: { body: studentsBody([]) } });

    renderRoutes(routes, "/teacher/student-history?tab=students");

    expect(await screen.findByText("검색 결과 0명")).toBeTruthy();
    expect(
      screen.getByText("찾는 학생이 없어요. 이름이나 학년, 반을 바꿔 보세요"),
    ).toBeTruthy();
    expect(
      screen.getByText("담임 선생님은 현재 반만, 전체 관리자는 전체가 보여요"),
    ).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "쪽 이동" })).toBeNull();
  });
});

describe("W13 학생 조회 필터", () => {
  const query = (pairs: string[][]) =>
    `GET /api/console/students/history?${new URLSearchParams(pairs)}`;
  const select = (label: string) =>
    screen.findByLabelText(label) as Promise<HTMLSelectElement>;

  it("학년을 고르기 전에는 반을 막고, 검색을 누르면 조건대로 다시 불러온다", async () => {
    const FILTERED = query([
      ["grade", "고2"],
      ["classId", "c5"],
      ["q", "도윤"],
      ["page", "1"],
    ]);
    const calls = stubStudents({
      [FILTERED]: { body: studentsBody([student(2)]) },
    });
    const { router } = renderRoutes(
      routes,
      "/teacher/student-history?tab=students",
    );
    const grade = await select("학년");
    const klassSelect = await select("반");
    expect(klassSelect.disabled).toBe(true);
    expect(
      within(grade)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["전체", "1학년", "2학년"]);

    fireEvent.change(grade, { target: { value: "고2" } });
    expect(klassSelect.disabled).toBe(false);
    expect(
      within(klassSelect)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["전체", "3반", "5반"]);
    fireEvent.change(klassSelect, { target: { value: "c5" } });
    fireEvent.change(screen.getByPlaceholderText("이름 검색"), {
      target: { value: "도윤" },
    });
    expect(calls.some((c) => c.key === FILTERED)).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "검색" }));

    expect(await screen.findByText("검색 결과 1명")).toBeTruthy();
    expect(screen.queryByText("김서연")).toBeNull();
    expect(router.state.location.search).toBe(
      `?${new URLSearchParams([
        ["tab", "students"],
        ["grade", "고2"],
        ["classId", "c5"],
        ["q", "도윤"],
      ])}`,
    );
  });

  it("학년을 바꾸면 고른 반을 비우고 그룹은 그 학년의 것만 보인다", async () => {
    stubStudents({
      [CLASSES]: {
        body: {
          classes: [
            klass("c3", "고2", "3"),
            klass("c9", "고1", "9", { id: "g1", name: "A레벨" }),
          ],
        },
      },
    });
    renderRoutes(routes, "/teacher/student-history?tab=students");
    const grade = await select("학년");
    const group = await select("그룹");
    const klassSelect = await select("반");
    expect(
      within(group)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["전체", "A레벨"]);

    fireEvent.change(grade, { target: { value: "고2" } });
    expect(
      within(group)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["전체"]);
    fireEvent.change(klassSelect, { target: { value: "c3" } });
    fireEvent.change(grade, { target: { value: "고1" } });

    expect(klassSelect.value).toBe("");
  });
});

const HISTORY_DIALOG =
  "GET /api/console/students/enrollment-history?studentId=s1";
const historyBody = (over: Record<string, unknown> = {}) => ({
  studentId: "s1",
  name: "김서연",
  linkedServices: ["goal", "diagnosis", "inquiry"],
  years: [
    {
      schoolYear: 2026,
      grade: "고2",
      groupName: null,
      className: "3",
      number: 1,
      current: true,
    },
    {
      schoolYear: 2025,
      grade: "고1",
      groupName: "A레벨",
      className: "5",
      number: 12,
      current: false,
    },
  ],
  canOpenCoaching: true,
  ...over,
});

describe("W13 뒤로 가기와 필터", () => {
  it("학생 조회에서 뒤로 가면 칸이 주소의 값으로 돌아온다", async () => {
    stubStudents({
      "GET /api/console/students/history?grade=%EA%B3%A02&page=1": {
        body: studentsBody([student(1)]),
      },
      "GET /api/console/students/history?grade=%EA%B3%A01&q=%EB%8F%84&page=1": {
        body: studentsBody([student(2)]),
      },
    });
    const { router } = renderRoutes(
      routes,
      "/teacher/student-history?tab=students&grade=고2",
    );
    const grade = (await screen.findByLabelText("학년")) as HTMLSelectElement;
    await screen.findByText("검색 결과 1명");
    fireEvent.change(grade, { target: { value: "고1" } });
    fireEvent.change(screen.getByPlaceholderText("이름 검색"), {
      target: { value: "도" },
    });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    await vi.waitFor(() =>
      expect(router.state.location.search).toContain("grade=%EA%B3%A01"),
    );

    await router.navigate(-1);

    await vi.waitFor(() =>
      expect((screen.getByLabelText("학년") as HTMLSelectElement).value).toBe(
        "고2",
      ),
    );
    expect(
      (screen.getByPlaceholderText("이름 검색") as HTMLInputElement).value,
    ).toBe("");
  });

  it("졸업생에서 뒤로 가면 학년도와 이름 칸이 주소의 값으로 돌아온다", async () => {
    const url = (pairs: string[][]) =>
      `GET /api/console/graduates?${new URLSearchParams(pairs)}`;
    const body = (year: number, items: unknown[]) => ({
      year,
      years: [2025, 2024],
      total: items.length,
      page: 1,
      pageCount: 1,
      items,
    });
    stubPage(
      {
        [url([["page", "1"]])]: { body: body(2025, [graduate(1)]) },
        [url([
          ["year", "2024"],
          ["q", "하은"],
          ["page", "1"],
        ])]: { body: body(2024, [graduate(2)]) },
      },
      adminMe,
    );
    const { router } = renderRoutes(
      routes,
      "/teacher/student-history?tab=graduates",
    );
    const year = (await screen.findByLabelText(
      "졸업 학년도",
    )) as HTMLSelectElement;
    await screen.findByText("한예준");
    fireEvent.change(year, { target: { value: "2024" } });
    fireEvent.change(screen.getByPlaceholderText("이름 검색"), {
      target: { value: "하은" },
    });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));
    await screen.findByText("오하은");

    await router.navigate(-1);

    await screen.findByText("한예준");
    expect(
      (screen.getByLabelText("졸업 학년도") as HTMLSelectElement).value,
    ).toBe("2025");
    expect(
      (screen.getByPlaceholderText("이름 검색") as HTMLInputElement).value,
    ).toBe("");
  });
});

describe("W13 빵부스러기", () => {
  const crumbs = () =>
    within(screen.getByRole("navigation", { name: "현재 위치" }))
      .getAllByRole("listitem")
      .map((li) => li.textContent);

  it("학생 조회 탭은 고른 학년과 반을 따라간다", async () => {
    stubStudents(
      {
        "GET /api/console/students/history?grade=%EA%B3%A02&classId=c5&page=1":
          { body: studentsBody([student(2)]) },
      },
      adminMe,
    );
    renderRoutes(
      routes,
      "/teacher/student-history?tab=students&grade=고2&classId=c5",
    );

    await screen.findByText("검색 결과 1명");
    expect(crumbs()).toEqual(["한빛고등학교", "2학년", "5반"]);
  });

  it("학생 조회 탭에서 필터가 없으면 역할별 기본 빵부스러기다", async () => {
    stubStudents({}, adminMe);
    renderRoutes(routes, "/teacher/student-history?tab=students");

    await screen.findByText("검색 결과 2명");
    expect(crumbs()).toEqual(["한빛고등학교", "전체"]);
  });

  it("졸업생 목록을 읽지 못하면 다시 시도 안내를 보인다", async () => {
    stubPage(
      { "GET /api/console/graduates?page=1": { status: 500, body: {} } },
      adminMe,
    );

    renderRoutes(routes, "/teacher/student-history?tab=graduates");

    expect(
      await screen.findByText(
        "졸업생 목록을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
  });

  it("졸업생 탭에 학년도가 주소에 없으면 서버가 쓴 학년도를 보인다", async () => {
    stubPage(
      {
        "GET /api/console/graduates?page=1": {
          body: {
            year: 2025,
            years: [2025, 2024],
            total: 0,
            page: 1,
            pageCount: 0,
            items: [],
          },
        },
      },
      adminMe,
    );
    renderRoutes(routes, "/teacher/student-history?tab=graduates");

    await screen.findByText("검색 결과 0명");
    await vi.waitFor(() =>
      expect(crumbs()).toEqual(["한빛고등학교", "졸업생", "2025학년도"]),
    );
  });

  it("졸업생이 없어 서버 학년도가 null 이면 학년도 없이 보인다", async () => {
    stubPage(
      {
        "GET /api/console/graduates?page=1": {
          body: {
            year: null,
            years: [],
            total: 0,
            page: 1,
            pageCount: 0,
            items: [],
          },
        },
      },
      adminMe,
    );
    renderRoutes(routes, "/teacher/student-history?tab=graduates");

    await screen.findByText("검색 결과 0명");
    expect(crumbs()).toEqual(["한빛고등학교", "졸업생"]);
  });

  it("졸업생 탭은 졸업 학년도를 따라간다", async () => {
    stubPage(
      {
        "GET /api/console/graduates?year=2025&page=1": {
          body: {
            year: 2025,
            years: [2025],
            total: 0,
            page: 1,
            pageCount: 0,
            items: [],
          },
        },
      },
      adminMe,
    );
    renderRoutes(routes, "/teacher/student-history?tab=graduates&year=2025");

    await screen.findByText("검색 결과 0명");
    expect(crumbs()).toEqual(["한빛고등학교", "졸업생", "2025학년도"]);
  });
});

describe("W13a, W13b 긴 문구", () => {
  const LONG = "김".repeat(200);
  const longRow = (over: Record<string, unknown> = {}) => [
    student(1, { name: LONG, ...over }),
    student(2),
  ];

  it("이력 창 제목이 끊을 곳 없는 긴 이름에도 줄바꿈된다", async () => {
    stubStudents({
      [STUDENTS_URL]: { body: studentsBody(longRow()) },
      [HISTORY_DIALOG]: { status: 500, body: {} },
    });
    renderRoutes(routes, "/teacher/student-history?tab=students");
    await screen.findByText("검색 결과 2명");

    fireEvent.click(screen.getByText(LONG));

    const title = await screen.findByText(`${LONG} 학년도별 이력`);
    expect(title.className).toContain("break-words");
  });

  it("직접 변경 창의 대상 학생과 현재 값 줄이 줄바꿈된다", async () => {
    const longClass = "반".repeat(200);
    stubStudents(
      {
        [STUDENTS_URL]: {
          body: studentsBody(
            longRow({
              enrollment: {
                grade: "고2",
                groupId: null,
                classId: "c3",
                className: longClass,
                number: 1,
                version: 4,
              },
            }),
          ),
        },
        [SCHOOL_YEAR]: { body: { schoolYear: 2026 } },
      },
      adminMe,
    );
    renderRoutes(routes, "/teacher/student-history?tab=students");
    await screen.findByText("검색 결과 2명");

    fireEvent.click(
      within(row(LONG)).getByRole("button", { name: "직접 변경" }),
    );

    const target = await screen.findByText(`대상 학생: ${LONG}`);
    expect(target.className).toContain("break-words");
    expect(
      screen.getByText(new RegExp(`^지금 .*${longClass}`)).className,
    ).toContain("break-words");
  });
});

describe("W13a 학년도별 이력 창", () => {
  const openHistory = async (name = "김서연") => {
    await screen.findByText("검색 결과 2명");
    fireEvent.click(screen.getByText(name));
    return screen.findByRole("dialog");
  };

  it("학년도별 학년, 반, 번호와 연결된 서비스를 보이고 코칭으로 보낸다", async () => {
    stubStudents({ [HISTORY_DIALOG]: { body: historyBody() } });
    const { router } = renderRoutes(
      routes,
      "/teacher/student-history?tab=students",
    );

    const dialog = await openHistory();

    expect(
      await within(dialog).findByText("김서연 학년도별 이력"),
    ).toBeTruthy();
    expect(
      within(dialog).getByText(
        "연결된 서비스 데이터: 학습진단, 목표관리, 심화탐구(3/6). 학년이나 반이 바뀌어도 기록은 그대로 이어져요",
      ),
    ).toBeTruthy();
    for (const head of ["학년도", "학년, 그룹", "반", "번호"]) {
      expect(
        within(dialog).getByRole("columnheader", { name: head }),
      ).toBeTruthy();
    }
    const current = within(dialog)
      .getByText("2026")
      .closest("tr") as HTMLElement;
    expect(within(current).getByText("2학년, 그룹 없음")).toBeTruthy();
    expect(within(current).getByText("3반")).toBeTruthy();
    expect(within(current).getByText("1번")).toBeTruthy();
    expect(within(current).getByText("현재")).toBeTruthy();
    const past = within(dialog).getByText("2025").closest("tr") as HTMLElement;
    expect(within(past).getByText("1학년, A레벨")).toBeTruthy();
    expect(within(past).queryByText("현재")).toBeNull();

    fireEvent.click(within(dialog).getByRole("button", { name: "코칭" }));

    expect(await screen.findByText("코칭 화면")).toBeTruthy();
    expect(router.state.location.pathname + router.state.location.search).toBe(
      "/teacher/coaching?studentId=s1",
    );
  });

  it("프리미엄 기관은 코칭 권한이 없는 까닭을 프리미엄 컨설턴트로 알린다", async () => {
    stubStudents(
      { [HISTORY_DIALOG]: { body: historyBody({ canOpenCoaching: false }) } },
      { ...homeroomMe, tenant: { ...homeroomMe.tenant, isPremium: true } },
    );
    renderRoutes(routes, "/teacher/student-history?tab=students");
    const dialog = await openHistory();

    expect(
      await within(dialog).findByText(
        "현재 프리미엄 컨설턴트와 전체 관리자만 열람할 수 있어요.",
      ),
    ).toBeTruthy();
  });

  it("이력을 읽지 못하면 다시 시도 안내를 보인다", async () => {
    stubStudents({ [HISTORY_DIALOG]: { status: 500, body: {} } });
    renderRoutes(routes, "/teacher/student-history?tab=students");
    const dialog = await openHistory();

    expect(
      await within(dialog).findByText(
        "이력을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
  });

  it("닫기를 누르면 창이 닫힌다", async () => {
    stubStudents({ [HISTORY_DIALOG]: { body: historyBody() } });
    renderRoutes(routes, "/teacher/student-history?tab=students");
    const dialog = await openHistory();

    fireEvent.click(within(dialog).getByRole("button", { name: "닫기" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("코칭을 열 수 없는 학생이면 이력과 함께 권한 안내를 보인다", async () => {
    stubStudents({
      [HISTORY_DIALOG]: { body: historyBody({ canOpenCoaching: false }) },
    });
    renderRoutes(routes, "/teacher/student-history?tab=students");
    const dialog = await openHistory();

    expect(
      await within(dialog).findByText(
        "이 학생의 코칭 화면을 열람할 권한이 없어요.",
      ),
    ).toBeTruthy();
    expect(
      within(dialog).getByText(
        "현재 담임 선생님과 전체 관리자만 열람할 수 있어요.",
      ),
    ).toBeTruthy();
    expect(within(dialog).getByText("2025")).toBeTruthy();
    expect(
      (
        within(dialog).getByRole("button", {
          name: "코칭",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});

const PATCH = "PATCH /api/console/students/enrollment";
const SCHOOL_YEAR = "GET /api/console/school-year";

describe("W13b 학생 정보 직접 변경", () => {
  const premiumAdminMe = {
    ...adminMe,
    tenant: { ...adminMe.tenant, isPremium: true },
  };
  const openDirect = async (
    over: Record<string, ApiHandler> = {},
    me: unknown = adminMe,
  ) => {
    const calls = stubStudents(
      {
        [SCHOOL_YEAR]: { body: { schoolYear: 2026 } },
        [PATCH]: { body: { enrollmentId: "e1", version: 5 } },
        ...over,
      },
      me,
    );
    renderRoutes(routes, "/teacher/student-history?tab=students");
    await screen.findByText("검색 결과 2명");
    fireEvent.click(
      within(row("김서연")).getByRole("button", { name: "직접 변경" }),
    );
    const dialog = await screen.findByRole("dialog", {
      name: "학생 정보 직접 변경",
    });
    await within(dialog).findByLabelText("새 번호");
    return { calls, dialog };
  };
  const saveButton = (dialog: HTMLElement) =>
    within(dialog).getByRole("button", { name: "저장" }) as HTMLButtonElement;
  const setNumber = (dialog: HTMLElement, value: string) =>
    fireEvent.change(within(dialog).getByLabelText("새 번호"), {
      target: { value },
    });
  const setReason = (dialog: HTMLElement, value: string) =>
    fireEvent.change(within(dialog).getByLabelText("사유"), {
      target: { value },
    });

  it("지금 값을 채워 보이고 바뀐 것이 없으면 저장을 막는다", async () => {
    const { dialog } = await openDirect();

    expect(within(dialog).getByText("대상 학생: 김서연")).toBeTruthy();
    expect(
      within(dialog).getByText("지금 2학년 3반 1번, 그룹 없음"),
    ).toBeTruthy();
    expect(
      (within(dialog).getByLabelText("새 학년") as HTMLSelectElement).value,
    ).toBe("고2");
    expect(
      (within(dialog).getByLabelText("새 반") as HTMLSelectElement).value,
    ).toBe("c3");
    expect(
      (within(dialog).getByLabelText("새 번호") as HTMLInputElement).value,
    ).toBe("1");
    expect(
      (within(dialog).getByLabelText("적용 학년도") as HTMLSelectElement).value,
    ).toBe("2026");
    expect(
      within(dialog).getByLabelText("적용 학년도").querySelectorAll("option")
        .length,
    ).toBe(2);
    expect(
      Array.from(
        within(dialog).getByLabelText("사유").querySelectorAll("option"),
      )
        .map((o) => o.textContent)
        .slice(1),
    ).toEqual(["자동", "진급", "반 변경", "번호 변경", "전입과 전학", "정정"]);
    expect(
      within(dialog).getByText(
        "사유: 자동, 진급, 반 변경, 번호 변경, 전입과 전학, 정정 중 선택",
      ),
    ).toBeTruthy();
    expect(
      within(dialog).getByText(
        "옮길 반에 담임 선생님이 없으면 안내만 하고 바로 반영해요",
      ),
    ).toBeTruthy();
    expect(saveButton(dialog).disabled).toBe(true);

    setNumber(dialog, "36");
    expect(saveButton(dialog).disabled).toBe(false);
    setNumber(dialog, "1");
    expect(saveButton(dialog).disabled).toBe(true);
  });

  it("그룹을 고르지 않으면 반 이름 앞에 그룹 이름을 붙인다", async () => {
    const grouped = (id: string, group: string) => ({
      ...klass(id, "고2", "1"),
      groupId: group,
      groupName: group,
    });
    const { dialog } = await openDirect({
      [CLASSES]: {
        body: {
          classes: [
            grouped("a1", "이과"),
            grouped("b1", "문과"),
            klass("c3", "고2", "3"),
          ],
        },
      },
    });

    expect(
      within(within(dialog).getByLabelText("새 반"))
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["선택", "이과 1반", "문과 1반", "3반"]);
  });

  describe("다학년 반", () => {
    const mixedClass = { ...klass("cm", "고2", "다"), grade: null };
    const withMixed = (enrollment: Record<string, unknown>) => ({
      [CLASSES]: {
        body: { classes: [klass("c3", "고2", "3"), mixedClass] },
      },
      [STUDENTS_URL]: {
        body: studentsBody([
          student(1, {
            enrollment: {
              grade: "고2",
              groupId: null,
              classId: "c3",
              className: "3",
              number: 1,
              version: 4,
              ...enrollment,
            },
          }),
          student(2),
        ]),
      },
    });
    const classOptions = (dialog: HTMLElement) =>
      within(within(dialog).getByLabelText("새 반"))
        .getAllByRole("option")
        .map((o) => o.textContent);

    const gradeOptions = (dialog: HTMLElement) =>
      within(within(dialog).getByLabelText("새 학년"))
        .getAllByRole("option")
        .map((o) => o.textContent);

    it("학년이 없는 일반 기관 학생은 학년을 먼저 고르게 한다", async () => {
      const { dialog } = await openDirect(
        withMixed({ grade: null, classId: null, className: null }),
      );

      expect(classOptions(dialog)).toEqual(["선택"]);
      expect(within(dialog).getByText("학년을 먼저 골라 주세요")).toBeTruthy();
      setNumber(dialog, "7");
      expect(saveButton(dialog).disabled).toBe(true);

      fireEvent.change(within(dialog).getByLabelText("새 학년"), {
        target: { value: "고2" },
      });

      expect(classOptions(dialog)).toEqual(["선택", "3반", "다반"]);
      expect(within(dialog).queryByText("학년을 먼저 골라 주세요")).toBeNull();
    });

    it("학년이 없는 프리미엄 학생은 학년 없음으로 두고 학년 없는 반에서만 옮긴다", async () => {
      const { calls, dialog } = await openDirect(
        withMixed({ grade: null, classId: "cm", className: "다" }),
        premiumAdminMe,
      );

      expect(gradeOptions(dialog)[0]).toBe("학년 없음");
      expect(
        (within(dialog).getByLabelText("새 학년") as HTMLSelectElement).value,
      ).toBe("");
      expect(classOptions(dialog)).toEqual(["선택", "다반"]);
      setNumber(dialog, "7");
      setReason(dialog, "번호 변경");
      fireEvent.click(saveButton(dialog));
      await waitFor(() =>
        expect(calls.find((c) => c.key === PATCH)?.body).toMatchObject({
          grade: null,
          classId: "cm",
          number: 7,
        }),
      );
    });

    it("학년이 있는 학생에게는 학년 없음을 두지 않는다", async () => {
      const { dialog } = await openDirect(withMixed({}));

      expect(gradeOptions(dialog)).not.toContain("학년 없음");
    });

    it("다학년 반의 학생이 학년만 고치면 고른 반을 그대로 둔다", async () => {
      const { dialog } = await openDirect(
        withMixed({ classId: "cm", className: "다" }),
      );
      expect(
        (within(dialog).getByLabelText("새 반") as HTMLSelectElement).value,
      ).toBe("cm");

      fireEvent.change(within(dialog).getByLabelText("새 학년"), {
        target: { value: "고1" },
      });

      expect(
        (within(dialog).getByLabelText("새 반") as HTMLSelectElement).value,
      ).toBe("cm");
    });

    it("학년 반의 학생이 학년을 고치면 반을 비운다", async () => {
      const { dialog } = await openDirect(withMixed({}));

      fireEvent.change(within(dialog).getByLabelText("새 학년"), {
        target: { value: "고1" },
      });

      expect(
        (within(dialog).getByLabelText("새 반") as HTMLSelectElement).value,
      ).toBe("");
    });
  });

  it("저장하면 바뀐 값과 사유를 보내고 닫은 뒤 목록을 다시 불러온다", async () => {
    const { calls, dialog } = await openDirect();
    setNumber(dialog, "36");
    setReason(dialog, "number_change");

    fireEvent.click(saveButton(dialog));

    expect(await screen.findByText("김서연 학생 정보를 바꿨어요")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.find((c) => c.key === PATCH)?.body).toEqual({
      studentId: "s1",
      expectedVersion: 4,
      grade: "고2",
      classId: "c3",
      number: 36,
      reason: "number_change",
      applyYear: 2026,
    });
    await vi.waitFor(() =>
      expect(calls.filter((c) => c.key === STUDENTS_URL)).toHaveLength(2),
    );
  });

  it("번호가 숫자가 아니거나 범위 밖이면 서버에 보내지 않고 칸 아래에 안내한다", async () => {
    const { calls, dialog } = await openDirect();

    for (const bad of ["7a", "0", "100", "1.5"]) {
      setNumber(dialog, bad);
      fireEvent.click(saveButton(dialog));
      expect(
        await within(dialog).findByText(
          "번호는 1부터 99까지 숫자로 적어 주세요",
        ),
      ).toBeTruthy();
    }
    expect(calls.some((c) => c.key === PATCH)).toBe(false);
  });

  it("번호를 고치지 않았으면 저장된 번호가 1부터 99 밖이어도 막지 않고 그대로 보낸다", async () => {
    const { calls, dialog } = await openDirect({
      [STUDENTS_URL]: {
        body: studentsBody([
          student(1, {
            enrollment: {
              grade: "고2",
              groupId: null,
              classId: "c3",
              className: "3",
              number: 120,
              version: 4,
            },
          }),
          student(2),
        ]),
      },
    });
    fireEvent.change(within(dialog).getByLabelText("새 반"), {
      target: { value: "c5" },
    });

    fireEvent.click(saveButton(dialog));

    await vi.waitFor(() =>
      expect(calls.find((c) => c.key === PATCH)?.body).toMatchObject({
        classId: "c5",
        number: 120,
      }),
    );
    expect(
      within(dialog).queryByText("번호는 1부터 99까지 숫자로 적어 주세요"),
    ).toBeNull();
  });

  it("번호 뒤에 붙은 번은 떼고 숫자만 보낸다", async () => {
    const { calls, dialog } = await openDirect();
    setNumber(dialog, "7번");
    fireEvent.click(saveButton(dialog));
    await vi.waitFor(() =>
      expect(calls.find((c) => c.key === PATCH)?.body).toMatchObject({
        number: 7,
      }),
    );
  });

  it("번호가 이미 쓰이면 새 번호 칸 아래에 쓰는 학생을 보이고 값은 그대로 둔다", async () => {
    const { dialog } = await openDirect({
      [PATCH]: problem(409, "NUMBER_TAKEN", "이미 사용 중인 번호예요.", {
        occupant: {
          grade: "고2",
          className: "3",
          number: 7,
          displayName: "윤*린",
        },
      }),
    });
    setNumber(dialog, "7");

    fireEvent.click(saveButton(dialog));

    expect(
      await within(dialog).findByText(
        "이미 사용 중인 번호예요(2학년 3반 7번, 윤*린). 다른 번호를 골라 주세요",
      ),
    ).toBeTruthy();
    expect(
      (within(dialog).getByLabelText("새 번호") as HTMLInputElement).value,
    ).toBe("7");
  });

  it("다른 분이 먼저 바꿨으면 안내하고 목록을 다시 불러와 새 버전으로 저장한다", async () => {
    let version = 4;
    let patches = 0;
    const { calls, dialog } = await openDirect({
      [STUDENTS_URL]: () => {
        const item = student(1);
        item.enrollment.version = version;
        return { body: studentsBody([item, student(2)]) };
      },
      [PATCH]: () => {
        patches += 1;
        if (patches === 1) {
          version = 5;
          return problem(
            409,
            "VERSION_CONFLICT",
            "다른 분이 먼저 바꿨어요. 새로 고침해 주세요.",
          );
        }
        return { body: { enrollmentId: "e1", version: 6 } };
      },
    });
    setNumber(dialog, "36");

    fireEvent.click(saveButton(dialog));

    expect(
      await within(dialog).findByText(
        "다른 분이 먼저 바꿨어요. 새로 고침해 주세요",
      ),
    ).toBeTruthy();
    await vi.waitFor(() =>
      expect(calls.filter((c) => c.key === STUDENTS_URL)).toHaveLength(2),
    );
    expect(
      (within(dialog).getByLabelText("새 번호") as HTMLInputElement).value,
    ).toBe("36");

    fireEvent.click(saveButton(dialog));

    await vi.waitFor(() =>
      expect(calls.filter((c) => c.key === PATCH).at(-1)?.body).toMatchObject({
        expectedVersion: 5,
        number: 36,
      }),
    );
  });

  it("다음 학년도를 고르면 그 학년도의 반으로 반을 다시 고르게 한다", async () => {
    const { calls, dialog } = await openDirect({
      "GET /api/console/classes?year=2027": {
        body: { classes: [klass("n3", "고2", "3"), klass("n4", "고2", "4")] },
      },
    });

    fireEvent.change(within(dialog).getByLabelText("적용 학년도"), {
      target: { value: "2027" },
    });

    await vi.waitFor(() =>
      expect(
        Array.from(
          within(dialog).getByLabelText("새 반").querySelectorAll("option"),
        ).map((o) => o.textContent),
      ).toEqual(["선택", "3반", "4반"]),
    );
    expect(saveButton(dialog).disabled).toBe(true);
    fireEvent.change(within(dialog).getByLabelText("새 반"), {
      target: { value: "n4" },
    });
    fireEvent.click(saveButton(dialog));

    await vi.waitFor(() =>
      expect(calls.find((c) => c.key === PATCH)?.body).toMatchObject({
        classId: "n4",
        applyYear: 2027,
        number: 1,
      }),
    );
  });
});

describe("W13 학생 조회 휴대폰", () => {
  it("카드로 보이고 더 보기로 다음 쪽을 이어 붙이며 관리자는 카드마다 직접 변경이 있다", async () => {
    useMobileScreen();
    const PAGE2 = "GET /api/console/students/history?page=2";
    stubStudents(
      {
        [STUDENTS_URL]: {
          body: { total: 2, page: 1, pageCount: 2, items: [student(1)] },
        },
        [PAGE2]: {
          body: { total: 2, page: 2, pageCount: 2, items: [student(2)] },
        },
      },
      adminMe,
    );
    renderRoutes(routes, "/teacher/student-history?tab=students");

    expect(await screen.findByText("김서연")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("이용 서비스 수")).toBeTruthy();
    expect(screen.getByText("학년/반 이력")).toBeTruthy();
    expect(screen.getByText("6/6")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "직접 변경" })).toHaveLength(
      1,
    );
    expect(screen.getByText("1 / 2명")).toBeTruthy();
    expect(
      screen.getByText("담임 선생님은 현재 반만, 전체 관리자는 전체가 보여요"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "더 보기" }));

    expect(await screen.findByText("정도윤")).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "직접 변경" })).toHaveLength(
      2,
    );
  });
});

const graduate = (n: number) => ({
  studentId: `s${n}`,
  name: n === 1 ? "한예준" : "오하은",
  graduatedYear: 2025,
  last: { grade: "고3", className: "1", number: n },
  history: [
    { schoolYear: 2025, grade: "고3", className: "1" },
    { schoolYear: 2024, grade: "고2", className: "2" },
  ],
});

describe("W13 졸업생 탭", () => {
  const gradUrl = (pairs: string[][]) =>
    `GET /api/console/graduates?${new URLSearchParams(pairs)}`;
  const FIRST = gradUrl([["page", "1"]]);
  const YEARS = [2025, 2024];
  const gradBody = (items: unknown[], total = items.length, years = YEARS) => ({
    year: years[0] ?? null,
    years,
    total,
    page: 1,
    pageCount: Math.ceil(total / 50),
    items,
  });

  it("가장 최근 졸업 학년도를 골라 졸업생과 보관 안내를 보여 준다", async () => {
    const calls = stubPage(
      {
        [FIRST]: { body: gradBody([graduate(1), graduate(2)], 150) },
      },
      adminMe,
    );
    const { router } = renderRoutes(
      routes,
      "/teacher/student-history?tab=graduates",
    );

    expect(await screen.findByText("검색 결과 150명")).toBeTruthy();
    // 학년도 없이 한 번만 부르고, 주소도 바꾸지 않는다
    expect(calls.filter((c) => c.key.includes("/graduates"))).toHaveLength(1);
    expect(router.state.location.search).toBe("?tab=graduates");
    const year = (await screen.findByLabelText(
      "졸업 학년도",
    )) as HTMLSelectElement;
    expect(year.value).toBe("2025");
    expect(
      Array.from(year.querySelectorAll("option")).map((o) => o.textContent),
    ).toEqual(["2025학년도", "2024학년도"]);
    for (const head of [
      "이름",
      "졸업 학년도",
      "마지막 학년/반/번호",
      "학년/반 이력",
    ]) {
      expect(screen.getByRole("columnheader", { name: head })).toBeTruthy();
    }
    const r = row("한예준");
    expect(within(r).getByText("2025학년도")).toBeTruthy();
    expect(within(r).getByText("3학년 1반 1번")).toBeTruthy();
    expect(within(r).getByText("2025 3학년 1반 / 2024 2학년 2반")).toBeTruthy();
    expect(within(r).getByRole("button", { name: "이력 보기" })).toBeTruthy();
    expect(
      screen.getByText("졸업생의 학년과 반 이력은 졸업 후 2년 동안 보관해요."),
    ).toBeTruthy();
    expect(screen.getByText("1 / 3 페이지, 1~50번째")).toBeTruthy();
  });

  it("졸업생이 없으면 머리와 각주만 보인다", async () => {
    stubPage({ [FIRST]: { body: gradBody([], 0, []) } }, adminMe);
    renderRoutes(routes, "/teacher/student-history?tab=graduates");

    expect(await screen.findByText("검색 결과 0명")).toBeTruthy();
    expect(
      screen.getByText("졸업생의 학년과 반 이력은 졸업 후 2년 동안 보관해요."),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "이력 보기" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "쪽 이동" })).toBeNull();
  });

  it("학년도와 이름으로 다시 검색한다", async () => {
    const BY_2024_Q = gradUrl([
      ["year", "2024"],
      ["q", "하은"],
      ["page", "1"],
    ]);
    stubPage(
      {
        [FIRST]: { body: gradBody([graduate(1)]) },
        [BY_2024_Q]: { body: gradBody([graduate(2)]) },
      },
      adminMe,
    );
    const { router } = renderRoutes(
      routes,
      "/teacher/student-history?tab=graduates",
    );
    const year = (await screen.findByLabelText(
      "졸업 학년도",
    )) as HTMLSelectElement;
    await screen.findByText("한예준");

    fireEvent.change(year, { target: { value: "2024" } });
    fireEvent.change(screen.getByPlaceholderText("이름 검색"), {
      target: { value: "하은" },
    });
    fireEvent.click(screen.getByRole("button", { name: "검색" }));

    expect(await screen.findByText("오하은")).toBeTruthy();
    expect(router.state.location.search).toBe(
      `?${new URLSearchParams([
        ["tab", "graduates"],
        ["year", "2024"],
        ["q", "하은"],
      ])}`,
    );
  });

  it("이력 보기는 이력 창을 열고 코칭은 막는다", async () => {
    stubPage(
      {
        [FIRST]: { body: gradBody([graduate(1)]) },
        [HISTORY_DIALOG]: { body: historyBody({ name: "한예준" }) },
      },
      adminMe,
    );
    renderRoutes(routes, "/teacher/student-history?tab=graduates");
    await screen.findByText("한예준");

    fireEvent.click(screen.getByRole("button", { name: "이력 보기" }));

    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("2025")).toBeTruthy();
    expect(
      (
        within(dialog).getByRole("button", {
          name: "코칭",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(within(dialog).queryByText(/열람할 권한이 없습니다/)).toBeNull();
  });

  it("담임 선생님은 졸업생 주소로 들어와도 승인 대기 탭이 열린다", async () => {
    stubPage();
    renderRoutes(routes, "/teacher/student-history?tab=graduates");

    expect(await screen.findByText("승인 대기 2건")).toBeTruthy();
  });

  it("탭을 누르면 그 탭의 쿼리스트링으로 바뀐다", async () => {
    stubPage(
      {
        [FIRST]: { body: gradBody([graduate(1)]) },
      },
      adminMe,
    );
    const { router } = renderRoutes(routes, "/teacher/student-history");
    await screen.findByText("승인 대기 2건");

    fireEvent.click(screen.getByRole("tab", { name: "졸업생" }));

    expect(await screen.findByText("한예준")).toBeTruthy();
    expect(router.state.location.search).toBe("?tab=graduates");
  });
});

describe("W13 졸업생 휴대폰", () => {
  it("카드에 마지막 반과 졸업 학년도를 보이고 이력 보기 버튼이 있다", async () => {
    useMobileScreen();
    const url = (pairs: string[][]) =>
      `GET /api/console/graduates?${new URLSearchParams(pairs)}`;
    stubPage(
      {
        [url([["page", "1"]])]: {
          body: {
            year: 2025,
            years: [2025],
            total: 3,
            page: 1,
            pageCount: 1,
            items: [graduate(1)],
          },
        },
      },
      adminMe,
    );
    renderRoutes(routes, "/teacher/student-history?tab=graduates");

    expect(await screen.findByText("한예준")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("마지막 반 3학년 1반 1번")).toBeTruthy();
    expect(screen.getByText("졸업 학년도", { selector: "span" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "이력 보기" })).toBeTruthy();
    expect(screen.getByText("1 / 3명")).toBeTruthy();
  });
});
