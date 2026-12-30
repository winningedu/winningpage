// 본사 지정 상세의 자료함, 회차 만들기, 옵션 등록(MTR-004, RPT-001~007, ADM-009, ADM-011).

import { STUDENT_RECORD_NAME_MESSAGE } from "@winning/shared/common/studentRecord.js";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock("@/lib/storage/signedUpload", () => ({ putSignedUpload: vi.fn() }));
vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { toast } from "@/components/ui/toast";
import { putSignedUpload } from "@/lib/storage/signedUpload";
import {
  BASE,
  item,
  PATH,
  renderDesignations,
} from "@/pages/admin/premium-designations/testKit";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

const STUDENT = item.studentId;
const MATERIALS = "admin/premium-materials";
const SUMMARY = `${BASE}/students/${STUDENT}/summary`;
const detail = {
  ...item,
  phone: null,
  birthDate: null,
  under14Consent: false,
  parentShareConsent: false,
  contractParent: null,
};

// 회차를 만든 것만 roundId 와 status 를 준다. 키는 "항목:회차" 다.
function summary(schoolYear: number, made: Record<string, object> = {}) {
  return {
    schoolYear,
    items: PREMIUM_ITEMS.map(({ item: name, rounds }) => ({
      item: name,
      rounds: rounds.map((_, index) => ({
        round: index + 1,
        roundId: null,
        status: null,
        materialCount: 0,
        lastUploadedAt: null,
        ...made[`${name}:${index + 1}`],
      })),
    })),
  };
}

const ROUND = "11111111-1111-4111-8111-111111111111";
const made = {
  "내신결과 상담:1": {
    roundId: ROUND,
    status: "등록",
    materialCount: 1,
    lastUploadedAt: "2026-05-10T03:00:00.000Z",
  },
  "수시면접:1": {
    roundId: "22222222-2222-4222-8222-222222222222",
    status: "등록",
  },
};
const material = {
  id: "m1",
  kind: "정기",
  item: "내신결과 상담",
  roundId: ROUND,
  round: 1,
  fileName: "중간고사.pdf",
  sizeBytes: 1024,
  format: "pdf",
  createdAt: "2026-05-10T03:00:00.000Z",
};

function open(canEdit = true) {
  return renderDesignations(`${PATH}/d1`, canEdit);
}
const group = (name: string) => screen.findByRole("group", { name });

beforeEach(() => {
  resetApi();
  vi.mocked(putSignedUpload).mockReset();
  on("GET", `${BASE}/d1`, detail);
  on("GET", SUMMARY, summary(2026, made));
  on("GET", `${MATERIALS}?studentId=${STUDENT}`, { items: [material] });
});
afterEach(() => {
  cleanup();
  toast.close();
});

test("항목마다 회차 이름, 날짜, 자료 수를 보이고 자료가 없으면 준비 중이다", async () => {
  open();
  const first = await group("1학기 중간고사 결과 상담");
  expect(first).toHaveTextContent("자료 1개");
  expect(first).toHaveTextContent("2026-05-10");
  expect(await within(first).findByText("중간고사.pdf")).toBeInTheDocument();
  expect(await group("1학기 기말고사 결과 상담")).toHaveTextContent("준비 중");
  expect(await group("연간 성장결과")).toHaveTextContent("준비 중");
  expect(screen.getByText("2026학년도")).toBeInTheDocument();
});

test("옵션마다 신청 여부를 보인다", async () => {
  open();
  expect(await group("수시면접")).toHaveTextContent("신청함");
  expect(await group("미술활동보고서")).toHaveTextContent("신청 안 함");
});

test("올리는 화면에 학생부와 바이러스 검사 경고가 늘 보인다", async () => {
  open();
  expect(
    await screen.findByText(
      "학교생활기록부(학생부)는 학생이나 학부모가 동의해도 올릴 수 없습니다",
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "바이러스 검사를 하지 않아요. 백신으로 확인한 파일만 올려 주세요",
    ),
  ).toBeInTheDocument();
});

test("내려받기는 누를 때 받은 주소로 내려받는다", async () => {
  on("GET", `${MATERIALS}/m1/download`, { url: "https://files.test/x" });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  open();
  fireEvent.click(await screen.findByRole("button", { name: "내려받기" }));
  await vi.waitFor(() => expect(click).toHaveBeenCalledOnce());
  expect((click.mock.contexts[0] as HTMLAnchorElement).href).toBe(
    "https://files.test/x",
  );
  click.mockRestore();
});

