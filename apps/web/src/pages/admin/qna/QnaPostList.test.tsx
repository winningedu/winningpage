// 온라인문의 관리 목록. 표시, 필터와 쪽 주소, 상세 이동, 게이트 뒤 엑셀.

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

const gateRequests: {
  resourceKey: string;
  action: string;
  rowCount?: number;
}[] = [];
vi.mock("@/pages/admin/shared/SensitiveActionGate", () => ({
  useSensitiveActionGate: () => ({
    gate: null,
    requestAccess: async (request: {
      resourceKey: string;
      action: string;
      rowCount?: number;
      onGranted: () => unknown;
    }) => {
      gateRequests.push(request);
      await request.onGranted();
    },
  }),
}));

const downloads: {
  filename: string;
  rows: Record<string, unknown>[];
  columns: { key: string; label: string }[];
}[] = [];
vi.mock("@/pages/admin/shared/csvExport", () => ({
  downloadCsv: (
    filename: string,
    rows: Record<string, unknown>[],
    columns: { key: string; label: string }[],
  ) => downloads.push({ filename, rows, columns }),
}));

import { formatDate, formatDateTimeDotted } from "@winning/core/time/format.js";
import { toast } from "@/components/ui/toast";
import {
  ID1,
  introRow,
  LIST,
  listBody,
  PATH,
  renderQna,
  usageRow,
} from "@/pages/admin/qna/testKit";
import { callsTo, on, resetApi } from "@/pages/admin/shared/fakeApi";

beforeEach(() => {
  resetApi();
  gateRequests.length = 0;
  downloads.length = 0;
  on("GET", `${LIST}?page=1`, listBody([usageRow, introRow], 45));
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  toast.close();
  vi.restoreAllMocks();
});

test("목록 행에 번호, 유형, 표시 붙은 제목, 작성자와 기관 정보, 등록일, 상태, 담당자가 보인다", async () => {
  renderQna();
  const usage = (
    await screen.findByText("이용권 결제 영수증 재발급 문의")
  ).closest("tr") as HTMLElement;
  expect(within(usage).getByText("7")).toBeInTheDocument();
  expect(within(usage).getByText("이용 문의")).toBeInTheDocument();
  expect(within(usage).getByText("[비밀]")).toBeInTheDocument();
  expect(within(usage).queryByText("[미게시]")).toBeNull();
  expect(within(usage).getByText("김민준")).toBeInTheDocument();
  expect(
    within(usage).getByText(formatDate("2026-11-29T03:00:00Z")),
  ).toBeInTheDocument();
  expect(within(usage).getByText("답변대기")).toBeInTheDocument();
  expect(within(usage).getByText("-")).toBeInTheDocument();

  const intro = screen
    .getByText("학교 단위 도입 견적 문의")
    .closest("tr") as HTMLElement;
  expect(within(intro).getByText("도입 문의")).toBeInTheDocument();
  expect(within(intro).getByText("[미게시]")).toBeInTheDocument();
  expect(within(intro).getByText("[삭제]")).toBeInTheDocument();
  expect(
    within(intro).getByText("(위닝고등학교, 학교, 120명)"),
  ).toBeInTheDocument();
  expect(within(intro).getByText("상담중")).toBeInTheDocument();
  expect(within(intro).getByText("박담당")).toBeInTheDocument();
});

test("유형과 상태 필터는 주소에 남고 서버에 같은 조건으로 묻는다", async () => {
  on("GET", `${LIST}?kind=intro&page=1`, listBody([introRow]));
  on(
    "GET",
    `${LIST}?kind=intro&status=consulting&page=1`,
    listBody([introRow]),
  );
  const { router } = renderQna();
  await screen.findByText("이용권 결제 영수증 재발급 문의");

  fireEvent.change(screen.getByRole("combobox", { name: "유형" }), {
    target: { value: "intro" },
  });
  await waitFor(() =>
    expect(screen.queryByText("이용권 결제 영수증 재발급 문의")).toBeNull(),
  );
  fireEvent.change(screen.getByRole("combobox", { name: "상태" }), {
    target: { value: "consulting" },
  });

  await waitFor(() =>
    expect(
      callsTo("GET", `${LIST}?kind=intro&status=consulting&page=1`),
    ).toHaveLength(1),
  );
  expect(router.state.location.search).toBe("?kind=intro&status=consulting");
});

