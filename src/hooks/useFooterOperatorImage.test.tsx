import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  selectFooterOperatorImage,
  useFooterOperatorImage,
} from "@/hooks/useFooterOperatorImage";

interface Row {
  title: string;
  image_url: string;
  tenant_id: string | null;
}

// 서버가 노출 행만 sort_order, id 순으로 골라 보낸다(라우트 테스트가 본다). 여기서는 받은 순서를 그대로 쓰는지 본다.
const db = vi.hoisted(() => ({
  rows: [] as Row[],
  imagesFail: false,
  // 훅이 실제로 부른 /api/site 경로.
  calls: [] as string[],
  // 소속 기관 조회 결과. 사용자 id 별로 다르게 돌려준다.
  tenantIdsByUser: {} as Record<string, string[]>,
  tenantsFail: false,
  // 설정하면 소속 기관 조회가 이 약속이 풀릴 때까지 끝나지 않는다.
  tenantsGate: null as Promise<void> | null,
}));

const auth = vi.hoisted(() => ({
  value: { user: null, isReady: true } as {
    user: { id: string } | null;
    isReady: boolean;
  },
}));

vi.mock("@/context/AuthProvider", () => ({
  useAuth: () => auth.value,
}));

vi.mock("@/lib/http/client", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/http/client")>();
  const fail = () =>
    new original.ApiError({ status: 500, code: "x", detail: "boom" });
  return {
    ...original,
    api: {
      get: (path: string) => ({
        json: async () => {
          db.calls.push(path);
          if (path === "site/footer-operator-images") {
            if (db.imagesFail) throw fail();
            return { items: db.rows };
          }
          if (db.tenantsGate) await db.tenantsGate;
          if (db.tenantsFail) throw fail();
          return { ids: db.tenantIdsByUser[auth.value.user?.id ?? ""] ?? [] };
        },
      }),
    },
  };
});

// 세션은 로그인한 사용자가 있을 때만 있다(소속 기관 조회가 세션부터 확인한다).
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: auth.value.user ? { user: auth.value.user } : null },
      }),
    },
  },
}));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function row(overrides: Partial<Row> & Pick<Row, "title">): Row {
  return {
    image_url: `/${overrides.title}.png`,
    tenant_id: null,
    ...overrides,
  };
}

const imageCalls = () =>
  db.calls.filter((path) => path === "site/footer-operator-images");
const tenantCalls = () =>
  db.calls.filter((path) => path === "site/matched-tenant-ids");

afterEach(() => {
  db.rows = [];
  db.imagesFail = false;
  db.calls = [];
  db.tenantIdsByUser = {};
  db.tenantsFail = false;
  db.tenantsGate = null;
  auth.value = { user: null, isReady: true };
});