function answerUpload() {
  on("POST", `${MATERIALS}/upload-url`, {
    tempName: "temp.pdf",
    uploadUrl: "https://up.test/x",
  });
  on("POST", MATERIALS, material);
}
const choose = (input: HTMLElement, file: File) =>
  fireEvent.change(input, { target: { files: [file] } });
const pdf = () => new File(["%PDF-"], "결과.PDF", { type: "" });

test("회차에 올리면 주소를 받아 직접 올린 뒤 완료를 요청한다", async () => {
  answerUpload();
  open();
  const first = await group("1학기 중간고사 결과 상담");
  const file = pdf();
  choose(within(first).getByLabelText("1학기 중간고사 결과 상담 파일"), file);

  await vi.waitFor(() => expect(callsTo("POST", MATERIALS)).toHaveLength(1));
  expect(callsTo("POST", `${MATERIALS}/upload-url`)[0]?.options.json).toEqual({
    fileName: "결과.PDF",
  });
  expect(putSignedUpload).toHaveBeenCalledWith("https://up.test/x", file, {
    contentType: "application/pdf",
  });
  expect(callsTo("POST", MATERIALS)[0]?.options.json).toEqual({
    studentId: STUDENT,
    kind: "정기",
    item: "내신결과 상담",
    roundId: ROUND,
    fileName: "결과.PDF",
    tempName: "temp.pdf",
  });
});

test("회차가 없는 항목에는 올리기 대신 안내를 보인다", async () => {
  open();
  const second = await group("1학기 기말고사 결과 상담");
  expect(second).toHaveTextContent(
    "본사에서 회차 항목을 만들면 올릴 수 있어요",
  );
  expect(
    within(second).queryByLabelText("1학기 기말고사 결과 상담 파일"),
  ).toBeNull();
});

test("신청하지 않은 옵션에는 옵션 등록 안내를 보인다", async () => {
  open();
  expect(await group("미술활동보고서")).toHaveTextContent(
    "본사에서 옵션을 등록하면 올릴 수 있어요",
  );
});

test("목록을 처음 읽는 동안에는 불러오는 중이고 안내문이 없으면 준비 중이다", async () => {
  let release = () => {};
  on(
    "GET",
    `${MATERIALS}?studentId=${STUDENT}`,
    () =>
      new Promise((resolve) => {
        release = () => resolve({ items: [] });
      }),
  );
  open();
  const guides = await group("학교 안내문");
  expect(screen.getByText("불러오는 중이에요")).toBeInTheDocument();
  expect(guides).not.toHaveTextContent("준비 중");
  release();
  await vi.waitFor(() => expect(guides).toHaveTextContent("준비 중"));
  expect(screen.queryByText("불러오는 중이에요")).toBeNull();
});

test("목록을 받은 뒤 다시 읽기가 실패해도 목록을 두고 오류를 더한다", async () => {
  on("DELETE", `${MATERIALS}/m1`, {});
  open();
  fireEvent.click(await screen.findByRole("button", { name: "지우기" }));
  on("GET", `${MATERIALS}?studentId=${STUDENT}`, () => {
    throw new FakeApiError(500, "ERROR", "실패");
  });
  fireEvent.click(screen.getByRole("button", { name: "지우기 확인" }));

  expect(
    await screen.findByText("자료를 불러오지 못했어요."),
  ).toBeInTheDocument();
  expect(screen.getByText("중간고사.pdf")).toBeInTheDocument();
});

test("학교 안내문은 항목을 묻지 않고 회차 없이 올린다", async () => {
  answerUpload();
  on("GET", `${MATERIALS}?studentId=${STUDENT}`, {
    items: [
      {
        ...material,
        id: "g1",
        kind: "안내문",
        item: "학교",
        roundId: null,
        round: null,
        fileName: "안내.pdf",
      },
    ],
  });
  open();
  const guides = await group("학교 안내문");
  expect(await within(guides).findByText("안내.pdf")).toBeInTheDocument();
  expect(within(guides).queryByText("학교", { exact: true })).toBeNull();
  expect(within(guides).queryByRole("combobox")).toBeNull();
  choose(within(guides).getByLabelText("학교 안내문 파일"), pdf());
  await vi.waitFor(() => expect(callsTo("POST", MATERIALS)).toHaveLength(1));
  expect(callsTo("POST", MATERIALS)[0]?.options.json).toMatchObject({
    kind: "안내문",
    item: "학교",
    roundId: null,
  });
});

