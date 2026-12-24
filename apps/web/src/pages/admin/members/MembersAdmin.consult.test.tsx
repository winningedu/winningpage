// 회원 상세 상담 탭: 수기 상담 기록 등록과 목록. 위닝과 스쿨멘토는 유형 선택지가 다르다(스쿨멘토는 콜멘토 상담 없음).

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const siteMock = vi.hoisted(() => ({
  site: {
    key: "winning",
    features: { studentEnrollment: true, callmentor: true },
  },
}));

vi.mock("@/config/site", () => siteMock);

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
  AdminTable: () => null,
}));

import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { localDateTimeIn } from "@winning/core/time/localDateTime.js";
import { browserTimeZone } from "@winning/core/time/zone.js";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import { renderMembers, routeApi } from "@/pages/admin/members/testHelpers";

const MENTOR = "7d3e4c5d-6f70-4182-8c9d-1e2f3a4b5c6d";
const KIM = {
  id: "p-kim",
  name: "김학생",
  member_type: "student",
  created_at: "2026-01-01T00:00:00Z",
  is_active: true,
};
const ITEMS = [
  {
    id: "c-2",
    kind: "callmentor",
    status: "scheduled",
    consultedAt: "2026-12-10T05:30:00.000Z",
    content: "예정 상담\n둘째 줄",
    counselorName: "정하윤 멘토",
  },
  {
    id: "c-1",
    kind: "visit",
    status: "done",
    consultedAt: "2026-11-01T01:00:00.000Z",
    content: "첫 상담",
    counselorName: "탈퇴한 상담자",
  },
];
const CONSULTS = "admin/members/p-kim/consults";
const COUNSELORS = "admin/members/p-kim/consult-counselors";

function serve(overrides: Record<string, unknown> = {}) {
  routeApi(http.get, {
    "admin/members": { items: [KIM] },
    "admin/members/p-kim": KIM,
    "admin/members/p-kim/orders": { items: [] },
    "admin/members/p-kim/refunds": { items: [] },
    "admin/tenant-options": { items: [] },
    [CONSULTS]: { items: ITEMS },
    [COUNSELORS]: { items: [{ id: MENTOR, name: "정하윤" }] },
    ...overrides,
  });
}

const SAVED = {
  id: "c-3",
  kind: "visit",
  status: "done",
  consultedAt: "2026-12-04T03:05:00.000Z",
  content: "새 상담",
  counselorName: "운영팀",
};

beforeEach(() => {
  siteMock.site.key = "winning";
  siteMock.site.features.callmentor = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  serve();
  http.post.mockReturnValue({ json: async () => SAVED });
});

afterEach(() => {
  toast.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

const consultCalls = () =>
  http.get.mock.calls.filter((call) => call[0] === CONSULTS);
const openForm = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "+ 상담 등록" }));
  await screen.findByRole("option", { name: "정하윤 멘토" });
};
const contentBox = () => screen.getByRole("textbox", { name: "상담 내용" });
const typeContent = (value: string) =>
  fireEvent.change(contentBox(), { target: { value } });
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "등록" }));
const sentBody = () =>
  (
    http.post.mock.calls[0]?.[1] as
      | { json: Record<string, unknown> }
      | undefined
  )?.json ?? {};
const toastText = () =>
  [
    document.querySelector('[data-slot="toast-title"]')?.textContent,
    document.querySelector('[data-slot="toast-description"]')?.textContent,
  ].join(" ");

