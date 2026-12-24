import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { QueryTestProvider } from "@/lib/site/siteApi.testkit";

const state = vi.hoisted(() => ({
  // 소속 기관 조회 결과. 붙잡아 두면 조회가 끝나기 전 상태가 된다.
  tenants: Promise.resolve<string[]>([]),
  rows: {} as Record<string, unknown[]>,
  // 서버가 판정한 일반 고객 여부. 소속 조회 결과와 함께 온다.
  general: false,
  held: {} as Record<string, Promise<void>>,
  failing: [] as string[],
}));

vi.mock("@/config/site", () => ({
  site: {
    company: {},
    news: { maxRows: 5 },
    features: { premium: false, hiddenPrograms: [] },
  },
}));

vi.mock("@/lib/http/client", async (importOriginal) =>
  (await import("@/lib/site/siteApi.testkit")).siteApiModule(
    await importOriginal<typeof import("@/lib/http/client")>(),
    state,
  ),
);

vi.mock("@/lib/supabase", () => ({ supabase: {} }));

vi.mock("@/lib/products", async (importOriginal) => {
  const { useEffect, useState } = await import("react");
  // 실제 hook 처럼 조회 전 빈 목록은 같은 참조다.
  const NO_IDS: string[] = [];
  return {
    ...(await importOriginal<typeof import("@/lib/products")>()),
    useMatchedTenantIds: () => {
      const [ids, setIds] = useState<string[] | null>(null);
      useEffect(() => {
        state.tenants.then(setIds);
      }, []);
      return {
        ids: ids ?? NO_IDS,
        isGeneralCustomer: ids !== null && state.general,
        loaded: ids !== null,
      };
    },
  };
});

vi.mock("@/lib/board/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/board/hooks")>()),
  useColumnCategories: () => [],
}));

vi.mock("@/hooks/useHomeMentors", () => ({
  useHomeMentors: () => ({ mentors: [] }),
}));

const { default: Home } = await import("@/pages/Home");

function card(
  name: string,
  sortOrder: number,
  tenantId: string | null,
  tenantIds?: string[] | null,
) {
  return {
    id: name,
    name,
    sort_order: sortOrder,
    tenant_id: tenantId,
    ...(tenantIds === undefined ? {} : { tenant_ids: tenantIds }),
  };
}

async function shownCards() {
  const section = await screen.findByRole("region", { name: "핵심 서비스" });
  return within(section)
    .getAllByText(/^카드 /)
    .map((node) => node.textContent);
}

function renderHome() {
  render(
    <QueryTestProvider>
      <MemoryRouter>
        <Home />
      </MemoryRouter>
    </QueryTestProvider>,
  );
}

beforeEach(() => {
  state.tenants = Promise.resolve([]);
  state.general = false;
  state.rows = {
    program_categories: [
      card("카드 공통1", 1, null),
      card("카드 A", 2, "t-a"),
      card("카드 B", 3, "t-b"),
      card("카드 공통2", 4, null),
    ],
  };
});

