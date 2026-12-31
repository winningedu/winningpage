// GET, POST /api/admin/column-import: 원본 사이트의 칼럼 중 이 사이트에 없는 것을 보여 주고 하나씩 복사한다.

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createFakeStorage } from "#api/_lib/admin-uploads/storageTestKit.js";
import {
  argsOf,
  callRoute,
  createAdminFake,
  problemCode,
  type Query,
  queriesOn,
} from "#api/_lib/adminRoute.testkit.js";

// 감사 행은 기본 설정이 끄므로 여기서는 실제 모듈을 쓴다.
vi.unmock("#api/_lib/accessLog/adminWrite.js");

const kit = vi.hoisted(() => ({
  admin: null as unknown,
  site: "schoolmentor",
}));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: () => kit.site,
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => kit.admin,
}));

const outbound = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("#api/_lib/outbound.js", () => ({ outboundFetch: outbound.fetch }));

import {
  columnImported,
  columnImportList,
} from "@winning/shared/column-import/contract.js";
import { app } from "#api/_routes/app.js";

const handler = { app, path: "/api/admin/column-import" };
const SOURCE = "https://www.winningedu.com/api/board/columns";

const sourceRow = (n: number, extra: Record<string, unknown> = {}) => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  title: `칼럼 ${n}`,
  category: "입시",
  content: `<p>본문 ${n}</p>`,
  content_json: null,
  image_urls: [],
  is_active: true,
  view_count: 120,
  created_at: `2026-12-0${n}T00:00:00+00:00`,
  ...extra,
});

let source: unknown[];
let existing: { title: string; is_active: boolean }[];

/** 이 사이트의 galleries. 건 필터(eq)와 범위(range)를 그대로 적용한다. */
function galleries(query: Query) {
  let rows = existing;
  for (const { method, args } of query.calls) {
    if (method === "eq") {
      const [column, value] = args as [
        keyof (typeof existing)[number],
        unknown,
      ];
      rows = rows.filter((row) => row[column] === value);
    }
  }
  const inserted = argsOf(query, "insert")?.[0] as Record<string, unknown>;
  if (inserted) {
    return { data: { id: "new-id", ...inserted }, error: null };
  }
  const range = argsOf(query, "range") as [number, number] | undefined;
  return {
    data: range ? rows.slice(range[0], range[1] + 1) : rows.slice(0, 1000),
    error: null,
  };
}

let storage: ReturnType<typeof createFakeStorage>;

function grant(level: "view" | "edit") {
  const fake = createAdminFake({
    permissions: [{ resource_key: "galleries", level }],
    tables: { galleries },
  });
  kit.admin = { ...fake, storage: storage.storage };
  return fake;
}

const admin = () => kit.admin as ReturnType<typeof createAdminFake>;
const inserts = () =>
  queriesOn(admin(), "galleries")
    .map((query) => argsOf(query, "insert")?.[0])
    .filter((row) => row !== undefined);
const importColumn = (id: string, publish = false) =>
  callRoute(handler, { method: "POST", body: { id, publish } });