test("서버가 거절하면 사유를 보인다", async () => {
  answerUpload();
  on("POST", MATERIALS, () => {
    throw new FakeApiError(400, "VALIDATION_FAILED", "파일이 너무 큽니다.");
  });
  open();
  const first = await group("1학기 중간고사 결과 상담");
  choose(within(first).getByLabelText("1학기 중간고사 결과 상담 파일"), pdf());
  expect(await within(first).findByRole("alert")).toHaveTextContent(
    "파일이 너무 큽니다.",
  );
});

test("지우기는 확인을 거쳐 숨기고 목록을 다시 읽는다", async () => {
  on("DELETE", `${MATERIALS}/m1`, undefined);
  open();
  fireEvent.click(await screen.findByRole("button", { name: "지우기" }));
  expect(callsTo("DELETE", `${MATERIALS}/m1`)).toHaveLength(0);

  on("GET", `${MATERIALS}?studentId=${STUDENT}`, { items: [] });
  fireEvent.click(screen.getByRole("button", { name: "지우기 확인" }));
  await vi.waitFor(() => expect(screen.queryByText("중간고사.pdf")).toBeNull());
  expect(callsTo("DELETE", `${MATERIALS}/m1`)).toHaveLength(1);
});

test("보기 권한이면 내려받기만 있고 올리기와 지우기가 없다", async () => {
  open(false);
  expect(
    await screen.findByRole("button", { name: "내려받기" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "지우기" })).toBeNull();
  expect(screen.queryByLabelText("학교 안내문 파일")).toBeNull();
  expect(screen.queryByRole("button", { name: /회차 항목 만들기/ })).toBeNull();
  expect(screen.queryByRole("group", { name: "옵션 신청" })).toBeNull();
  expect(screen.queryByLabelText("1학기 중간고사 결과 상담 파일")).toBeNull();
});

test("이전 학년도를 고르면 그 학년도의 현황을 읽는다", async () => {
  on("GET", `${SUMMARY}?schoolYear=2025`, summary(2025, {}));
  on("GET", `${SUMMARY}?schoolYear=2026`, summary(2026, made));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "이전 학년도" }));
  expect(await screen.findByText("2025학년도")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "다음 학년도" }));
  expect(await screen.findByText("2026학년도")).toBeInTheDocument();
});

const SUMMARY_ERROR = "자료 현황을 불러오지 못했습니다.";
const failSummary = (url: string) =>
  on("GET", url, () => {
    throw new FakeApiError(500, "ERROR", "실패");
  });

test("요약을 받은 뒤 다시 읽기가 실패해도 학년도 고르기와 자료함이 남는다", async () => {
  on("DELETE", `${MATERIALS}/m1`, {});
  open();
  fireEvent.click(await screen.findByRole("button", { name: "지우기" }));
  failSummary(SUMMARY);
  fireEvent.click(screen.getByRole("button", { name: "지우기 확인" }));

  expect(await screen.findByText(SUMMARY_ERROR)).toBeInTheDocument();
  expect(screen.getByText("2026학년도")).toBeInTheDocument();
  expect(
    screen.getByLabelText("1학기 중간고사 결과 상담 파일"),
  ).toBeInTheDocument();
});

test("다른 학년도를 읽지 못해도 학년도 고르기가 남아 다시 옮길 수 있다", async () => {
  failSummary(`${SUMMARY}?schoolYear=2025`);
  on("GET", `${SUMMARY}?schoolYear=2026`, summary(2026, made));
  open();
  fireEvent.click(await screen.findByRole("button", { name: "이전 학년도" }));

  expect(await screen.findByText(SUMMARY_ERROR)).toBeInTheDocument();
  expect(screen.getByText("2025학년도")).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "학교 안내문" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "다음 학년도" }));
  expect(
    await screen.findByRole("group", { name: "학교 안내문" }),
  ).toBeInTheDocument();
});

test("첫 요약부터 실패하면 오류 한 줄만 보인다", async () => {
  failSummary(SUMMARY);
  open();
  expect(await screen.findByText(SUMMARY_ERROR)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "이전 학년도" })).toBeNull();
});