describe("Home 핵심 서비스 카드 노출 대상", () => {
  test("소속 기관이 없으면 공통 카드만 보여준다", async () => {
    renderHome();

    expect(await shownCards()).toEqual(["카드 공통1", "카드 공통2"]);
  });

  test("기관 소속이면 공통과 내 기관 카드를 순서대로 섞어 보여준다", async () => {
    state.tenants = Promise.resolve(["t-a"]);
    renderHome();

    await screen.findByText("카드 A");
    expect(await shownCards()).toEqual(["카드 공통1", "카드 A", "카드 공통2"]);
  });

  test("상위와 하위 기관에 모두 속하면 두 기관 카드를 함께 보여준다", async () => {
    state.tenants = Promise.resolve(["t-a", "t-b"]);
    renderHome();

    await screen.findByText("카드 B");
    expect(await shownCards()).toEqual([
      "카드 공통1",
      "카드 A",
      "카드 B",
      "카드 공통2",
    ]);
  });

  test("소속 조회가 끝나기 전에는 공통 카드만, 끝나면 기관 카드를 더한다", async () => {
    let resolve: (ids: string[]) => void = () => {};
    state.tenants = new Promise((done) => {
      resolve = done;
    });
    renderHome();

    expect(await shownCards()).toEqual(["카드 공통1", "카드 공통2"]);

    resolve(["t-a"]);
    expect(await screen.findByText("카드 A")).toBeInTheDocument();
  });

  test("응답에 tenant_id 가 없으면 공통으로 본다", async () => {
    state.rows.program_categories = [
      { id: "old", name: "카드 옛 응답", sort_order: 1 },
    ];
    renderHome();

    expect(await shownCards()).toEqual(["카드 옛 응답"]);
  });

  test.each([
    ["첫 기관", "t-a", ["카드 A와 B"]],
    ["둘째 기관", "t-b", ["카드 A와 B"]],
    ["셋째 기관", "t-c", []],
  ])("두 기관 카드는 %s 회원에게 맞게 보인다", async (_name, tenant, shown) => {
    state.tenants = Promise.resolve([tenant]);
    state.rows.program_categories = [
      card("카드 공통1", 1, null, null),
      card("카드 A와 B", 2, "t-a", ["t-a", "t-b"]),
    ];
    renderHome();

    await screen.findByText("카드 공통1");
    await waitFor(async () =>
      expect(await shownCards()).toEqual(["카드 공통1", ...shown]),
    );
  });

  test("두 기관 카드는 비로그인에게 보이지 않는다", async () => {
    state.rows.program_categories = [
      card("카드 공통1", 1, null, null),
      card("카드 A와 B", 2, "t-a", ["t-a", "t-b"]),
    ];
    renderHome();

    expect(await shownCards()).toEqual(["카드 공통1"]);
  });

  const HQ = "00000000-0000-0000-0000-000000000000";

  test.each([
    ["방문자와 소속 없는 회원", [], true, ["카드 본사"]],
    ['"기타" 회원', ["t-etc"], true, ["카드 본사"]],
    ["거래처 회원", ["t-a"], false, ["카드 A"]],
    ["조회에 실패한 회원", [], false, []],
  ])("본사 카드는 %s 에게 맞게 보인다", async (_name, ids, general, shown) => {
    state.tenants = Promise.resolve(ids);
    state.general = general;
    state.rows.program_categories = [
      card("카드 공통1", 1, null, null),
      card("카드 본사", 2, null, [HQ]),
      card("카드 A", 3, "t-a", ["t-a"]),
    ];
    renderHome();

    await screen.findByText("카드 공통1");
    await waitFor(async () =>
      expect(await shownCards()).toEqual(["카드 공통1", ...shown]),
    );
  });

  test.each([
    ["방문자", [], true, ["카드 본사와 A"]],
    ["A 회원", ["t-a"], false, ["카드 본사와 A"]],
    ["다른 거래처 회원", ["t-b"], false, ["카드 B"]],
  ])(
    "본사와 기관을 고른 카드는 %s 에게 맞게 보인다",
    async (_name, ids, general, shown) => {
      state.tenants = Promise.resolve(ids);
      state.general = general;
      state.rows.program_categories = [
        card("카드 공통1", 1, null, null),
        card("카드 본사와 A", 2, "t-a", [HQ, "t-a"]),
        card("카드 B", 3, "t-b", ["t-b"]),
      ];
      renderHome();

      await screen.findByText("카드 공통1");
      await waitFor(async () =>
        expect(await shownCards()).toEqual(["카드 공통1", ...shown]),
      );
    },
  );

  test("tenant_ids 가 있으면 tenant_id 를 보지 않는다", async () => {
    state.tenants = Promise.resolve(["t-a"]);
    state.rows.program_categories = [
      card("카드 공통1", 1, null, null),
      card("카드 B만", 2, "t-a", ["t-b"]),
      card("카드 A", 3, "t-a", null),
    ];
    renderHome();

    await screen.findByText("카드 A");
    expect(await shownCards()).toEqual(["카드 공통1", "카드 A"]);
  });
});
