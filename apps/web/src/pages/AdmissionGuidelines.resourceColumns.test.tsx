// 모달 본문 읽기가 서버의 열 허용 목록 안의 열만 요청하는지 본다. 목록 밖 열(detail_status 등)을 섞으면 서버가 400 을 준다.
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { guidelineResourceQuery } from "@winning/shared/admission-public/guidelines.js";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  resourceCalls: [] as { id?: string; columns?: string }[],
}));

vi.mock("@/lib/http/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/http/client")>();
  return {
    ...original,
    api: {
      get: (
        path: string,
        options?: { searchParams?: { id?: string; columns?: string } },
      ) => ({
        json: async () => {
          if (path === "admission/active-year") return { year: 2027 };
          if (path === "admission/guideline-universities") {
            return {
              items: [
                {
                  id: "u1",
                  name: "가나대학교",
                  region: "서울",
                  special_group: null,
                  is_active: true,
                  sort_order: 1,
                  created_at: null,
                  updated_at: null,
                },
              ],
            };
          }
          if (path === "admission/guideline-resource-index") {
            return {
              items: [
                {
                  id: "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
                  university_name: "가나대학교",
                  region: "서울",
                  detail_status: "normal",
                  has_selection_method: true,
                  has_selection_method_html: true,
                },
              ],
            };
          }
          if (path === "admission/guideline-resource") {
            state.resourceCalls.push(options?.searchParams ?? {});
            return {
              item: {
                id: "3f1c2a4e-5b6d-4e7f-8a9b-0c1d2e3f4a5b",
                selection_method_html: "<p>본문</p>",
              },
            };
          }
          return { items: [] };
        },
      }),
    },
  };
});

import { QueryTestProvider } from "@/lib/site/siteApi.testkit";
import AdmissionGuidelines from "@/pages/AdmissionGuidelines";

beforeEach(() => {
  state.resourceCalls = [];
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("AdmissionGuidelines 모달 본문 열", () => {
  it("서버 허용 목록 안의 열만 요청한다", async () => {
    render(
      <MemoryRouter>
        <AdmissionGuidelines />
      </MemoryRouter>,
      { wrapper: QueryTestProvider },
    );

    const [button] = await screen.findAllByRole("button", { name: /보기/ });
    if (!button) throw new Error("보기 버튼이 없다");
    fireEvent.click(button);

    await vi.waitFor(() => expect(state.resourceCalls).toHaveLength(1));
    const [call] = state.resourceCalls;
    expect(guidelineResourceQuery.safeParse(call).success).toBe(true);
    expect(call?.columns?.split(",")).not.toContain("detail_status");
  });
});
