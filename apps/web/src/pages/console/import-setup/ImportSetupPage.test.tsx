// W11 학생불러오기-일괄설정, W11a 확인 창. 화면에 보이는 글, 보낸 요청, 열린 창으로 검증한다.

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

const siteState = vi.hoisted(() => ({ brandName: "위닝에듀" }));
vi.mock("@/config/site", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/config/site")>();
  return {
    ...actual,
    get site() {
      return { ...actual.site, brandName: siteState.brandName };
    },
  };
});
const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("@/lib/supabase", () => ({
  supabase: { auth: { getSession: mocks.getSession } },
}));
vi.mock("@/pages/console/useIdleLogout", () => ({ useIdleLogout: vi.fn() }));

import ConsoleGate from "@/pages/console/ConsoleGate";
import ConsoleLayout from "@/pages/console/ConsoleLayout";
import ImportSetupPage from "@/pages/console/import-setup/ImportSetupPage";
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
        children: [{ path: "import", Component: ImportSetupPage }],
      },
    ],
  },
];

const GROUPS = [
  { id: "g1", name: "A레벨", studentCount: 26 },
  { id: "g2", name: "C레벨", studentCount: 0 },
];

const YEAR = {
  schoolYear: 2026,
  toYear: 2027,
  rolledOver: false,
  mode: "rollover",
  gradeCounts: [
    { grade: "고1", count: 150 },
    { grade: "고2", count: 150 },
    { grade: "고3", count: 150 },
  ],
  graduatingGrades: ["고3"],
  lastRollover: null,
};

function stubImport(
  over: {
    groups?: unknown;
    year?: Partial<typeof YEAR>;
    extra?: Record<string, ApiHandler>;
    me?: unknown;
  } = {},
) {
  return stubApi({
    "GET /api/console/me": { body: over.me ?? adminMe },
    "GET /api/console/enrollment-requests/count": { body: { count: 0 } },
    "GET /api/console/groups": { body: { groups: over.groups ?? GROUPS } },
    "GET /api/console/school-year": { body: { ...YEAR, ...over.year } },
    ...over.extra,
  });
}

