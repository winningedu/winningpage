// 마이페이지 위쪽 반 입력 안내(사 #109). 올해 학적에 반이 없는 스쿨멘토 학생에게만 보인다.

import "@testing-library/jest-dom/vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SelfAssignPrompt from "@/components/enrollment/SelfAssignPrompt";
import { renderWithQuery, stubApi } from "@/components/enrollment/testUtils";
import { useMyEnrollment } from "@/components/enrollment/useMyEnrollment";

const state = vi.hoisted(() => ({ studentEnrollment: true }));

const ME = "GET /api/enrollment/me";
const SELF_ASSIGN = "POST /api/enrollment/self-assign";

vi.mock("@/config/site", () => ({
  site: {
    features: {
      get studentEnrollment() {
        return state.studentEnrollment;
      },
    },
  },
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "t", user: { id: "student-1" } } },
      }),
    },
  },
}));

// MyPage 가 학적을 한 번 읽어 내려 주는 모양을 흉내 낸다.
function Harness() {
  return <SelfAssignPrompt {...useMyEnrollment()} />;
}

const meBody = (className: string | null, number: number | null) => ({
  orgType: "학교",
  isCatchAll: false,
  isPremium: false,
  enrollment: {
    schoolYear: 2026,
    grade: "고3",
    groupName: null,
    className,
    number,
  },
  pending: null,
});

beforeEach(() => {
  state.studentEnrollment = true;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SelfAssignPrompt", () => {
  it("반이 없으면 입력 안내와 학년이 채워진 폼을 보인다", async () => {
    stubApi({ [ME]: { body: meBody(null, null) } });
    renderWithQuery(<Harness />);

    expect(
      await screen.findByText("새 학년의 반과 번호를 입력해 주세요."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("학년")).toHaveValue("고3");
    expect(
      screen.getByText("입력하지 않으면 선생님 화면에는 미배정으로 보여요."),
    ).toBeInTheDocument();
  });

  it("입력을 마치면 다시 불러와 안내가 사라진다", async () => {
    stubApi({
      [ME]: [{ body: meBody(null, null) }, { body: meBody("5", 12) }],
      [SELF_ASSIGN]: {
        body: { enrollmentId: "e-1", classId: "c-1", version: 1 },
      },
    });
    renderWithQuery(<Harness />);
    await screen.findByText("새 학년의 반과 번호를 입력해 주세요.");

    fireEvent.change(screen.getByLabelText("반"), { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("번호"), {
      target: { value: "12" },
    });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    await waitFor(() =>
      expect(
        screen.queryByText("새 학년의 반과 번호를 입력해 주세요."),
      ).not.toBeInTheDocument(),
    );
  });

  it("반이 이미 있으면 아무것도 그리지 않는다", async () => {
    const calls = stubApi({ [ME]: { body: meBody("5", 12) } });
    const { container } = renderWithQuery(<Harness />);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container).toBeEmptyDOMElement();
  });

  it("기타 소속 학생에게는 반이 비어 있어도 숨긴다(결정 98.9)", async () => {
    const calls = stubApi({
      [ME]: { body: { ...meBody(null, null), isCatchAll: true } },
    });
    const { container } = renderWithQuery(<Harness />);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container).toBeEmptyDOMElement();
  });

  it("프리미엄 회원에게는 반이 비어 있어도 숨긴다", async () => {
    const calls = stubApi({
      [ME]: { body: { ...meBody(null, null), isPremium: true } },
    });
    const { container } = renderWithQuery(<Harness />);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container).toBeEmptyDOMElement();
  });

  it("학적 기능이 꺼진 사이트(위닝)는 조회도 하지 않는다", () => {
    state.studentEnrollment = false;
    const calls = stubApi({ [ME]: { body: meBody(null, null) } });
    const { container } = renderWithQuery(<Harness />);

    expect(calls).toEqual([]);
    expect(container).toBeEmptyDOMElement();
  });
});