describe("useFooterOperatorImage", () => {
  test("받은 행 가운데 앞선 행의 주소와 제목을 돌려준다", async () => {
    db.rows = [row({ title: "앞" }), row({ title: "뒤" })];
    const { result } = renderHook(() => useFooterOperatorImage(), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current).toEqual({ imageUrl: "/앞.png", title: "앞" });
    // 결과가 맞아 보이는 것만으로는 부족하다. 실제로 한 번만 읽었는지 본다.
    expect(imageCalls()).toEqual(["site/footer-operator-images"]);
  });

  test("비회원은 대상이 없는 공통 이미지를 보고 소속 기관 조회는 하지 않는다", async () => {
    db.rows = [
      row({ title: "A기관", tenant_id: "tenant-a" }),
      row({ title: "공통" }),
    ];
    const { result } = renderHook(() => useFooterOperatorImage(), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.title).toBe("공통");
    expect(tenantCalls()).toEqual([]);
  });

  test("회원은 소속 기관 이미지를 본다", async () => {
    auth.value = { user: { id: "u1" }, isReady: true };
    db.tenantIdsByUser = { u1: ["tenant-a"] };
    db.rows = [
      row({ title: "B기관", tenant_id: "tenant-b" }),
      row({ title: "공통" }),
      row({ title: "A기관", tenant_id: "tenant-a" }),
    ];
    const { result } = renderHook(() => useFooterOperatorImage(), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.title).toBe("A기관");
    expect(tenantCalls()).toEqual(["site/matched-tenant-ids"]);
  });

  test("행과 소속 기관 조회가 모두 끝나기 전에는 null 이라 공통 이미지가 먼저 번쩍이지 않는다", async () => {
    auth.value = { user: { id: "u1" }, isReady: true };
    db.tenantIdsByUser = { u1: ["tenant-a"] };
    db.rows = [
      row({ title: "공통" }),
      row({ title: "A기관", tenant_id: "tenant-a" }),
    ];
    let release: () => void = () => {};
    db.tenantsGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { result } = renderHook(() => useFooterOperatorImage(), { wrapper });
    // 행 조회는 끝났지만 소속 기관 조회가 아직이다.
    await waitFor(() => expect(tenantCalls()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current).toBeNull();
    release();
    await waitFor(() => expect(result.current?.title).toBe("A기관"));
  });

  test("인증 상태가 확정되기 전에는 null 이고 조회 결과도 내지 않는다", async () => {
    auth.value = { user: null, isReady: false };
    db.rows = [row({ title: "공통" })];
    const { result, rerender } = renderHook(() => useFooterOperatorImage(), {
      wrapper,
    });
    await waitFor(() => expect(imageCalls()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current).toBeNull();
    auth.value = { user: null, isReady: true };
    rerender();
    await waitFor(() => expect(result.current?.title).toBe("공통"));
  });

  test("소속 기관 조회가 실패하면 공통 이미지를 본다", async () => {
    auth.value = { user: { id: "u1" }, isReady: true };
    db.tenantsFail = true;
    db.rows = [
      row({ title: "A기관", tenant_id: "tenant-a" }),
      row({ title: "공통" }),
    ];
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { result } = renderHook(() => useFooterOperatorImage(), { wrapper });
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current?.title).toBe("공통");
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test("로그인과 로그아웃으로 사용자가 바뀌면 이미지를 다시 고른다", async () => {
    db.tenantIdsByUser = { u1: ["tenant-a"] };
    db.rows = [
      row({ title: "A기관", tenant_id: "tenant-a" }),
      row({ title: "공통" }),
    ];
    const { result, rerender } = renderHook(() => useFooterOperatorImage(), {
      wrapper,
    });
    await waitFor(() => expect(result.current?.title).toBe("공통"));

    auth.value = { user: { id: "u1" }, isReady: true };
    rerender();
    // 이전 사용자(비회원)의 결과를 그대로 두지 않고 새 조회가 끝날 때까지 비운다.
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current?.title).toBe("A기관"));

    auth.value = { user: null, isReady: true };
    rerender();
    await waitFor(() => expect(result.current?.title).toBe("공통"));
    // 행은 다시 받지 않고 소속 기관 조회만 로그인 때 한 번 더 한다.
    expect(imageCalls()).toHaveLength(1);
    expect(tenantCalls()).toHaveLength(1);
  });

  test("행이 없으면 null 이다", async () => {
    const { result } = renderHook(() => useFooterOperatorImage(), { wrapper });
    await waitFor(() => expect(imageCalls()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current).toBeNull();
  });

  test("조회 오류면 null 이다", async () => {
    db.imagesFail = true;
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const { result } = renderHook(() => useFooterOperatorImage(), { wrapper });
    await waitFor(() => expect(consoleError).toHaveBeenCalledTimes(1));
    expect(result.current).toBeNull();
  });
});

// 행은 DB 가 sort_order, id 순으로 정렬해 넘긴 순서 그대로 들어온다.
describe("selectFooterOperatorImage", () => {
  const common = { image_url: "/c.png", title: "공통", tenant_id: null };
  const mineA = { image_url: "/a.png", title: "A기관", tenant_id: "tenant-a" };
  const mineA2 = {
    image_url: "/a2.png",
    title: "A기관 둘째",
    tenant_id: "tenant-a",
  };
  const otherB = { image_url: "/b.png", title: "B기관", tenant_id: "tenant-b" };

  test("순서가 더 뒤여도 내 기관 이미지가 공통보다 먼저 보인다", () => {
    expect(selectFooterOperatorImage([common, mineA], ["tenant-a"])).toEqual({
      imageUrl: "/a.png",
      title: "A기관",
    });
  });

  test("내 기관 이미지가 둘이면 앞선 순서를 고른다", () => {
    expect(
      selectFooterOperatorImage([mineA, mineA2, common], ["tenant-a"]),
    ).toEqual({ imageUrl: "/a.png", title: "A기관" });
  });

  test("다른 기관 이미지는 보지 않고 공통으로 돌아간다", () => {
    expect(selectFooterOperatorImage([otherB, common], ["tenant-a"])).toEqual({
      imageUrl: "/c.png",
      title: "공통",
    });
  });

  test("공통도 내 기관 이미지도 없으면 null 이다", () => {
    expect(selectFooterOperatorImage([otherB], ["tenant-a"])).toBeNull();
  });

  test("비회원(빈 목록)은 공통 이미지를 본다", () => {
    expect(selectFooterOperatorImage([otherB, mineA, common], [])).toEqual({
      imageUrl: "/c.png",
      title: "공통",
    });
  });

  test("소속 기관이 둘이면 두 기관 이미지 중 앞선 순서를 고른다", () => {
    expect(
      selectFooterOperatorImage(
        [common, otherB, mineA],
        ["tenant-a", "tenant-b"],
      ),
    ).toEqual({ imageUrl: "/b.png", title: "B기관" });
  });
});