test("회차 항목 만들기는 고른 학년도에 정기 6개를 만들고 다시 읽는다", async () => {
  const ROUNDS = `${BASE}/students/${STUDENT}/rounds`;
  on("POST", ROUNDS, summary(2026, made));
  open();
  fireEvent.click(
    await screen.findByRole("button", {
      name: "2026학년도 회차 항목 만들기",
    }),
  );
  expect(
    await screen.findByText("회차를 만들었습니다 (이미 있는 회차는 건너뜀)"),
  ).toBeInTheDocument();
  expect(callsTo("POST", ROUNDS)[0]?.options.json).toEqual({
    schoolYear: 2026,
    rounds: [
      { item: "내신결과 상담", round: 1 },
      { item: "내신결과 상담", round: 2 },
      { item: "내신결과 상담", round: 3 },
      { item: "내신결과 상담", round: 4 },
      { item: "연간 성장결과", round: 1 },
      { item: "첨삭 결과", round: 1 },
    ],
  });
  await vi.waitFor(() => expect(callsTo("GET", SUMMARY)).toHaveLength(2));
});

async function answerConfirm(name: string) {
  const dialog = await screen.findByRole("alertdialog");
  fireEvent.click(within(dialog).getByRole("button", { name }));
}

test("옵션 신청 해제는 확인을 취소하면 보내지 않는다", async () => {
  open();
  const options = await group("옵션 신청");
  fireEvent.click(
    within(options).getByRole("button", { name: "수시면접 신청 해제" }),
  );
  expect(await screen.findByRole("alertdialog")).toHaveTextContent("수시면접");
  await answerConfirm("취소");
  await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(callsTo("PUT", `${BASE}/students/${STUDENT}/options`)).toHaveLength(0);
});

test("옵션은 신청 상태에 따라 등록하거나 해제한다", async () => {
  const OPTIONS = `${BASE}/students/${STUDENT}/options`;
  on("PUT", OPTIONS, summary(2026, made));
  open();
  const options = await group("옵션 신청");
  fireEvent.click(
    within(options).getByRole("button", { name: "수시면접 신청 해제" }),
  );
  await answerConfirm("해제");
  await vi.waitFor(() => expect(callsTo("PUT", OPTIONS)).toHaveLength(1));
  expect(callsTo("PUT", OPTIONS)[0]?.options.json).toEqual({
    schoolYear: 2026,
    item: "수시면접",
    status: "해제",
  });

  fireEvent.click(
    within(options).getByRole("button", { name: "미술활동보고서 신청 등록" }),
  );
  await vi.waitFor(() => expect(callsTo("PUT", OPTIONS)).toHaveLength(2));
  expect(callsTo("PUT", OPTIONS)[1]?.options.json).toEqual({
    schoolYear: 2026,
    item: "미술활동보고서",
    status: "등록",
  });
});

async function chooseFirstRound() {
  open();
  const first = await group("1학기 중간고사 결과 상담");
  choose(within(first).getByLabelText("1학기 중간고사 결과 상담 파일"), pdf());
  return first;
}
const resumeButton = () =>
  screen.queryByRole("button", { name: "이어서 올리기" });

test.each([
  ["시간 초과나 연결 끊김", null],
  ["서버 오류", 500],
])(
  "완료 요청이 %s 로 실패하면 같은 본문으로 완료만 이어서 보낸다",
  async (_label, status) => {
    answerUpload();
    on("POST", MATERIALS, () => {
      throw new FakeApiError(status, "ERROR", "응답을 받지 못했어요.");
    });
    const first = await chooseFirstRound();
    const resume = await within(first).findByRole("button", {
      name: "이어서 올리기",
    });
    await vi.waitFor(() => expect(callsTo("GET", SUMMARY)).toHaveLength(2));
    expect(callsTo("GET", `${MATERIALS}?studentId=${STUDENT}`)).toHaveLength(2);

    on("POST", MATERIALS, material);
    fireEvent.click(resume);
    await vi.waitFor(() => expect(resumeButton()).toBeNull());
    expect(within(first).queryByRole("alert")).toBeNull();
    const posts = callsTo("POST", MATERIALS);
    expect(posts).toHaveLength(2);
    expect(posts[1]?.options.json).toEqual(posts[0]?.options.json);
    expect(callsTo("POST", `${MATERIALS}/upload-url`)).toHaveLength(1);
    expect(putSignedUpload).toHaveBeenCalledOnce();
  },
);

