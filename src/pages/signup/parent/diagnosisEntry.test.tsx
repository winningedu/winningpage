import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

// 가입을 마친 학부모가 본인 이름으로 학습진단을 시작하는 입구.

const mocks = vi.hoisted(() => ({ resetSignup: vi.fn() }));

vi.mock("@/config/site", () => ({
  site: { key: "winning", features: { studentEnrollment: true } },
}));
vi.mock("@/context/SignupContext", () => ({
  useSignup: () => ({
    memberType: "parent",
    parentSignupCompleted: true,
    formData: { name: "" },
    resetSignup: mocks.resetSignup,
  }),
}));

import InviteDone from "@/pages/signup/parent/InviteDone";
import LinkDone from "@/pages/signup/parent/LinkDone";
import ParentHome from "@/pages/signup/parent/ParentHome";

afterEach(cleanup);

describe("학부모 가입 화면 학습진단 입구", () => {
  it.each([
    ["ParentHome", ParentHome],
    ["LinkDone", LinkDone],
    ["InviteDone", InviteDone],
  ])("%s: 가입 상태를 비우고 학습진단으로 간다", (_name, Screen) => {
    mocks.resetSignup.mockClear();
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Screen />} />
          <Route
            path="/services/learning-diagnosis"
            element={<p>학습진단 소개</p>}
          />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole("button", { name: "학습진단 시작하기" }));

    expect(screen.getByText("학습진단 소개")).toBeInTheDocument();
    expect(mocks.resetSignup).toHaveBeenCalledOnce();
  });

  it("InviteDone: 전송 안내는 해요체다", () => {
    render(
      <MemoryRouter>
        <InviteDone />
      </MemoryRouter>,
    );

    expect(screen.getByText("초대 문자를 전송했어요.")).toBeInTheDocument();
  });
});