beforeEach(() => {
  mocks.getSession.mockResolvedValue({
    data: { session: { user: { id: "u" }, access_token: "tok" } },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ImportSetupPage 머리와 그룹 목록", () => {
  it("제목, 부제, 등록된 그룹을 보여준다", async () => {
    stubImport();
    renderRoutes(routes, "/teacher/import");

    expect(
      await screen.findByRole("heading", { name: "학생불러오기-일괄설정" }),
    ).toBeTruthy();
    expect(
      screen.getByText("명단 엑셀 올리기, 학년도 전환, 그룹 관리"),
    ).toBeTruthy();
    expect(await screen.findByText("A레벨")).toBeTruthy();
    expect(screen.getByText("C레벨")).toBeTruthy();
    // 휴대폰 부제와 구역 제목
    expect(screen.getAllByText("그룹 관리")).toHaveLength(2);
    expect(
      screen.getByText(
        "명단 엑셀 올리기와 학년도 전환은 PC나 태블릿에서 할 수 있어요",
      ),
    ).toBeTruthy();
  });
});

describe("ImportSetupPage 그룹 추가", () => {
  const GROUP_LABEL = "그룹(구분되어 있으면 입력, 없으면 빈칸)";

  it("이름을 넣고 추가하면 요청을 보내고 칸을 비우며 목록에 새 그룹이 보인다", async () => {
    const groups = [...GROUPS];
    const calls = stubApi({
      "GET /api/console/me": { body: adminMe },
      "GET /api/console/enrollment-requests/count": { body: { count: 0 } },
      "GET /api/console/school-year": { body: YEAR },
      "GET /api/console/groups": () => ({ body: { groups } }),
      "POST /api/console/groups": () => {
        groups.push({ id: "g3", name: "B레벨", studentCount: 0 });
        return { body: { groupId: "g3" } };
      },
    });
    renderRoutes(routes, "/teacher/import");

    const input = (await screen.findByLabelText(
      GROUP_LABEL,
    )) as HTMLInputElement;
    expect(
      (screen.getByRole("button", { name: "추가" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.change(input, { target: { value: "  B레벨 " } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));

    expect(await screen.findByText("B레벨")).toBeTruthy();
    expect(
      calls.find((c) => c.key === "POST /api/console/groups")?.body,
    ).toEqual({ name: "B레벨" });
    expect(input.value).toBe("");
  });

  it("서버가 거절하면 서버 문구를 토스트로 보이고 입력을 남긴다", async () => {
    stubImport({
      extra: {
        "POST /api/console/groups": problem(
          409,
          "GROUP_EXISTS",
          "이미 있는 그룹 이름이에요.",
        ),
      },
    });
    renderRoutes(routes, "/teacher/import");

    const input = (await screen.findByLabelText(
      GROUP_LABEL,
    )) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "A레벨" } });
    fireEvent.click(screen.getByRole("button", { name: "추가" }));

    expect(await screen.findByText("이미 있는 그룹 이름이에요.")).toBeTruthy();
    await waitFor(() => expect(input.value).toBe("A레벨"));
  });
});

describe("ImportSetupPage 그룹 삭제", () => {
  it("소속 학생이 없는 그룹은 확인 창에서 삭제하고 목록에서 빠진다", async () => {
    const groups = [...GROUPS];
    const calls = stubApi({
      "GET /api/console/me": { body: adminMe },
      "GET /api/console/enrollment-requests/count": { body: { count: 0 } },
      "GET /api/console/school-year": { body: YEAR },
      "GET /api/console/groups": () => ({ body: { groups } }),
      "POST /api/console/groups/delete": () => {
        groups.pop();
        return { body: {} };
      },
    });
    renderRoutes(routes, "/teacher/import");

    fireEvent.click(await screen.findByRole("button", { name: "C레벨 삭제" }));
    expect(await screen.findByText("C레벨 그룹을 삭제할까요?")).toBeTruthy();
    expect(
      screen.getByText(
        "소속 학생이 없는 그룹이에요. 삭제하면 학생정보편집, 담당반배정, 필터의 보기에서 빠져요",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "삭제" }));

    await waitFor(() => expect(screen.queryByText("C레벨")).toBeNull());
    expect(
      calls.find((c) => c.key === "POST /api/console/groups/delete")?.body,
    ).toEqual({ groupId: "g2" });
  });
});

describe("ImportSetupPage 긴 그룹 이름", () => {
  it("등록된 그룹 칩의 이름이 끊을 곳 없는 이름에도 줄바꿈된다", async () => {
    const long = "그".repeat(200);
    stubImport({ groups: [{ id: "g9", name: long, studentCount: 0 }] });
    renderRoutes(routes, "/teacher/import");

    // jsdom 은 레이아웃이 없어 클래스만 본다. break-words 는 min-content 를 줄이지
    // 못해 inline-flex 칩이 줄어들지 않으므로 wrap-anywhere 를 쓰고, 칩을 감싼
    // 항목은 줄 폭을 넘지 않게 max-w-full 을 둔다.
    const name = await screen.findByText(long);
    expect(name.className).toContain("wrap-anywhere");
    const item = name.closest("[data-group-item]");
    expect(item?.className).toContain("max-w-full");
  });

  it("삭제 확인 창 제목이 끊을 곳 없는 이름에도 줄바꿈된다", async () => {
    const long = "그".repeat(200);
    stubImport({ groups: [{ id: "g9", name: long, studentCount: 0 }] });
    renderRoutes(routes, "/teacher/import");

    fireEvent.click(
      await screen.findByRole("button", { name: `${long} 삭제` }),
    );

    const title = await screen.findByText(`${long} 그룹을 삭제할까요?`);
    expect(title.className).toContain("break-words");
  });
});

describe("ImportSetupPage 그룹 삭제 막힘", () => {
  it("소속 학생이 있으면 이유를 알리고 삭제 버튼을 막으며 취소로 닫는다", async () => {
    const calls = stubImport();
    renderRoutes(routes, "/teacher/import");

    fireEvent.click(await screen.findByRole("button", { name: "A레벨 삭제" }));
    expect(await screen.findByText("A레벨 그룹을 지울 수 없어요")).toBeTruthy();
    expect(
      screen.getByText(
        "소속 학생이 26명 있어 지울 수 없어요. 학생정보편집에서 학생의 그룹을 먼저 바꿔 주세요. 추가 반으로만 속한 학생은 학생 관리에서 추가 반을 빼 주세요",
      ),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "삭제" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() =>
      expect(screen.queryByText("A레벨 그룹을 지울 수 없어요")).toBeNull(),
    );
    expect(calls.some((c) => c.key.includes("groups/delete"))).toBe(false);
  });
});

describe("ImportSetupPage ③ 학년도 전환", () => {
  it("진급 대상 줄, 양식 내려받기, 빈 입력칸의 미리보기 막힘을 보여준다", async () => {
    stubImport();
    renderRoutes(routes, "/teacher/import");

    expect(await screen.findByText("③ 학년도 전환")).toBeTruthy();
    expect(
      await screen.findByText(
        "진급 대상: 1학년 150명과 2학년 150명은 학년 +1, 3학년 150명은 졸업 처리",
      ),
    ).toBeTruthy();
    const links = screen.getAllByRole("link", { name: "샘플 엑셀 양식" });
    expect(links.map((l) => l.getAttribute("href"))).toContain(
      "/templates/grade-bulk-change.xlsx",
    );
    expect(
      screen.getByPlaceholderText("변경할 명단을 붙여넣으세요"),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "미리보기" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("졸업 학년이 없으면 졸업 문구를 빼고 쓴다", async () => {
    stubImport({
      year: {
        gradeCounts: [
          { grade: "중1", count: 22 },
          { grade: "중2", count: 22 },
        ],
        graduatingGrades: ["중3", "고3"],
      },
    });
    renderRoutes(routes, "/teacher/import");

    expect(
      await screen.findByText("진급 대상: 1학년 22명과 2학년 22명은 학년 +1"),
    ).toBeTruthy();
  });

  it("학년도 넘기기를 이미 한 기관도 입력칸과 미리보기를 막지 않고 이미 실행했다는 안내도 없다", async () => {
    stubImport({ year: { rolledOver: true, mode: "midyear", toYear: 2026 } });
    renderRoutes(routes, "/teacher/import");

    const textarea = (await screen.findByPlaceholderText(
      "변경할 명단을 붙여넣으세요",
    )) as HTMLTextAreaElement;
    await screen.findByText("③ 학년도 전환");
    expect(textarea.disabled).toBe(false);
    fireEvent.change(textarea, { target: { value: "김하늘" } });
    expect(
      (screen.getByRole("button", { name: "미리보기" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(screen.queryByText(/이미 실행했어요/)).toBeNull();
    expect(screen.queryByText(/한 번만 실행할 수 있어요/)).toBeNull();
  });

  it("업로드와 붙여넣기 자리에 빨간 주의 문구를 그대로 보인다", async () => {
    stubImport();
    renderRoutes(routes, "/teacher/import");

    const warning = await screen.findByText(
      "(주의) 신규반 이외는 기존의 학생명단이 변경될수 있어 업로드 실행시 주의가 필요합니다",
    );
    expect(warning.className).toContain("text-ink-danger");
  });
});

const PREVIEW = {
  rows: [
    {
      line: 1,
      displayName: "김*늘",
      from: { grade: "고1", groupName: null, className: "4", number: 7 },
      to: { grade: "고2", groupName: null, className: "3", number: 8 },
      studentId: "s1",
      result: "applied",
    },
    {
      line: 2,
      displayName: "이*수",
      from: { grade: "고3", groupName: "A레벨", className: "1", number: null },
      to: null,
      studentId: "s2",
      result: "graduating",
    },
    {
      line: 3,
      displayName: "박*준*",
      from: null,
      to: null,
      studentId: null,
      result: "same_name",
    },
    {
      line: 4,
      displayName: "최*민",
      from: { grade: "고1", groupName: null, className: "2", number: 3 },
      to: { grade: "고2", groupName: null, className: null, number: null },
      studentId: "s4",
      result: "check_target",
    },
  ],
  applyRows: [{ studentId: "s1", groupId: null, className: "3", number: 8 }],
  pendingRows: [
    { name: "홍길동", grade: "고2", groupId: null, className: "3", number: 1 },
  ],
  summary: { graduate: 150, promote: 300, waiting: 3 },
};

async function previewIt(
  extra: Record<string, ApiHandler> = {},
  preview: unknown = PREVIEW,
  me: unknown = adminMe,
) {
  const calls = stubImport({
    me,
    extra: {
      "POST /api/console/school-year/rollover/preview": { body: preview },
      ...extra,
    },
  });
  renderRoutes(routes, "/teacher/import");
  const textarea = (await screen.findByPlaceholderText(
    "변경할 명단을 붙여넣으세요",
  )) as HTMLTextAreaElement;
  fireEvent.change(textarea, { target: { value: "김하늘,1학년,,4,7,,,3,8" } });
  fireEvent.click(screen.getByRole("button", { name: "미리보기" }));
  return calls;
}

describe("ImportSetupPage 미리보기", () => {
  it("입력한 명단과 toYear 로 요청하고 줄마다 값과 결과를 표로 보인다", async () => {
    const calls = await previewIt();

    expect(await screen.findByText("김*늘")).toBeTruthy();
    expect(calls.find((c) => c.key.endsWith("rollover/preview"))?.body).toEqual(
      { toYear: 2027, text: "김하늘,1학년,,4,7,,,3,8" },
    );
    for (const header of [
      "이름",
      "기존 학년, 그룹, 반, 번호",
      "새 학년, 그룹, 반, 번호",
      "결과",
    ]) {
      expect(screen.getByRole("columnheader", { name: header })).toBeTruthy();
    }
    expect(screen.getByText("1학년, 없음, 4반, 7번")).toBeTruthy();
    expect(screen.getByText("2학년, 없음, 3반, 8번")).toBeTruthy();
    expect(screen.getByText("3학년, A레벨, 1반, 번호 미입력")).toBeTruthy();
    expect(screen.getByText("박*준*")).toBeTruthy();
    expect(screen.getByText("반영")).toBeTruthy();
    expect(screen.getByText("3학년은 졸업 처리 대상")).toBeTruthy();
    expect(screen.getByText("같은 이름이 2명 이상(사람이 확인)")).toBeTruthy();
    expect(screen.getAllByText("새 반과 번호 확인").length).toBeGreaterThan(0);
    expect(
      screen.getByText(
        "결과 종류: 반영, 반 변경, 미가입, 3학년은 졸업 처리 대상, 새 반과 번호 확인, 같은 새 반과 번호가 중복, 같은 이름이 2명 이상(사람이 확인), 새 반에 담임 선생님 없음(안내만, 반영됨), 형식 오류",
      ),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "적용" })).toBeTruthy();
  });
});

/** 미리보기나 적용 뒤 저절로 열리는 형식 오류 확인 창을 닫는다. */
async function closeFormatDialog() {
  fireEvent.click(await screen.findByRole("button", { name: "확인" }));
  await waitFor(() =>
    expect(screen.queryByRole("heading", { name: /형식 오류/ })).toBeNull(),
  );
}

const FORMAT_ERROR_ROW = {
  line: 5,
  displayName: "가*짜",
  from: null,
  to: null,
  studentId: null,
  result: "format_error",
  reasons: ["grade"],
};

describe("ImportSetupPage 미리보기 형식 오류", () => {
  const FORMAT_PREVIEW = {
    ...PREVIEW,
    rows: [...PREVIEW.rows, FORMAT_ERROR_ROW],
  };

  it("형식 오류 줄은 칩과 이유 문장을 보이고 표 위에 저장하지 않는다는 안내를 둔다", async () => {
    await previewIt({}, FORMAT_PREVIEW);

    expect(await screen.findByText("가*짜")).toBeTruthy();
    await closeFormatDialog();
    expect(screen.getByText("형식 오류")).toBeTruthy();
    expect(screen.getByText("학년은 중1~고3 중에서 골라 적어요")).toBeTruthy();
    expect(
      screen.getByText(
        "형식 오류 1줄은 저장하지 않아요. 고친 뒤 다시 미리보기하면 저장돼요",
      ),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "적용" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("반과 그룹 이유도 문장으로 보인다", async () => {
    await previewIt(
      {},
      {
        ...PREVIEW,
        rows: [{ ...FORMAT_ERROR_ROW, reasons: ["class", "group"] }],
      },
    );

    expect(
      await screen.findByText(
        "반은 숫자나 영문으로 적고, '반' 글자는 빼 주세요",
      ),
    ).toBeTruthy();
    expect(screen.getByText("등록되지 않은 그룹")).toBeTruthy();
  });

  it("미리보기에 형식 오류 줄이 있으면 확인 창이 저절로 열려 틀린 칸의 글을 보이고, 확인으로 닫는다", async () => {
    await previewIt(
      {},
      {
        ...PREVIEW,
        rows: [{ ...FORMAT_ERROR_ROW, values: { grade: "3학년" } }],
      },
    );

    expect(
      await screen.findByRole("heading", {
        name: "형식 오류 1줄을 고쳐 주세요",
      }),
    ).toBeTruthy();
    expect(
      screen.getByText('5행 가*짜: 학년 "3학년"은 중1~고3 중에서 골라 적어요'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "확인" }));

    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: /형식 오류/ })).toBeNull(),
    );
  });

  it("확인 창은 등록되지 않은 그룹을 자연스러운 문장으로 보인다", async () => {
    await previewIt(
      {},
      {
        ...PREVIEW,
        rows: [
          {
            ...FORMAT_ERROR_ROW,
            reasons: ["group"],
            values: { group: "Z레벨" },
          },
        ],
      },
    );

    expect(
      await screen.findByText(
        '5행 가*짜: 그룹 "Z레벨"은 그룹 관리에 등록되지 않은 그룹이에요',
      ),
    ).toBeTruthy();
  });

  it("형식 오류가 없으면 확인 창을 열지 않는다", async () => {
    await previewIt();

    await screen.findByText("김*늘");
    expect(screen.queryByRole("heading", { name: /형식 오류/ })).toBeNull();
  });

  it("적용 뒤 가입 전 줄을 저장하지 못했으면 확인 창에 몇 명인지 보인다", async () => {
    await previewIt({
      "POST /api/console/school-year/rollover": {
        body: {
          mode: "rollover",
          graduated: 150,
          promoted: 300,
          skipped: 2,
          assigned: 297,
          pendingStored: 0,
          pendingSkipped: 2,
          pendingDeleted: 0,
        },
      },
    });

    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    fireEvent.click(await screen.findByRole("button", { name: "확인" }));

    expect(
      await screen.findByText(
        "학년이나 반을 알 수 없는 2명은 저장하지 못했어요",
      ),
    ).toBeTruthy();
  });

  it("형식 오류가 없으면 안내를 보이지 않는다", async () => {
    await previewIt();

    await screen.findByText("김*늘");
    expect(screen.queryByText(/저장하지 않아요/)).toBeNull();
  });

  it("적용 뒤 저장하지 못한 줄이 있으면 성공 토스트 대신 결과 블록을 먼저, 성공 문장을 그 뒤에 보인다", async () => {
    await previewIt(
      {
        "POST /api/console/school-year/rollover": {
          body: {
            mode: "rollover",
            graduated: 150,
            promoted: 300,
            skipped: 2,
            assigned: 297,
            pendingStored: 0,
            pendingSkipped: 0,
            pendingDeleted: 0,
          },
        },
      },
      FORMAT_PREVIEW,
    );
    await closeFormatDialog();

    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    fireEvent.click(await screen.findByRole("button", { name: "확인" }));

    const failed = await screen.findByText("1명은 저장하지 못했어요");
    expect(
      screen.getByText("5번째 줄 가*짜: 학년은 중1~고3 중에서 골라 적어요"),
    ).toBeTruthy();
    const sentence = screen.getByText(
      "학년도 전환을 적용했어요. 학년 +1 297명, 졸업 처리 150명, 반영하지 못한 3명은 미배정 목록에서 확인해 주세요",
    );
    expect(
      failed.compareDocumentPosition(sentence) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("결과 블록은 다음 미리보기를 누르면 사라진다", async () => {
    await previewIt(
      {
        "POST /api/console/school-year/rollover": {
          body: {
            mode: "rollover",
            graduated: 1,
            promoted: 1,
            skipped: 0,
            assigned: 1,
            pendingStored: 0,
            pendingSkipped: 0,
            pendingDeleted: 0,
          },
        },
      },
      FORMAT_PREVIEW,
    );
    await closeFormatDialog();
    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    fireEvent.click(await screen.findByRole("button", { name: "확인" }));
    await screen.findByText("1명은 저장하지 못했어요");
    await closeFormatDialog();

    fireEvent.click(screen.getByRole("button", { name: "미리보기" }));

    await waitFor(() =>
      expect(screen.queryByText("1명은 저장하지 못했어요")).toBeNull(),
    );
  });
});

describe("ImportSetupPage 미리보기 학원", () => {
  const academyMe = {
    ...adminMe,
    tenant: { ...adminMe.tenant, orgType: "사기업" },
  };
  const MIXED_PREVIEW = {
    ...PREVIEW,
    rows: [
      {
        line: 1,
        displayName: "김*늘",
        from: { grade: "고1", groupName: null, className: "4", number: 7 },
        to: {
          grade: null,
          groupName: null,
          className: "A",
          number: 1,
          mixed: true,
        },
        studentId: "s1",
        result: "applied",
      },
      PREVIEW.rows[1],
    ],
    applyRows: [
      {
        studentId: "s1",
        groupId: null,
        className: "A",
        number: 1,
        mixed: true,
      },
    ],
  };

  it("다학년 줄은 새 칸에 다학년으로, 나머지 학년은 고1 처럼 원래 값으로, 졸업 칩은 고3 으로 말한다", async () => {
    await previewIt({}, MIXED_PREVIEW, academyMe);

    expect(await screen.findByText("고1, 없음, 4반, 7번")).toBeTruthy();
    expect(screen.getByText("다학년, 없음, A반, 1번")).toBeTruthy();
    expect(screen.getByText("고3, A레벨, 1반, 번호 미입력")).toBeTruthy();
    expect(screen.getByText("고3은 졸업 처리 대상")).toBeTruthy();
    expect(screen.queryByText("3학년은 졸업 처리 대상")).toBeNull();
    expect(
      screen.getByText(
        "결과 종류: 반영, 반 변경, 미가입, 고3은 졸업 처리 대상, 새 반과 번호 확인, 같은 새 반과 번호가 중복, 같은 이름이 2명 이상(사람이 확인), 새 반에 담임 선생님 없음(안내만, 반영됨), 형식 오류",
      ),
    ).toBeTruthy();
  });

  it("적용하면 다학년 표시가 붙은 줄을 그대로 서버에 보낸다", async () => {
    const calls = await previewIt(
      {
        "POST /api/console/school-year/rollover": {
          body: {
            graduated: 0,
            promoted: 1,
            skipped: 0,
            assigned: 1,
            mode: "rollover",
            pendingStored: 0,
            pendingSkipped: 0,
            pendingDeleted: 0,
          },
        },
      },
      MIXED_PREVIEW,
      academyMe,
    );
    await screen.findByText("다학년, 없음, A반, 1번");

    fireEvent.click(screen.getByRole("button", { name: "적용" }));
    fireEvent.click(await screen.findByRole("button", { name: "확인" }));

    await waitFor(() =>
      expect(
        calls.find((c) => c.key === "POST /api/console/school-year/rollover")
          ?.body,
      ).toMatchObject({
        toYear: 2027,
        rows: [
          {
            studentId: "s1",
            groupId: null,
            className: "A",
            number: 1,
            mixed: true,
          },
        ],
      }),
    );
  });
});

/** 미리보기 응답을 release 를 부를 때까지 붙잡아 둔다. */
function holdPreview() {
  const original = globalThis.fetch;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await original(input, init);
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith("rollover/preview")) await gate;
      return res;
    }),
  );
  return release;
}

describe("ImportSetupPage 미리보기 중 입력", () => {
  it("응답을 기다리는 동안 입력칸과 미리보기 버튼을 막는다", async () => {
    stubImport({
      extra: {
        "POST /api/console/school-year/rollover/preview": { body: PREVIEW },
      },
    });
    const release = holdPreview();
    renderRoutes(routes, "/teacher/import");
    const textarea = (await screen.findByPlaceholderText(
      "변경할 명단을 붙여넣으세요",
    )) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "김하늘" } });
    fireEvent.click(screen.getByRole("button", { name: "미리보기" }));

    await waitFor(() => expect(textarea.disabled).toBe(true));
    release();
    expect(await screen.findByText("김*늘")).toBeTruthy();
    expect(textarea.disabled).toBe(false);
  });

  it("요청한 뒤 명단이 바뀌었으면 늦게 온 응답을 버린다", async () => {
    stubImport({
      extra: {
        "POST /api/console/school-year/rollover/preview": { body: PREVIEW },
      },
    });
    const release = holdPreview();
    renderRoutes(routes, "/teacher/import");
    const textarea = (await screen.findByPlaceholderText(
      "변경할 명단을 붙여넣으세요",
    )) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "김하늘" } });
    fireEvent.click(screen.getByRole("button", { name: "미리보기" }));
    await waitFor(() => expect(textarea.disabled).toBe(true));

    fireEvent.change(screen.getByLabelText("명단 엑셀 파일"), {
      target: {
        files: [
          xlsxFile([
            ["이름", "학년", "반", "번호"],
            ["홍길동", "1학년", "4", "7"],
          ]),
        ],
      },
    });
    await waitFor(() => expect(textarea.value).toContain("홍길동"));
    release();

    await waitFor(() => expect(textarea.disabled).toBe(false));
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "적용" })).toBeNull();
  });
});

