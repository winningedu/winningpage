// 온라인문의 관리 상세. 표시, 답변과 알림 결과 토스트, 도입 문의 상태와 담당자, 메모, 미게시, 가리기, 충돌, 첨부, 읽기 전용.

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

vi.mock(
  "@/lib/http/client",
  async () => (await import("@/pages/admin/shared/fakeApi")).clientMock,
);

import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { toast } from "@/components/ui/toast";
import {
  ADMIN1,
  ATT1,
  ID1,
  ID2,
  introDetail,
  PATH,
  renderQna,
  usageDetail,
} from "@/pages/admin/qna/testKit";
import {
  callsTo,
  FakeApiError,
  on,
  resetApi,
} from "@/pages/admin/shared/fakeApi";

const POST1 = `admin/qna/posts/${ID1}`;
const POST2 = `admin/qna/posts/${ID2}`;
const VERSION = usageDetail.updatedAt;
const NEXT = "2026-12-01 00:00:00.5+00";

const toastTitle = () =>
  document.querySelector('[data-slot="toast-title"]')?.textContent;

beforeEach(() => {
  resetApi();
  on("GET", POST1, usageDetail);
  on("GET", POST2, introDetail);
  on("GET", "admin/qna/assignees", {
    items: [{ id: ADMIN1, name: "박담당" }],
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  toast.close();
  vi.restoreAllMocks();
});

test("상세는 전체 이름과 소속, 비밀글 본문, 첨부(뺀 첨부 표시)를 보이고 이용 문의 상태는 읽기 전용이다", async () => {
  renderQna(`${PATH}/${ID1}`);

  expect(await screen.findByText("김민준 (위닝고등학교)")).toBeInTheDocument();
  expect(screen.getByText(/연락처 010-1234-5678/)).toHaveClass(
    "whitespace-pre-wrap",
  );
  expect(screen.getByText("비밀글")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "영수증.pdf" }),
  ).toBeInTheDocument();
  expect(screen.getByText("(작성자가 뺀 첨부)")).toBeInTheDocument();
  expect(screen.getByText("답변대기")).toBeInTheDocument();
  expect(screen.queryByRole("combobox", { name: "상태" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "담당자" })).toBeNull();
});

test.each([
  ["sent", "답변을 등록했어요. 작성자에게 알림톡을 보내요."],
  ["failed", "답변을 등록했어요. 알림톡은 보내지 못했어요."],
  [
    "no_phone",
    "답변을 등록했어요. 작성자 휴대폰 번호가 없어 알림톡은 보내지 않았어요.",
  ],
  [
    "no_profile",
    "답변을 등록했어요. 받을 정보가 없어 알림톡은 보내지 못했어요.",
  ],
  [
    "no_time_zone",
    "답변을 등록했어요. 받을 정보가 없어 알림톡은 보내지 못했어요.",
  ],
])(
  "답변 등록은 받은 updatedAt 과 함께 보내고 알림 결과 %s 를 알린다",
  async (notice, message) => {
    on("POST", `${POST1}/answer`, { updatedAt: NEXT, notice });
    renderQna(`${PATH}/${ID1}`);

    fireEvent.change(
      await screen.findByPlaceholderText("답변을 입력해 주세요"),
      {
        target: { value: "영수증을 다시 보냈어요." },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "답변 등록" }));

    await waitFor(() => expect(toastTitle()).toBe(message));
    expect(callsTo("POST", `${POST1}/answer`)[0]?.options.json).toEqual({
      updatedAt: VERSION,
      body: "영수증을 다시 보냈어요.",
    });
    await waitFor(() => expect(callsTo("GET", POST1).length).toBe(2));
  },
);

test("답변이 있으면 답변을 보이고 답변 입력 칸은 없다", async () => {
  on("GET", POST1, {
    ...usageDetail,
    status: "answered",
    answer: {
      body: "다시 보냈어요.",
      answeredAt: "2026-11-30T05:00:00Z",
      answeredByName: "관리자",
    },
  });
  renderQna(`${PATH}/${ID1}`);

  expect(await screen.findByText("다시 보냈어요.")).toBeInTheDocument();
  expect(screen.queryByPlaceholderText("답변을 입력해 주세요")).toBeNull();
  expect(screen.getByText("답변완료")).toBeInTheDocument();
  expect(
    screen.getByText(`${formatDateTimeDotted("2026-11-30T05:00:00Z")} 관리자`),
  ).toBeInTheDocument();
  expect(
    screen.getByText(formatDateTimeDotted(usageDetail.createdAt)),
  ).toBeInTheDocument();
});

