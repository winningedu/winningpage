// 회원 상세 발송 이력의 프리미엄 발송 이름과 재발송(ADM-013).

import "@testing-library/jest-dom/vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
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

vi.mock("@/pages/admin/shared/AdminEngine", () => ({
  AdminTable: ({
    rows,
    onEdit,
  }: {
    rows: { id: string; name: string }[];
    onEdit: (row: unknown) => void;
  }) => (
    <div>
      {rows.map((row) => (
        <button key={row.id} type="button" onClick={() => onEdit(row)}>
          {`열기 ${row.name}`}
        </button>
      ))}
    </div>
  ),
}));

import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import { renderMembers, routeApi } from "@/pages/admin/members/testHelpers";

const KIM = {
  id: "p-student",
  name: "김학생",
  member_type: "student",
  created_at: "2026-01-01T00:00:00Z",
};

const log = (
  id: number,
  template_key: string,
  status = "failed",
  can_resend = status === "failed",
) => ({
  id,
  template_key,
  channel: "알림톡",
  subject: null,
  message: `본문 ${id}`,
  status,
  provider_message: null,
  can_resend,
  sent_at: "2026-12-20T00:00:00Z",
});
const HISTORY = [log(1, "premiumReport")];

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-student": KIM,
    "admin/members/p-student/messages": { items: HISTORY },
  });
});

afterEach(() => {
  toast.close();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

test.each([
  ["premiumDesignated", "프리미엄 회원 지정"],
  ["premiumEnding", "프리미엄 이용 종료 예정"],
  ["premiumGuide", "프리미엄 학교 안내문 등록"],
  ["premiumReport", "프리미엄 리포트 자료 등록"],
  ["premiumConsult", "프리미엄 상담 요청"],
  ["premiumConsultantChanged", "프리미엄 담당 컨설턴트 변경"],
])("%s 발송은 %s 로 보인다", async (key, label) => {
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-student": KIM,
    "admin/members/p-student/messages": { items: [log(1, key, "sent")] },
  });
  renderMembers("/admin/members/p-student/msg");
  expect(await screen.findByRole("cell", { name: label })).toBeInTheDocument();
});

const URL = "/admin/members/p-student/msg";
const resendButtons = () => screen.queryAllByRole("button", { name: /재발송/ });
const historyCalls = () =>
  http.get.mock.calls.filter(
    (call) => call[0] === "admin/members/p-student/messages",
  );

test("서버가 다시 보낼 수 있다고 한 행에만 재발송 버튼이 있다", async () => {
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-student": KIM,
    "admin/members/p-student/messages": {
      items: [
        log(1, "premiumReport"),
        log(2, "premiumReport", "failed", false),
        log(3, "manualMessage", "failed", false),
      ],
    },
  });
  renderMembers(URL);
  await screen.findByText("본문 1");
  expect(resendButtons()).toHaveLength(1);
});

test("수정 권한이 없으면 재발송 버튼이 없다", async () => {
  renderMembers(URL, false);
  await screen.findByText("본문 1");
  expect(resendButtons()).toHaveLength(0);
});

test("재발송하는 동안 두 번 눌리지 않고, 끝나면 이력을 다시 읽는다", async () => {
  let finish: () => void = () => {};
  http.post.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  renderMembers(URL);
  const button = await screen.findByRole("button", { name: "재발송" });
  fireEvent.click(button);
  const pending = await screen.findByRole("button", {
    name: "재발송 중...",
  });
  expect(pending).toBeDisabled();
  fireEvent.click(pending);
  expect(http.post.mock.calls).toEqual([
    ["admin/members/p-student/messages/1/resend"],
  ]);
  expect(historyCalls()).toHaveLength(1);
  finish();
  await waitFor(() => expect(historyCalls()).toHaveLength(2));
});

test("화면이 버튼을 잠그기 전에 연달아 눌러도 한 번만 보낸다", async () => {
  http.post.mockReturnValue(new Promise<void>(() => {}));
  renderMembers(URL);
  const button = await screen.findByRole("button", { name: "재발송" });
  act(() => {
    button.click();
    button.click();
  });
  await screen.findByRole("button", { name: "재발송 중..." });
  expect(http.post).toHaveBeenCalledTimes(1);
});

test("재발송이 실패하면 서버가 쓴 이유를 보이고 이력을 다시 읽는다", async () => {
  http.post.mockRejectedValue(
    new ApiError({
      status: 409,
      code: "CONFLICT",
      detail: "지금은 다시 보낼 수 없는 알림이에요.",
    }),
  );
  renderMembers(URL);
  fireEvent.click(await screen.findByRole("button", { name: "재발송" }));
  await waitFor(() =>
    expect(
      document.querySelector('[data-slot="toast-description"]'),
    ).toHaveTextContent("지금은 다시 보낼 수 없는 알림이에요."),
  );
  await waitFor(() => expect(historyCalls()).toHaveLength(2));
});

test("갔을 수 있는 실패는 표시하고 확인을 받은 뒤에만 다시 보낸다", async () => {
  http.post.mockResolvedValue(undefined);
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-student": KIM,
    "admin/members/p-student/messages": {
      items: [{ ...log(1, "premiumReport"), maybe_delivered: true }],
    },
  });
  renderMembers(URL);

  fireEvent.click(await screen.findByRole("button", { name: "재발송" }));
  expect(screen.getByText("갔을 수 있음")).toBeInTheDocument();
  fireEvent.click(await screen.findByRole("button", { name: "취소" }));
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(http.post).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "재발송" }));
  fireEvent.click(await screen.findByRole("button", { name: "다시 보내기" }));
  await waitFor(() => expect(http.post).toHaveBeenCalledTimes(1));
});
