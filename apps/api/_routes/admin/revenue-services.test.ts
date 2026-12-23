// GET /api/admin/revenue/services 계약 검증. 매출 화면 "상품별" 드롭다운의 분류 이름 목록이다(REV-01#3.3).

import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  argsOf,
  callRoute,
  callsOf,
  createAdminFake,
  problemCode,
  type Query,
} from "#api/_lib/adminRoute.testkit.js";

const kit = vi.hoisted(() => ({ admin: null as unknown }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => "winning",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

import { revenueServicesSchema } from "@winning/shared/revenue/services.js";
import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/revenue/services" };

let products: Record<string, unknown>[] = [];

// 쿼리에 건 조건과 정렬을 실제로 적용해, 어떤 상품이 어떤 순서로 읽히는지가 응답에 드러나게 한다.
function readProducts(query: Query) {
  let rows = [...products];
  for (const { args } of callsOf(query, "eq")) {
    rows = rows.filter((row) => row[String(args[0])] === args[1]);
  }
  const column = argsOf(query, "order")?.[0];
  if (column) {
    rows.sort((a, b) => Number(a[String(column)]) - Number(b[String(column)]));
  }
  return { data: rows, error: null };
}

function setup(level: string | null = "view") {
  kit.admin = createAdminFake({
    permissions: level ? [{ resource_key: "revenue", level }] : [],
    tables: { products: readProducts },
  });
  return kit.admin as ReturnType<typeof createAdminFake>;
}

beforeEach(() => {
  products = [];
});

describe("GET /api/admin/revenue/services", () => {
  test("view 권한이면 서비스 키와 이름을 돌려주고 같은 키는 처음 것만 둔다", async () => {
    products = [
      {
        service_key: "growth",
        service_name: "성장 설계",
        service_sort_order: 1,
      },
      {
        service_key: "growth",
        service_name: "다른 이름",
        service_sort_order: 2,
      },
      {
        service_key: "inquiry",
        service_name: "심화 탐구",
        service_sort_order: 3,
      },
    ];
    setup();
    const r = await callRoute(handler);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      items: [
        { key: "growth", label: "성장 설계" },
        { key: "inquiry", label: "심화 탐구" },
      ],
    });
  });

  test("이름이 비면 키를 라벨로 쓰고 키가 빈 행은 건너뛴다", async () => {
    products = [
      { service_key: "target", service_name: null },
      { service_key: "", service_name: "빈 키" },
      { service_key: null, service_name: "널 키" },
    ];
    setup();
    const r = await callRoute(handler);
    expect(r.body).toEqual({ items: [{ key: "target", label: "target" }] });
  });

  // 판매를 멈춘 상품의 매출 줄도 드롭다운에 이름이 있어야 한다. 이름은 정렬 순서가 가장 앞인 상품의 것이다.
  test("REV-01#3.3: 판매를 멈춘 상품까지 서비스 정렬 순서로 읽는다", async () => {
    products = [
      {
        service_key: "inquiry",
        service_name: "심화 탐구",
        service_sort_order: 3,
        is_active: false,
      },
      {
        service_key: "growth",
        service_name: "성장 설계 새 상품",
        service_sort_order: 2,
        is_active: true,
      },
      {
        service_key: "growth",
        service_name: "성장 설계",
        service_sort_order: 1,
        is_active: false,
      },
    ];
    setup();
    const r = await callRoute(handler);
    expect(r.body).toEqual({
      items: [
        { key: "growth", label: "성장 설계" },
        { key: "inquiry", label: "심화 탐구" },
      ],
    });
  });

  test("권한 행이 없으면 403 FORBIDDEN 이다", async () => {
    setup(null);
    const r = await callRoute(handler);
    expect(r.status).toBe(403);
    expect(problemCode(r.body)).toBe("FORBIDDEN");
  });

  test("조회 오류는 500 INTERNAL_ERROR 다", async () => {
    kit.admin = createAdminFake({
      permissions: [{ resource_key: "revenue", level: "view" }],
      tables: { products: () => ({ data: null, error: { message: "boom" } }) },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await callRoute(handler);
    expect(r.status).toBe(500);
    expect(problemCode(r.body)).toBe("INTERNAL_ERROR");
  });
});

describe("계약", () => {
  test("응답은 계약 스키마를 통과한다", async () => {
    products = [{ service_key: "growth", service_name: "성장 설계" }];
    setup();
    const r = await callRoute(handler);
    expect(revenueServicesSchema.safeParse(r.body).success).toBe(true);
  });
});