describe("ImportSetupPage 미리보기 실패", () => {
  it("서버가 거절하면 서버 문구를 토스트로 보이고 표를 그리지 않는다", async () => {
    await previewIt({
      "POST /api/console/school-year/rollover/preview": problem(
        400,
        "BAD_REQUEST",
        "입력 값을 확인해 주세요.",
      ),
    });

    expect(await screen.findByText("입력 값을 확인해 주세요.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("ImportSetupPage W11a 적용 확인", () => {
  it("적용을 누르면 요약을 보이고 취소하면 요청 없이 닫는다", async () => {
    const calls = await previewIt();

    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    expect(await screen.findByText("학년도 전환을 적용할까요?")).toBeTruthy();
    expect(screen.getByText("졸업 처리 대상")).toBeTruthy();
    expect(screen.getByText("150명")).toBeTruthy();
    expect(screen.getByText("학년 +1 대상")).toBeTruthy();
    expect(screen.getByText("300명")).toBeTruthy();
    expect(
      screen.getByText("미배정(명단에 없거나 반과 번호를 비운 학생)"),
    ).toBeTruthy();
    expect(screen.getByText("3명")).toBeTruthy();
    expect(
      screen.getByText("한 학년도에 한 번만 실행할 수 있어요"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() =>
      expect(screen.queryByText("학년도 전환을 적용할까요?")).toBeNull(),
    );
    expect(screen.getByRole("table")).toBeTruthy();
    expect(
      calls.some((c) => c.key === "POST /api/console/school-year/rollover"),
    ).toBe(false);
  });

  it("확인하면 미리보기 줄과 가입 전 줄을 보내 적용하고, 완료 토스트를 보이며 입력은 계속 열려 있다", async () => {
    const calls = await previewIt({
      "POST /api/console/school-year/rollover": {
        body: {
          mode: "rollover",
          graduated: 150,
          promoted: 300,
          skipped: 2,
          assigned: 297,
          pendingStored: 4,
          pendingSkipped: 1,
          pendingDeleted: 0,
        },
      },
    });

    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    fireEvent.click(await screen.findByRole("button", { name: "확인" }));

    const failed = await screen.findByText("1명은 저장하지 못했어요");
    expect(screen.getByText("학년이나 반을 알 수 없는 1명")).toBeTruthy();
    const sentence = screen.getByText(
      "학년도 전환을 적용했어요. 학년 +1 297명, 졸업 처리 150명, 반영하지 못한 3명은 미배정 목록에서 확인해 주세요. 미가입 4명은 학생 목록에 저장했어요",
    );
    expect(
      failed.compareDocumentPosition(sentence) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
    expect(
      calls.find((c) => c.key === "POST /api/console/school-year/rollover")
        ?.body,
    ).toEqual({
      toYear: 2027,
      rows: [{ studentId: "s1", groupId: null, className: "3", number: 8 }],
      pendingRows: PREVIEW.pendingRows,
    });
    expect(screen.queryByRole("table")).toBeNull();
    expect(
      (
        screen.getByPlaceholderText(
          "변경할 명단을 붙여넣으세요",
        ) as HTMLTextAreaElement
      ).disabled,
    ).toBe(false);
    expect(screen.queryByText(/이미 실행했어요/)).toBeNull();
  });

  it("넘기기 방식인데 졸업과 진급이 모두 0이면 이미 전환이 끝난 것이라 성공 토스트 대신 다시 미리보기하라고 알린다", async () => {
    await previewIt({
      "POST /api/console/school-year/rollover": {
        body: {
          mode: "rollover",
          graduated: 0,
          promoted: 0,
          skipped: 2,
          assigned: 0,
          pendingStored: 0,
          pendingSkipped: 0,
          pendingDeleted: 0,
        },
      },
    });

    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    fireEvent.click(await screen.findByRole("button", { name: "확인" }));

    expect(
      await screen.findByText(
        "이미 학년도 전환이 끝났어요. 명단을 다시 미리보기해 주세요",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/학년도 전환을 적용했어요/)).toBeNull();
  });

  it("적용이 실패하면 창을 열어 둔 채 서버 문구를 토스트로 보인다", async () => {
    await previewIt({
      "POST /api/console/school-year/rollover": problem(
        409,
        "NUMBER_TAKEN",
        "이미 사용 중인 번호예요.",
      ),
    });

    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    fireEvent.click(await screen.findByRole("button", { name: "확인" }));

    expect(await screen.findByText("이미 사용 중인 번호예요.")).toBeTruthy();
    expect(screen.getByText("학년도 전환을 적용할까요?")).toBeTruthy();
  });
});

describe("ImportSetupPage 학기 중 적용", () => {
  const MIDYEAR = { rolledOver: true, mode: "midyear", toYear: 2026 };
  const MID_PREVIEW = {
    ...PREVIEW,
    rows: [
      {
        line: 1,
        displayName: "김*늘",
        from: { grade: "고1", groupName: null, className: "4", number: 7 },
        to: { grade: "고1", groupName: null, className: "3", number: 8 },
        studentId: "s1",
        result: "class_changed",
        noHomeroom: true,
      },
    ],
    summary: { graduate: 0, promote: 0, waiting: 0 },
    applyRows: [
      { studentId: "s1", groupId: null, className: "3", number: 8, version: 2 },
      { studentId: "s9", groupId: null, className: "4", number: 1, version: 5 },
    ],
  };

  async function midyearPreview(extra: Record<string, ApiHandler> = {}) {
    const calls = stubImport({
      year: MIDYEAR,
      extra: {
        "POST /api/console/school-year/rollover/preview": { body: MID_PREVIEW },
        ...extra,
      },
    });
    renderRoutes(routes, "/teacher/import");
    const textarea = (await screen.findByPlaceholderText(
      "변경할 명단을 붙여넣으세요",
    )) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: "김하늘,1학년,,4,7" } });
    fireEvent.click(screen.getByRole("button", { name: "미리보기" }));
    return calls;
  }

  it("진급과 졸업 문구 없이 그룹 반 번호 변경 대상만 보여 주고, 설명도 학기 중 방식으로 바뀐다", async () => {
    await midyearPreview();

    expect(screen.queryByText(/진급 대상/)).toBeNull();
    const changed = (await screen.findByText("김*늘")).closest(
      "tr",
    ) as HTMLElement;
    expect(within(changed).getByText("반 변경")).toBeTruthy();
    expect(
      within(changed).getByText("새 반에 담임 선생님 없음(안내만, 반영됨)"),
    ).toBeTruthy();
    expect(
      screen.getByText(/학년은 바뀌지 않고, 명단에 없는 학생은 그대로예요/),
    ).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    expect(
      await screen.findByText("그룹, 반, 번호 변경을 적용할까요?"),
    ).toBeTruthy();
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByText("명단에서 찾은 학생")).toBeTruthy();
    expect(dialog.getByText("2명")).toBeTruthy();
    expect(dialog.queryByText(/학년 \+1/)).toBeNull();
    expect(dialog.queryByText(/졸업/)).toBeNull();
    expect(dialog.queryByText(/한 번만 실행/)).toBeNull();
  });

  it("확인하면 version 이 실린 줄을 보내고 토스트는 그룹 반 번호 변경 n명으로 말하며, 다시 미리보기할 수 있다", async () => {
    const calls = await midyearPreview({
      "POST /api/console/school-year/rollover": {
        body: {
          mode: "midyear",
          updated: 2,
          skipped: 0,
          pendingStored: 1,
          pendingSkipped: 0,
          pendingDeleted: 0,
        },
      },
    });

    fireEvent.click(await screen.findByRole("button", { name: "적용" }));
    fireEvent.click(await screen.findByRole("button", { name: "확인" }));

    const toast = await screen.findByText(
      "명단을 적용했어요. 그룹, 반, 번호 변경 2명. 미가입 1명은 학생 목록에 저장했어요",
    );
    expect(toast.textContent).not.toMatch(/학년 \+1|졸업/);
    expect(
      calls.find((c) => c.key === "POST /api/console/school-year/rollover")
        ?.body,
    ).toEqual({
      toYear: 2026,
      rows: MID_PREVIEW.applyRows,
      pendingRows: PREVIEW.pendingRows,
    });
    // 몇 번이든 다시 올릴 수 있어 같은 명단으로 바로 다시 미리보기할 수 있다.
    expect(
      (screen.getByRole("button", { name: "미리보기" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });
});

describe("ImportSetupPage 입력을 고친 뒤", () => {
  it("미리보기 뒤에 명단을 고치면 낡은 표와 적용 버튼을 치운다", async () => {
    await previewIt();
    await screen.findByText("김*늘");

    fireEvent.change(
      screen.getByPlaceholderText("변경할 명단을 붙여넣으세요"),
      {
        target: { value: "다른 명단" },
      },
    );

    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "적용" })).toBeNull();
  });
});

function xlsxFile(aoa: string[][]): File {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.aoa_to_sheet(aoa),
    "Sheet1",
  );
  const data = XLSX.write(workbook, { type: "array", bookType: "xlsx" });
  return new File([data], "roster.xlsx");
}

describe("ImportSetupPage ① 명단 엑셀 올리기", () => {
  it("안내 글, 파일 선택 버튼, 양식 링크를 보인다", async () => {
    stubImport();
    renderRoutes(routes, "/teacher/import");

    expect(await screen.findByText("① 명단 엑셀 올리기")).toBeTruthy();
    expect(
      screen.getByText("엑셀 파일을 여기에 끌어다 놓거나 파일 선택을 누르세요"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "파일 선택" })).toBeTruthy();
    expect(
      screen
        .getAllByRole("link", { name: "샘플 엑셀 양식" })
        .map((l) => l.getAttribute("href")),
    ).toContain("/templates/student-roster.xlsx");
  });

  it("고른 파일의 줄을 ③ 입력칸에 채운다", async () => {
    stubImport();
    renderRoutes(routes, "/teacher/import");

    const input = (await screen.findByLabelText(
      "명단 엑셀 파일",
    )) as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [
          xlsxFile([
            ["이름", "학년", "반", "번호"],
            ["홍길동", "1학년", "4", "7"],
          ]),
        ],
      },
    });

    await waitFor(() =>
      expect(
        (
          screen.getByPlaceholderText(
            "변경할 명단을 붙여넣으세요",
          ) as HTMLTextAreaElement
        ).value,
      ).toBe("홍길동\t1학년\t\t4\t7\t\t\t\t"),
    );
  });

  it("끌어다 놓은 파일도 읽는다", async () => {
    stubImport();
    renderRoutes(routes, "/teacher/import");

    const zone = (
      await screen.findByText(
        "엑셀 파일을 여기에 끌어다 놓거나 파일 선택을 누르세요",
      )
    ).parentElement as HTMLElement;
    fireEvent.drop(zone, {
      dataTransfer: {
        files: [
          xlsxFile([
            ["이름", "학년", "반", "번호"],
            ["김하늘", "2학년", "3", "12"],
          ]),
        ],
      },
    });

    await waitFor(() =>
      expect(
        (
          screen.getByPlaceholderText(
            "변경할 명단을 붙여넣으세요",
          ) as HTMLTextAreaElement
        ).value,
      ).toBe("김하늘\t2학년\t\t3\t12\t\t\t\t"),
    );
  });

  it("읽을 줄이 없는 파일은 오류 토스트를 보이고 입력칸을 그대로 둔다", async () => {
    stubImport();
    renderRoutes(routes, "/teacher/import");

    const input = (await screen.findByLabelText(
      "명단 엑셀 파일",
    )) as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [xlsxFile([["이름", "학년", "반", "번호"]])] },
    });

    expect(await screen.findByText("엑셀에서 읽을 줄이 없어요")).toBeTruthy();
    expect(
      (
        screen.getByPlaceholderText(
          "변경할 명단을 붙여넣으세요",
        ) as HTMLTextAreaElement
      ).value,
    ).toBe("");
  });
});