test("도입 문의는 상태와 담당자를 고를 수 있다", async () => {
  on("PATCH", `${POST2}/status`, { updatedAt: NEXT });
  on("PATCH", `${POST2}/assignee`, { updatedAt: NEXT });
  renderQna(`${PATH}/${ID2}`);

  fireEvent.change(await screen.findByRole("combobox", { name: "상태" }), {
    target: { value: "consulting" },
  });
  await waitFor(() => expect(toastTitle()).toBe("상태를 바꿨어요."));
  expect(callsTo("PATCH", `${POST2}/status`)[0]?.options.json).toEqual({
    updatedAt: VERSION,
    status: "consulting",
  });

  const assignee = await screen.findByRole("combobox", { name: "담당자" });
  await screen.findByRole("option", { name: "박담당" });
  fireEvent.change(assignee, { target: { value: ADMIN1 } });
  await waitFor(() =>
    expect(callsTo("PATCH", `${POST2}/assignee`)[0]?.options.json).toEqual({
      updatedAt: VERSION,
      assigneeId: ADMIN1,
    }),
  );
});

test("메모를 저장하고, 비우면 null 로 보낸다", async () => {
  on("PATCH", `${POST1}/memo`, { updatedAt: NEXT });
  renderQna(`${PATH}/${ID1}`);

  const memo = await screen.findByPlaceholderText(
    "관리자 메모 (작성자에게 보이지 않아요)",
  );
  fireEvent.change(memo, { target: { value: "  " } });
  fireEvent.click(screen.getByRole("button", { name: "메모 저장" }));

  await waitFor(() => expect(toastTitle()).toBe("메모를 저장했어요."));
  expect(callsTo("PATCH", `${POST1}/memo`)[0]?.options.json).toEqual({
    updatedAt: VERSION,
    memo: null,
  });
});

test("미게시는 상태 옆 문의 정보 칸에 있고, 먼저 확인을 묻고, 취소하면 보내지 않고 확인하면 보낸다", async () => {
  on("POST", `${POST1}/hide`, { updatedAt: NEXT });
  renderQna(`${PATH}/${ID1}`);

  const button = await screen.findByRole("button", { name: "미게시" });
  expect(
    button.compareDocumentPosition(screen.getByText("질문")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  fireEvent.click(button);
  expect(
    await screen.findByText("이 글을 미게시로 바꿀까요?"),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "미게시하면 공개 게시판에서 사라지고 작성자 본인에게만 보여요. 다시 게시로 되돌릴 수 있고, 누가 언제 바꿨는지 기록해요.",
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  await waitFor(() =>
    expect(screen.queryByText("이 글을 미게시로 바꿀까요?")).toBeNull(),
  );
  expect(callsTo("POST", `${POST1}/hide`)).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "미게시" }));
  fireEvent.click(await screen.findByRole("button", { name: "미게시하기" }));
  await waitFor(() => expect(toastTitle()).toBe("미게시로 바꿨어요."));
  expect(callsTo("POST", `${POST1}/hide`)).toHaveLength(1);
  expect(callsTo("POST", `${POST1}/hide`)[0]?.options.json).toEqual({
    updatedAt: VERSION,
  });
});

test("미게시 글은 다시 게시 버튼과 미게시 표시를 보이고, 다시 게시는 확인 뒤 보낸다", async () => {
  on("GET", POST2, { ...introDetail, hiddenAt: "2026-11-30T00:00:00Z" });
  on("POST", `${POST2}/unhide`, { updatedAt: NEXT });
  renderQna(`${PATH}/${ID2}`);

  expect(await screen.findByText("미게시")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "미게시" })).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "다시 게시" }));
  expect(
    await screen.findByText("이 글을 다시 게시할까요?"),
  ).toBeInTheDocument();
  expect(
    screen.getByText("다시 게시하면 공개 목록에 다시 보여요."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  await waitFor(() =>
    expect(screen.queryByText("이 글을 다시 게시할까요?")).toBeNull(),
  );
  expect(callsTo("POST", `${POST2}/unhide`)).toHaveLength(0);

  fireEvent.click(screen.getByRole("button", { name: "다시 게시" }));
  fireEvent.click(await screen.findByRole("button", { name: "게시하기" }));
  await waitFor(() => expect(toastTitle()).toBe("다시 게시했어요."));
  expect(callsTo("POST", `${POST2}/unhide`)).toHaveLength(1);
});