test("쪽을 넘기면 서버에 그 쪽을 묻고 주소에 남는다", async () => {
  on("GET", `${LIST}?page=3`, listBody([introRow], 45, 3));
  const { router } = renderQna();
  await screen.findByText("이용권 결제 영수증 재발급 문의");

  fireEvent.click(screen.getByRole("button", { name: "3페이지" }));

  await waitFor(() => expect(callsTo("GET", `${LIST}?page=3`)).toHaveLength(1));
  expect(router.state.location.search).toBe("?page=3");
});

test("제목은 목록 조건을 지닌 상세 주소로 이어진다", async () => {
  on("GET", `${LIST}?kind=usage&page=1`, listBody([usageRow]));
  renderQna(`${PATH}?kind=usage`);

  expect(
    await screen.findByRole("link", { name: /이용권 결제 영수증 재발급 문의/ }),
  ).toHaveAttribute("href", `${PATH}/${ID1}?kind=usage`);
});

test("엑셀은 qnaPosts 게이트를 거친 뒤 같은 필터의 전체 목록을 원문 없이 CSV 로 내린다", async () => {
  on("GET", `${LIST}?kind=usage&page=1`, listBody([usageRow], 1));
  on("GET", "admin/qna/export?kind=usage", {
    items: [
      {
        number: 7,
        kind: "usage",
        status: "answered",
        title: "영수증 문의",
        body: "본문",
        authorName: "김민준",
        authorOrg: null,
        isSecret: true,
        hidden: true,
        deleted: false,
        redacted: true,
        intro: null,
        answerBody: "답변",
        answeredAt: "2026-11-30T05:00:00Z",
        assigneeName: null,
        createdAt: "2026-11-29T03:00:00Z",
      },
    ],
  });
  renderQna(`${PATH}?kind=usage`);
  await screen.findByText("이용권 결제 영수증 재발급 문의");

  fireEvent.click(screen.getByRole("button", { name: "엑셀 내려받기" }));

  await waitFor(() => expect(downloads).toHaveLength(1));
  expect(gateRequests[0]).toMatchObject({
    resourceKey: "qnaPosts",
    action: "download",
    rowCount: 1,
  });
  const [file] = downloads;
  expect(file?.filename).toMatch(/^온라인문의_\d{4}-\d{2}-\d{2}\.csv$/);
  expect(file?.columns.map((c) => c.label)).toEqual([
    "번호",
    "유형",
    "상태",
    "제목",
    "본문",
    "작성자",
    "소속",
    "기관명",
    "기관 유형",
    "기관 담당자",
    "예상 이용 인원",
    "등록일",
    "답변",
    "답변일",
    "담당자",
    "표시",
  ]);
  expect(file?.rows[0]).toMatchObject({
    number: 7,
    kind: "이용 문의",
    status: "답변완료",
    authorOrg: "",
    createdAt: formatDateTimeDotted("2026-11-29T03:00:00Z"),
    answeredAt: formatDateTimeDotted("2026-11-30T05:00:00Z"),
    flags: "비밀, 미게시, 가림",
  });
  expect(JSON.stringify(file?.rows)).not.toContain("original");
});

test("목록이 비면 엑셀을 내리지 않고 안내한다", async () => {
  on("GET", `${LIST}?page=1`, listBody([], 0));
  renderQna();
  await screen.findByText("문의가 없어요.");

  fireEvent.click(screen.getByRole("button", { name: "엑셀 내려받기" }));

  await waitFor(() =>
    expect(
      document.querySelector('[data-slot="toast-title"]'),
    ).toHaveTextContent("내보낼 문의가 없어요."),
  );
  expect(gateRequests).toHaveLength(0);
});
