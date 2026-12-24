// 프리미엄 사이트에는 가입으로 가는 버튼이 없다(COM-019).
import "@testing-library/jest-dom/vitest";
import { render, renderHook, screen } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import KakaoEmailDialog from "@/components/kakao/KakaoEmailDialog";
import { site } from "@/config/site";
import { useSignupEnabled } from "@/hooks/useSignupEnabled";

vi.mock("@/lib/admission/hooks", () => ({
  useAppSettingBool: () => ({ data: true }),
}));

describe("프리미엄 사이트의 가입 진입", () => {
  beforeAll(() => {
    site.features.premiumSite = true;
  });
  afterAll(() => {
    site.features.premiumSite = false;
  });

  it("가입 설정이 켜져 있어도 가입 버튼을 숨긴다", () => {
    expect(renderHook(() => useSignupEnabled()).result.current).toBe(false);
  });

  it("카카오 이메일 안내 창에 이메일 가입 버튼이 없다", () => {
    render(
      <KakaoEmailDialog open onClose={() => {}} onEmailSignup={() => {}} />,
    );

    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});
