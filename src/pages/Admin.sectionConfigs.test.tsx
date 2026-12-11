// 섹션 config 가 화면이 읽는 필드를 실제로 갖는지 본다. 목록형 custom 화면은 검색 문구와 컬럼을,
// 엔진 목록을 그리는 섹션은 컬럼을 읽는다.

import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      signOut: async () => ({ error: null }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

import { sectionConfigProblems } from "@/pages/Admin";

describe("섹션 config", () => {
  it("모든 섹션이 자기 화면이 읽는 필드를 갖는다", () => {
    expect(sectionConfigProblems()).toEqual([]);
  });
});