describe("ImportSetupPage 휴대폰", () => {
  const desktopWidth = window.innerWidth;
  afterEach(() => {
    window.innerWidth = desktopWidth;
  });

  it("768 미만에서는 ① 과 ③ 을 그리지 않고 학년도 정보도 요청하지 않는다", async () => {
    window.innerWidth = 500;
    const calls = stubImport();
    renderRoutes(routes, "/teacher/import");

    expect(await screen.findByText("A레벨")).toBeTruthy();
    expect(screen.queryByText("① 명단 엑셀 올리기")).toBeNull();
    expect(screen.queryByText("③ 학년도 전환")).toBeNull();
    expect(calls.some((c) => c.key === "GET /api/console/school-year")).toBe(
      false,
    );
  });
});

describe("ImportSetupPage 권한 없음", () => {
  it("담임 선생님이 열면 리다이렉트 없이 안내를 보이고 학생 관리로 보낸다", async () => {
    stubApi({
      "GET /api/console/me": { body: homeroomMe },
      "GET /api/console/enrollment-requests/count": { body: { count: 0 } },
    });
    const { router } = renderRoutes(
      [
        {
          path: "/teacher",
          Component: ConsoleGate,
          children: [
            {
              Component: ConsoleLayout,
              children: [
                { path: "import", Component: ImportSetupPage },
                { path: "students", Component: () => <p>학생 관리 화면</p> },
              ],
            },
          ],
        },
      ],
      "/teacher/import",
    );

    expect(
      await screen.findByText("이 메뉴는 전체 관리자만 쓸 수 있어요"),
    ).toBeTruthy();
    expect(
      screen.getByText("담당 반 관리는 학생 관리에서 할 수 있어요"),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe("/teacher/import");
    fireEvent.click(screen.getByRole("button", { name: "학생 관리로 가기" }));
    expect(await screen.findByText("학생 관리 화면")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/teacher/students");
  });
});

describe("ImportSetupPage 학기 중의 ① 올리기", () => {
  it("학년도 넘기기를 이미 했어도 끌어다 놓기와 파일 선택이 열려 있고 고른 파일 줄을 채운다", async () => {
    stubImport({ year: { rolledOver: true, mode: "midyear", toYear: 2026 } });
    renderRoutes(routes, "/teacher/import");

    const input = (await screen.findByLabelText(
      "명단 엑셀 파일",
    )) as HTMLInputElement;
    expect(input.disabled).toBe(false);
    expect(
      (screen.getByRole("button", { name: "파일 선택" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    fireEvent.change(input, {
      target: {
        files: [
          xlsxFile([
            ["이름", "학년", "반", "번호"],
            ["김하늘", "2학년", "3", "12"],
          ]),
        ],
      },
    });
    await waitFor(() =>
      expect(
        (
          screen.getByPlaceholderText(
            "변경할 명단을 붙여넣으세요",
          ) as HTMLTextAreaElement
        ).value,
      ).toBe("김하늘\t2학년\t\t3\t12\t\t\t\t"),
    );
  });
});

describe("ImportSetupPage 샘플 파일 이름", () => {
  it.each([["위닝에듀"], ["스쿨멘토"]])(
    "두 양식 링크가 사이트 이름(%s)으로 시작하는 파일 이름으로 내려받게 하고 주소는 그대로 둔다",
    async (brandName) => {
      siteState.brandName = brandName;
      stubImport();
      renderRoutes(routes, "/teacher/import");

      expect(await screen.findByText("③ 학년도 전환")).toBeTruthy();
      const links = screen.getAllByRole("link", { name: "샘플 엑셀 양식" });
      const byHref = Object.fromEntries(
        links.map((l) => [l.getAttribute("href"), l.getAttribute("download")]),
      );
      expect(byHref).toEqual({
        "/templates/student-roster.xlsx": `${brandName}_학생불러오기_샘플.xlsx`,
        "/templates/grade-bulk-change.xlsx": `${brandName}_학년도전환_샘플.xlsx`,
      });
    },
  );
});

describe("ImportSetupPage 목록 불러오기 실패 안내", () => {
  it("그룹과 학년도 정보를 못 불러오면 다시 시도하라고 함께 안내한다", async () => {
    stubImport({
      extra: {
        "GET /api/console/groups": { status: 500, body: {} },
        "GET /api/console/school-year": { status: 500, body: {} },
      },
    });
    renderRoutes(routes, "/teacher/import");

    expect(
      await screen.findByText(
        "그룹을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
    expect(
      await screen.findByText(
        "학년도 정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요",
      ),
    ).toBeTruthy();
  });
});