test("완료 요청이 거절되면 이어서 올리기 없이 사유를 보인다", async () => {
  answerUpload();
  on("POST", MATERIALS, () => {
    throw new FakeApiError(409, "UPLOAD_EXPIRED", "올린 파일이 만료됐어요.");
  });
  const first = await chooseFirstRound();
  expect(await within(first).findByRole("alert")).toHaveTextContent(
    "올린 파일이 만료됐어요.",
  );
  expect(resumeButton()).toBeNull();
});

test.each([
  [
    "주소 받기",
    () =>
      on("POST", `${MATERIALS}/upload-url`, () => {
        throw new FakeApiError(500, "ERROR", "주소를 받지 못했어요.");
      }),
  ],
  [
    "파일 올리기",
    () =>
      vi.mocked(putSignedUpload).mockRejectedValue(new Error("upload failed")),
  ],
])("%s 에서 실패하면 다시 고르게만 한다", async (_label, fail) => {
  answerUpload();
  fail();
  const first = await chooseFirstRound();
  expect(await within(first).findByRole("alert")).toBeInTheDocument();
  expect(resumeButton()).toBeNull();
  expect(callsTo("POST", MATERIALS)).toHaveLength(0);
});

const sized = (name: string, size: number) =>
  Object.defineProperty(new File(["x"], name), "size", { value: size });
const MiB = 1024 * 1024;

test.each([
  ["1학기 중간고사 결과 상담", "결과.docx", 1, "올릴 수 없는 파일 형식이에요."],
  [
    "1학기 중간고사 결과 상담",
    "결과.pdf",
    50 * MiB + 1,
    "파일이 너무 커요. 50MB까지 올릴 수 있어요.",
  ],
  [
    "학교 안내문",
    "안내.docx",
    20 * MiB + 1,
    "파일이 너무 커요. 20MB까지 올릴 수 있어요.",
  ],
])(
  "%s 에 %s (%i 바이트)를 고르면 서버를 부르지 않고 사유를 보인다",
  async (name, fileName, size, reason) => {
    open();
    const target = await group(name);
    choose(
      within(target).getByLabelText(`${name} 파일`),
      sized(fileName, size),
    );
    expect(await within(target).findByRole("alert")).toHaveTextContent(reason);
    expect(callsTo("POST", `${MATERIALS}/upload-url`)).toHaveLength(0);
  },
);

test.each(["3학년 생기부.pdf", "학교생활기록부.pdf".normalize("NFD")])(
  "생활기록부 이름 %s 를 고르면 서버를 부르지 않고 사유를 보인다",
  async (fileName) => {
    answerUpload();
    open();
    const first = await group("1학기 중간고사 결과 상담");
    choose(
      within(first).getByLabelText("1학기 중간고사 결과 상담 파일"),
      sized(fileName, 1),
    );
    expect(await within(first).findByRole("alert")).toHaveTextContent(
      STUDENT_RECORD_NAME_MESSAGE,
    );
    expect(callsTo("POST", `${MATERIALS}/upload-url`)).toHaveLength(0);
    expect(putSignedUpload).not.toHaveBeenCalled();
  },
);

test("한도와 같은 크기는 올리고 앞의 사유는 사라진다", async () => {
  answerUpload();
  open();
  const first = await group("1학기 중간고사 결과 상담");
  const input = within(first).getByLabelText("1학기 중간고사 결과 상담 파일");
  choose(input, sized("결과.docx", 1));
  await within(first).findByRole("alert");
  choose(input, sized("결과.pdf", 50 * MiB));
  await vi.waitFor(() => expect(callsTo("POST", MATERIALS)).toHaveLength(1));
  expect(within(first).queryByRole("alert")).toBeNull();
});

test("지우기가 실패해도 요약과 목록을 다시 읽는다", async () => {
  on("DELETE", `${MATERIALS}/m1`, () => {
    throw new FakeApiError(404, "NOT_FOUND", "자료를 찾을 수 없어요.");
  });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "지우기" }));
  on("GET", `${MATERIALS}?studentId=${STUDENT}`, { items: [] });
  fireEvent.click(screen.getByRole("button", { name: "지우기 확인" }));

  await vi.waitFor(() => expect(screen.queryByText("중간고사.pdf")).toBeNull());
  expect(callsTo("GET", SUMMARY)).toHaveLength(2);
});