describe("목록", () => {
  test("제목과 설명을 보이고 기록을 받은 순서대로 배지, 일시, 내용, 상담자와 함께 보인다", async () => {
    renderMembers("/admin/members/p-kim/consult");

    expect(
      await screen.findByRole("heading", { name: "상담 이력" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("전화, 방문, 온라인 상담 내용을 기록하고 조회합니다."),
    ).toBeInTheDocument();
    const cards = await screen.findAllByRole("listitem");
    expect(cards).toHaveLength(2);
    const [first, second] = cards as [HTMLElement, HTMLElement];
    expect(within(first).getByText("콜멘토 상담")).toBeInTheDocument();
    expect(within(first).getByText("예정")).toHaveAttribute(
      "data-status",
      "scheduled",
    );
    expect(
      within(first).getByText(
        formatDateTimeDotted(ITEMS[0]?.consultedAt ?? ""),
      ),
    ).toBeInTheDocument();
    expect(within(first).getByText(/예정 상담/)).toHaveClass(
      "whitespace-pre-wrap",
      "break-words",
    );
    expect(within(first).getByText("상담자: 정하윤 멘토")).toBeInTheDocument();
    expect(within(second).getByText("방문상담")).toBeInTheDocument();
    expect(within(second).getByText("완료")).toHaveAttribute(
      "data-status",
      "done",
    );
    expect(
      within(second).getByText("상담자: 탈퇴한 상담자"),
    ).toBeInTheDocument();
  });

  test("예정은 강조, 완료는 회색 배지다", async () => {
    renderMembers("/admin/members/p-kim/consult");

    expect(await screen.findByText("예정")).toHaveClass("bg-primary");
    expect(screen.getByText("완료")).toHaveClass("bg-secondary");
  });

  test("기록이 없으면 안내를 보인다", async () => {
    serve({ [CONSULTS]: { items: [] } });
    renderMembers("/admin/members/p-kim/consult");

    expect(
      await screen.findByText("등록된 상담이 없습니다."),
    ).toBeInTheDocument();
  });

  test("상담자 후보는 폼을 열 때만 읽는다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await screen.findAllByRole("listitem");

    expect(http.get.mock.calls.some((c) => c[0] === COUNSELORS)).toBe(false);
    await openForm();
    expect(http.get.mock.calls.some((c) => c[0] === COUNSELORS)).toBe(true);
  });
});

describe("등록 폼", () => {
  test("열기와 취소: 취소하면 폼이 닫힌다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await openForm();

    expect(contentBox()).toHaveAttribute(
      "placeholder",
      "상담 내용을 입력하세요.",
    );
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByRole("textbox", { name: "상담 내용" })).toBeNull();
  });

  test("위닝은 유형 4개이고 기본은 콜멘토 상담이다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await openForm();

    const kind = screen.getByRole("combobox", { name: "상담 유형" });
    expect(
      within(kind)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["콜멘토 상담", "방문상담", "온라인상담", "학부모 상담"]);
    expect(kind).toHaveValue("callmentor");
  });

  test("스쿨멘토는 콜멘토 상담이 없고 기본 방문상담을 보낸다", async () => {
    siteMock.site.key = "schoolmentor";
    siteMock.site.features.callmentor = false;
    renderMembers("/admin/members/p-kim/consult");
    await openForm();

    const kind = screen.getByRole("combobox", { name: "상담 유형" });
    expect(
      within(kind)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["방문상담", "온라인상담", "학부모 상담"]);
    typeContent("상담");
    submit();

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(sentBody().kind).toBe("visit");
  });

  test("상담자는 운영팀과 멘토이고 기본 운영팀이면 counselorId 는 null 이다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await openForm();

    const counselor = screen.getByRole("combobox", { name: "상담자" });
    expect(
      within(counselor)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["운영팀", "정하윤 멘토"]);
    typeContent(" 새 상담 ");
    submit();

    await waitFor(() =>
      expect(http.post).toHaveBeenCalledWith(CONSULTS, {
        json: expect.objectContaining({
          kind: "callmentor",
          counselorId: null,
          status: "done",
          content: "새 상담",
        }),
      }),
    );
  });

  test("멘토와 예정을 고르면 그 id 와 scheduled 를 보낸다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await openForm();

    fireEvent.change(screen.getByRole("combobox", { name: "상담자" }), {
      target: { value: MENTOR },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "상태" }), {
      target: { value: "scheduled" },
    });
    typeContent("예정 상담");
    submit();

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(sentBody()).toMatchObject({
      counselorId: MENTOR,
      status: "scheduled",
    });
  });

  test("일시는 열 때 지금으로 채우고 보낼 때 ISO Z 로 바꾼다", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-04T03:05:00.000Z"),
    });
    renderMembers("/admin/members/p-kim/consult");
    await openForm();

    const when = screen.getByLabelText("상담 일시");
    expect(when).toHaveValue(
      localDateTimeIn("2026-12-04T03:05:00.000Z", browserTimeZone()),
    );
    typeContent("상담");
    submit();

    await waitFor(() => expect(http.post).toHaveBeenCalled());
    expect(sentBody().consultedAt).toBe("2026-12-04T03:05:00.000Z");
  });

  test("등록하면 폼을 닫고 비운 뒤 목록을 다시 읽고, 다시 열면 일시가 그때의 지금이다", async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-12-04T03:05:00.000Z"),
    });
    renderMembers("/admin/members/p-kim/consult");
    await openForm();
    await waitFor(() => expect(consultCalls()).toHaveLength(1));
    typeContent("상담");
    submit();

    await waitFor(() => expect(toastText()).toContain("상담을 등록했습니다."));
    expect(screen.queryByRole("textbox", { name: "상담 내용" })).toBeNull();
    await waitFor(() => expect(consultCalls()).toHaveLength(2));

    vi.setSystemTime(new Date("2026-12-04T07:40:00.000Z"));
    await openForm();
    expect(contentBox()).toHaveValue("");
    expect(screen.getByLabelText("상담 일시")).toHaveValue(
      localDateTimeIn("2026-12-04T07:40:00.000Z", browserTimeZone()),
    );
  });

  test("내용이 비면 보내지 않고 안내한다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await openForm();
    typeContent("   ");
    submit();

    expect(
      await screen.findByText("상담 내용을 입력해주세요."),
    ).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();
  });

  test("일시가 비면 보내지 않는다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await openForm();
    fireEvent.change(screen.getByLabelText("상담 일시"), {
      target: { value: "" },
    });
    typeContent("상담");
    submit();

    expect(
      await screen.findByText("상담 일시를 입력해주세요."),
    ).toBeInTheDocument();
    expect(http.post).not.toHaveBeenCalled();
  });

  test("보내는 동안 버튼이 잠긴다", async () => {
    http.post.mockReturnValue({ json: () => new Promise(() => {}) });
    renderMembers("/admin/members/p-kim/consult");
    await openForm();
    typeContent("상담");
    submit();

    expect(
      await screen.findByRole("button", { name: "등록 중..." }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "등록 중..." }));
    expect(http.post).toHaveBeenCalledTimes(1);
  });

  test("실패하면 서버 안내를 보이고 폼과 입력을 그대로 둔다", async () => {
    http.post.mockReturnValue({
      json: async () => {
        throw new ApiError({
          status: 400,
          code: "COUNSELOR_INVALID",
          detail: "상담자를 다시 선택해 주세요.",
        });
      },
    });
    renderMembers("/admin/members/p-kim/consult");
    await openForm();
    typeContent("상담");
    submit();

    await waitFor(() =>
      expect(toastText()).toContain("상담자를 다시 선택해 주세요."),
    );
    expect(contentBox()).toHaveValue("상담");
  });

  test("상담자 후보를 못 읽으면 안내를 보이고 등록을 막는다", async () => {
    serve({ [COUNSELORS]: new Error("boom") });
    renderMembers("/admin/members/p-kim/consult");
    fireEvent.click(await screen.findByRole("button", { name: "+ 상담 등록" }));

    expect(
      await screen.findByText("상담자 목록을 불러오지 못했습니다."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "등록" })).toBeDisabled();
  });

  test("탭을 오가도 입력이 남는다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await openForm();
    typeContent("쓰던 내용");

    fireEvent.click(screen.getByRole("tab", { name: "결제내역" }));
    await screen.findByText("결제 내역이 없습니다.");
    fireEvent.click(screen.getByRole("tab", { name: "상담" }));

    expect(
      await screen.findByRole("textbox", { name: "상담 내용" }),
    ).toHaveValue("쓰던 내용");
  });

  test("빈 폼을 열고 나가면 묻지 않고, 내용이 있으면 묻는다", async () => {
    const { router } = renderMembers("/admin/members/p-kim/consult");
    await openForm();
    fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
    await waitFor(() =>
      expect(router.state.location.pathname).toBe("/admin/members"),
    );

    await router.navigate("/admin/members/p-kim/consult");
    await openForm();
    typeContent("쓰던 내용");
    fireEvent.click(screen.getByRole("button", { name: "목록으로" }));
    expect(
      await screen.findByText("저장하지 않은 변경이 있어요"),
    ).toBeInTheDocument();
  });

  test("휴대폰 폭: 선택 칸은 좁은 화면에서 한 줄에 하나, 버튼은 최소 높이가 있다", async () => {
    renderMembers("/admin/members/p-kim/consult");
    await openForm();

    const grid = screen
      .getByRole("combobox", { name: "상담 유형" })
      .closest("[data-consult-fields]");
    expect(grid).toHaveClass("grid-cols-1", "sm:grid-cols-3");
    for (const name of ["등록", "취소"]) {
      expect(screen.getByRole("button", { name })).toHaveClass("min-h-11");
    }
  });
});

describe("쓸 수 없는 경우", () => {
  test("수정 권한이 없으면 등록 버튼이 없고 목록은 보인다", async () => {
    renderMembers("/admin/members/p-kim/consult", false);

    expect(await screen.findAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "+ 상담 등록" })).toBeNull();
  });

  test("익명화된 회원은 등록 버튼 대신 안내를 보이고 목록은 보인다", async () => {
    serve({ "admin/members/p-kim": { ...KIM, is_active: false } });
    renderMembers("/admin/members/p-kim/consult");

    expect(
      await screen.findByText("탈퇴한 회원이라 상담을 등록할 수 없습니다."),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "+ 상담 등록" })).toBeNull();
  });
});
