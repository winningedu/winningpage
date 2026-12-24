// 사 #40: 스쿨멘토는 서비스 화면에서 채워진 학년을 바꿀 수 없고 마이페이지로 안내한다.

import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryWrapper, stubApi } from "@/components/enrollment/testUtils";
import BasicsForm from "@/components/selfeval/basics/BasicsForm";
import { initialForm } from "@/components/selfeval/basics/basicsLogic";

const state = vi.hoisted(() => ({ studentEnrollment: true }));
let calls: ReturnType<typeof stubApi> = [];

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "t", user: { id: "student-1" } } },
      }),
    },
  },
}));

// 올해 학적이 있는 학생(enrolled)과 없는 학생.
function answerMe(enrolled: boolean) {
  calls = stubApi({
    "GET /api/enrollment/me": {
      body: {
        orgType: "학교",
        isCatchAll: false,
        isPremium: false,
        enrollment: enrolled
          ? {
              schoolYear: 2026,
              grade: "고2",
              groupName: null,
              className: "3",
              number: 1,
            }
          : null,
        pending: null,
      },
    },
  });
}

vi.mock("@/config/site", () => ({
  site: {
    features: {
      get studentEnrollment() {
        return state.studentEnrollment;
      },
    },
  },
}));

const entry = {
  quota: null,
  allowed: true,
  activityCount: 0,
  openSession: null,
  growth: null,
  profile: null,
  replyResent: 0,
  academicYearDefault: 2026,
  timeZone: "Asia/Seoul",
};

function formFor(gradeLabel: "" | "고1" | "고2" | "고3") {
  return (
    <MemoryRouter>
      <BasicsForm
        form={{ ...initialForm(entry), gradeLabel }}
        errors={{}}
        entry={entry}
        growth={null}
        profileMissing={false}
        disabled={false}
        onChange={() => {}}
      />
    </MemoryRouter>
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  state.studentEnrollment = true;
  answerMe(true);
});

describe("BasicsForm 학년 고정(사 #40)", () => {
  it("학적이 있고 학년이 채워진 채 열리면 바꿀 수 없고 마이페이지 안내가 보인다", async () => {
    render(formFor("고2"), { wrapper: QueryWrapper });

    await waitFor(() => expect(screen.getByLabelText("학년")).toBeDisabled());
    expect(screen.getByRole("link", { name: "마이페이지" })).toHaveAttribute(
      "href",
      "/mypage?tab=profile",
    );
  });

  it("빈 채로 열려 학생이 고른 학년은 다시 바꿀 수 있다", async () => {
    const { rerender } = render(formFor(""), { wrapper: QueryWrapper });
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));

    rerender(formFor("고2"));
    // 학적 응답이 반영될 때까지 기다린다.
    await act(async () => {});

    expect(screen.getByLabelText("학년")).toBeEnabled();
  });

  it("학적이 없는 스쿨멘토 학생은 잠기지 않는다", async () => {
    answerMe(false);
    render(formFor("고2"), { wrapper: QueryWrapper });

    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(screen.getByLabelText("학년")).toBeEnabled();
  });

  it("학적 기능이 꺼진 사이트(위닝)는 조회도 잠금도 없다", () => {
    state.studentEnrollment = false;
    render(formFor("고2"), { wrapper: QueryWrapper });

    expect(calls).toEqual([]);
    expect(screen.getByLabelText("학년")).toBeEnabled();
    expect(screen.queryByRole("link", { name: "마이페이지" })).toBeNull();
  });
});

describe("진로 칸 길이", () => {
  it("희망 진로, 학과, 대학 칸은 서버 계약과 같은 80자까지만 받는다", () => {
    state.studentEnrollment = false;
    render(formFor("고2"), { wrapper: QueryWrapper });

    for (const label of [
      "희망 진로",
      "희망 학과",
      "희망 대학 1",
      "희망 대학 2",
    ]) {
      expect(screen.getByLabelText(label)).toHaveAttribute("maxlength", "80");
    }
  });
});