beforeEach(() => {
  kit.site = "schoolmentor";
  source = [sourceRow(1), sourceRow(2), sourceRow(3)];
  existing = [];
  storage = createFakeStorage();
  grant("edit");
  outbound.fetch.mockReset();
  outbound.fetch.mockImplementation(async () =>
    Response.json({ items: source }),
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/admin/column-import", () => {
  test("제목이 같은 행이 있으면 숨긴 행이어도 빼고 최신순으로 준다", async () => {
    existing = [{ title: "칼럼 2", is_active: false }];

    const r = await callRoute(handler);

    expect(r.status).toBe(200);
    expect(columnImportList.parse(r.body)).toEqual(r.body);
    expect(r.body).toEqual({
      items: [3, 1].map((n) => ({
        id: sourceRow(n).id,
        title: `칼럼 ${n}`,
        category: "입시",
        created_at: sourceRow(n).created_at,
      })),
    });
    expect(outbound.fetch.mock.calls).toEqual([
      [SOURCE, { direct: true, redirect: "error" }],
    ]);
  });
});

describe("원본 사이트가 없는 사이트", () => {
  test("GET 은 404 이고 바깥을 부르지 않는다", async () => {
    kit.site = "winning";

    const r = await callRoute(handler);

    expect(r.status).toBe(404);
    expect(problemCode(r.body)).toBe("NOT_FOUND");
    expect(outbound.fetch).not.toHaveBeenCalled();
  });
});

describe("칼럼이 많은 사이트", () => {
  test("1,000행을 넘어 있는 제목도 뺀다", async () => {
    existing = [
      ...Array.from({ length: 1000 }, (_, i) => ({
        title: `다른 글 ${i}`,
        is_active: true,
      })),
      { title: "칼럼 1", is_active: true },
    ];

    const r = await callRoute(handler);

    expect(
      columnImportList.parse(r.body).items.map((item) => item.title),
    ).toEqual(["칼럼 3", "칼럼 2"]);
  });
});

describe("원본 사이트를 읽지 못할 때", () => {
  test.each([
    [
      "연결 실패",
      async () => {
        throw new TypeError("fetch failed");
      },
    ],
    ["200 아님", async () => Response.json({ items: [] }, { status: 500 })],
    ["JSON 아님", async () => new Response("<html>")],
    ["모양 다름", async () => Response.json({ items: [{ id: 1 }] })],
  ])("GET 은 503 이다(%s)", async (_name, respond) => {
    outbound.fetch.mockImplementation(respond);

    const r = await callRoute(handler);

    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({
      code: "COLUMN_SOURCE_UNAVAILABLE",
      detail:
        "원본 사이트의 칼럼을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.",
    });
  });
});

describe("POST /api/admin/column-import", () => {
  test("고른 칼럼을 조회수 없이 원래 날짜로 넣고 201 이다", async () => {
    source = [
      sourceRow(1, { updated_at: "2026-12-05T00:00:00+00:00" }),
      sourceRow(2),
    ];

    const r = await importColumn(sourceRow(1).id);

    expect(r.status).toBe(201);
    expect(r.body).toEqual({ id: "new-id", title: "칼럼 1" });
    expect(columnImported.parse(r.body)).toEqual(r.body);
    expect(inserts()).toEqual([
      {
        title: "칼럼 1",
        category: "입시",
        content: "<p>본문 1</p>",
        content_json: null,
        image_urls: [],
        is_active: false,
        created_at: sourceRow(1).created_at,
      },
    ]);
  });
});

const OTHER_BANNERS =
  "https://abcdefghij0123456789.supabase.co/storage/v1/object/public/banners";
const OWN_BANNERS = "https://storage.test/storage/v1/object/public/banners";

/** 원본 목록 요청에는 목록을, 이미지 주소에는 imageResponse 를 준다. */
function serveImages(imageResponse: () => Response) {
  outbound.fetch.mockImplementation(async (url: string) =>
    url === SOURCE ? Response.json({ items: source }) : imageResponse(),
  );
}

const png = () =>
  new Response("png", { headers: { "content-type": "image/png" } });

describe("칼럼 이미지", () => {
  const columnWithImages = () =>
    sourceRow(1, {
      content: `<img src="${OTHER_BANNERS}/column-body/a.png">`,
      content_json: [{ props: { url: `${OTHER_BANNERS}/column-body/a.png` } }],
      image_urls: [`${OTHER_BANNERS}/admin/b.png`],
    });

  test("이 사이트 banners 로 복사한 주소로 저장한다", async () => {
    source = [columnWithImages()];
    serveImages(png);

    const r = await importColumn(sourceRow(1).id);

    expect(r.status).toBe(201);
    const saved = JSON.stringify(inserts());
    expect(saved).not.toContain("supabase.co");
    expect(saved).toContain(`${OWN_BANNERS}/column-body/`);
    expect(saved).toContain(`${OWN_BANNERS}/admin/`);
    expect(storage.names("banners")).toHaveLength(2);
  });

  test("복사에 실패하면 503 이고 행을 넣지 않는다", async () => {
    source = [columnWithImages()];
    serveImages(() => new Response("", { status: 500 }));

    const r = await importColumn(sourceRow(1).id);

    expect(r.status).toBe(503);
    expect(inserts()).toHaveLength(0);
  });
});

describe("POST 거절", () => {
  test("같은 제목이 있으면 409 이고 아무것도 쓰지 않는다", async () => {
    existing = [{ title: "칼럼 1", is_active: false }];
    source = [sourceRow(1, { image_urls: [`${OTHER_BANNERS}/admin/b.png`] })];
    serveImages(png);

    const r = await importColumn(sourceRow(1).id);

    expect(r.status).toBe(409);
    expect(problemCode(r.body)).toBe("COLUMN_ALREADY_EXISTS");
    expect(inserts()).toHaveLength(0);
    expect(storage.names("banners")).toHaveLength(0);
  });
});

describe("POST 가 쓰지 않는 경우", () => {
  test("원본에 없는 id 는 404", async () => {
    const r = await importColumn(sourceRow(9).id);

    expect(r.status).toBe(404);
    expect(r.body).toMatchObject({
      code: "NOT_FOUND",
      detail: "원본 사이트에서 칼럼을 찾을 수 없습니다.",
    });
    expect(inserts()).toHaveLength(0);
  });

  test("원본 사이트를 읽지 못하면 503", async () => {
    outbound.fetch.mockRejectedValue(new TypeError("fetch failed"));

    const r = await importColumn(sourceRow(1).id);

    expect(r.status).toBe(503);
    expect(problemCode(r.body)).toBe("COLUMN_SOURCE_UNAVAILABLE");
    expect(inserts()).toHaveLength(0);
  });

  test("보기 권한만 있으면 GET 은 되고 POST 는 403", async () => {
    grant("view");

    expect((await callRoute(handler)).status).toBe(200);
    expect((await importColumn(sourceRow(1).id)).status).toBe(403);
    expect(inserts()).toHaveLength(0);
  });

  test("원본 주소가 없는 사이트는 404", async () => {
    kit.site = "winning";

    const r = await importColumn(sourceRow(1).id);

    expect(r.status).toBe(404);
    expect(inserts()).toHaveLength(0);
  });
});

describe("대표 이미지", () => {
  const dead = `${OTHER_BANNERS}/admin/dead.png`;
  const alive = `${OTHER_BANNERS}/admin/alive.png`;

  test("image_urls 가 있으면 첫 항목의 사본을 image_url 로도 쓴다", async () => {
    source = [sourceRow(1, { image_url: dead, image_urls: [alive] })];
    outbound.fetch.mockImplementation(async (url: string) => {
      if (url === SOURCE) return Response.json({ items: source });
      return url === dead ? new Response("", { status: 400 }) : png();
    });

    const r = await importColumn(sourceRow(1).id);

    expect(r.status).toBe(201);
    const [saved] = inserts() as { image_url: string; image_urls: string[] }[];
    expect(saved?.image_url).toContain(`${OWN_BANNERS}/admin/`);
    expect(saved?.image_urls).toEqual([saved?.image_url]);
    expect(storage.names("banners")).toHaveLength(1);
  });

  test("image_urls 가 비어 있으면 원래 image_url 을 복사한다", async () => {
    source = [sourceRow(1, { image_url: alive, image_urls: [] })];
    serveImages(png);

    await importColumn(sourceRow(1).id);

    const [saved] = inserts() as { image_url: string; image_urls: string[] }[];
    expect(saved?.image_url).toContain(`${OWN_BANNERS}/admin/`);
    expect(saved?.image_urls).toEqual([]);
  });
});

describe("감사 기록", () => {
  test("만든 칼럼의 id 와 제목을 남긴다", async () => {
    await importColumn(sourceRow(1).id);

    const rows = queriesOn(admin(), "admin_access_logs").map(
      (query) => argsOf(query, "insert")?.[0],
    );
    expect(rows).toMatchObject([
      {
        action: "create",
        resource_key: "galleries",
        target_id: "new-id",
        meta: { target: "칼럼 1", after: { publish: false } },
      },
    ]);
  });
});

describe("POST 의 공개 여부", () => {
  test("publish 가 없으면 400 이고 쓰지 않는다", async () => {
    const r = await callRoute(handler, {
      method: "POST",
      body: { id: sourceRow(1).id },
    });

    expect(r.status).toBe(400);
    expect(problemCode(r.body)).toBe("VALIDATION_FAILED");
    expect(inserts()).toHaveLength(0);
  });

  test("publish 가 true 면 원본이 숨긴 행이어도 공개로 넣고 감사에 남긴다", async () => {
    source = [sourceRow(1, { is_active: false })];

    const r = await importColumn(sourceRow(1).id, true);

    expect(r.status).toBe(201);
    expect(inserts()).toMatchObject([{ is_active: true }]);
    const audit = queriesOn(admin(), "admin_access_logs").map(
      (query) => argsOf(query, "insert")?.[0],
    );
    expect(audit).toMatchObject([{ meta: { after: { publish: true } } }]);
  });
});