test("개인정보 가리기는 고친 제목과 본문을 보내고, 가리기 전 원문을 보인다", async () => {
  on("POST", `${POST1}/redact`, { updatedAt: NEXT });
  renderQna(`${PATH}/${ID1}`);

  fireEvent.click(
    await screen.findByRole("button", { name: "개인정보 가리기" }),
  );
  expect(
    screen.getByText(
      "본문의 연락처 같은 개인정보를 가려서 다시 올려요. 원문은 기록으로만 남아요.",
    ),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByRole("textbox", { name: "가린 본문" }), {
    target: { value: "영수증을 다시 받고 싶어요.\n연락처 ***" },
  });
  fireEvent.click(screen.getByRole("button", { name: "가린 내용 저장" }));
  fireEvent.click(await screen.findByRole("button", { name: "바꾸기" }));

  await waitFor(() => expect(toastTitle()).toBe("개인정보를 가렸어요."));
  expect(callsTo("POST", `${POST1}/redact`)[0]?.options.json).toEqual({
    updatedAt: VERSION,
    title: usageDetail.title,
    body: "영수증을 다시 받고 싶어요.\n연락처 ***",
  });
  cleanup();

  on("GET", POST1, {
    ...usageDetail,
    redactedAt: "2026-11-30T00:00:00Z",
    original: { title: "원래 제목", body: "원래 본문 010-1234-5678" },
  });
  renderQna(`${PATH}/${ID1}`);
  expect(
    await screen.findByText("원래 본문 010-1234-5678"),
  ).toBeInTheDocument();
});

test("가린 내용 저장은 먼저 확인을 묻고, 취소하면 보내지 않는다", async () => {
  on("POST", `${POST1}/redact`, { updatedAt: NEXT });
  renderQna(`${PATH}/${ID1}`);

  fireEvent.click(
    await screen.findByRole("button", { name: "개인정보 가리기" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "가린 내용 저장" }));
  expect(
    await screen.findByText("가린 내용으로 바꿀까요?"),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "공개 화면에는 가린 제목과 본문만 보이고, 원문은 관리자만 볼 수 있어요. 가린 뒤에는 작성자가 글을 수정할 수 없어요.",
    ),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "취소" }));
  await waitFor(() =>
    expect(screen.queryByText("가린 내용으로 바꿀까요?")).toBeNull(),
  );
  expect(callsTo("POST", `${POST1}/redact`)).toHaveLength(0);
});

test("다른 관리자가 먼저 바꿨으면(409) 알리고 다시 불러온다", async () => {
  on("POST", `${POST1}/hide`, () => {
    throw new FakeApiError(409, "qna_post_stale");
  });
  renderQna(`${PATH}/${ID1}`);

  fireEvent.click(await screen.findByRole("button", { name: "미게시" }));
  fireEvent.click(await screen.findByRole("button", { name: "미게시하기" }));

  await waitFor(() =>
    expect(toastTitle()).toBe(
      "다른 관리자가 먼저 바꿨어요. 최신 내용을 다시 불러왔어요.",
    ),
  );
  await waitFor(() => expect(callsTo("GET", POST1).length).toBe(2));
});

test("첨부를 누르면 그때 서명 URL 을 받아 새 창으로 연다", async () => {
  on("GET", `${POST1}/attachments/${ATT1}`, { url: "https://files/x" });
  const open = vi.spyOn(window, "open").mockImplementation(() => null);
  renderQna(`${PATH}/${ID1}`);

  fireEvent.click(await screen.findByRole("button", { name: "영수증.pdf" }));

  await waitFor(() =>
    expect(open).toHaveBeenCalledWith(
      "https://files/x",
      "_blank",
      "noopener,noreferrer",
    ),
  );
});

test("삭제된 글은 삭제 표시가 있고 답변 입력 칸이 없다", async () => {
  on("GET", POST1, { ...usageDetail, deletedAt: "2026-11-30T00:00:00Z" });
  renderQna(`${PATH}/${ID1}`);

  expect(
    await screen.findByText("작성자가 삭제한 글이에요."),
  ).toBeInTheDocument();
  expect(screen.queryByPlaceholderText("답변을 입력해 주세요")).toBeNull();
});

test("읽기 권한만 있으면 바꾸는 버튼이 없다", async () => {
  renderQna(`${PATH}/${ID2}`, false);

  expect(
    await screen.findByText("이수희", { exact: false }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "답변 등록" })).toBeNull();
  expect(screen.queryByRole("button", { name: "미게시" })).toBeNull();
  expect(screen.queryByRole("button", { name: "개인정보 가리기" })).toBeNull();
  expect(screen.queryByRole("button", { name: "메모 저장" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "상태" })).toBeNull();
  expect(screen.queryByRole("combobox", { name: "담당자" })).toBeNull();
  expect(screen.getByText("접수")).toBeInTheDocument();
});

test("없는 글이면 안내와 목록 버튼을 보인다", async () => {
  on("GET", POST1, () => {
    throw new FakeApiError(404, "not_found");
  });
  const { router } = renderQna(`${PATH}/${ID1}?kind=usage`);

  expect(await screen.findByText("문의를 찾을 수 없어요.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(PATH));
  expect(router.state.location.search).toBe("?kind=usage");
});
