// POST /api/console/teachers/import-preview 계약 검증(W15 미리보기). 행 판정만 하고 아무것도 쓰지 않는다.

import { importPreviewResponseSchema } from "@winning/shared/console/teachers/import-preview.js";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { callRoute } from "#api/_lib/adminRoute.testkit.js";
import type { KitState } from "#api/_lib/console/consoleTestKit.js";
import {
  createFakeAdmin,
  createKitState,
  schoolAdminActor,
} from "#api/_lib/console/consoleTestKit.js";

const kit = vi.hoisted(() => ({ state: null as unknown as KitState }));

vi.mock("#api/_lib/supabaseAdmin.js", () => ({
  getEnv: (key: string) => process.env[key] ?? "",
  isSupabaseConfigError: () => false,
  createSupabaseAdmin: () => createFakeAdmin(kit.state),
}));

import { app } from "#api/_routes/app.js";

const route = { app, path: "/api/console/teachers/import-preview" };

const post = (body: unknown) => callRoute(route, { method: "POST", body });

const row = (over: Record<string, string> = {}) => ({
  name: "김교사",
  phone: "010-1111-2222",
  grade: "고1",
  group: "",
  className: "3반",
  ...over,
});

beforeEach(() => {
  kit.state = createKitState();
  kit.state.actor = schoolAdminActor();
  kit.state.rows.tenants = () => ({ org_type: "학교", school_year: 2026 });
  kit.state.rows.teachers = () => [];
  kit.state.rows.class_groups = () => [];
  kit.state.rows.classes = () => [];
  kit.state.rows.teacher_class_assignments = () => [];
});

describe("POST /api/console/teachers/import-preview", () => {
  test("행마다 판정만 돌려주고 DB 를 쓰지 않는다(신규, 형식 오류, 파일 안 학급 중복)", async () => {
    const r = await post({
      rows: [
        row(),
        row({ name: "이교사", phone: "010-3333-4444", className: "3반" }),
        row({ name: "", phone: "010-5555-6666", className: "4반" }),
      ],
    });

    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      rows: [
        { index: 0, verdict: "new" },
        { index: 1, verdict: "class_duplicate" },
        { index: 2, verdict: "format_error", reasons: ["name"] },
      ],
    });
    expect(kit.state.inserts).toEqual([]);
    expect(kit.state.updates).toEqual([]);
    expect(
      kit.state.events.filter((e) => e !== "rpc:fn_console_actor"),
    ).toEqual([]);
  });
  test("이미 같은 교사가 맡은 학급은 동일, 이름이 다르면 변경으로 판정한다", async () => {
    kit.state.rows.teachers = (f) =>
      Array.isArray(f.phone) || Array.isArray(f.name)
        ? [{ id: "t1", name: "김교사", phone: "01011112222", deleted_at: null }]
        : [
            {
              id: "t1",
              name: "김교사",
              phone: "01011112222",
              deleted_at: null,
            },
          ];
    kit.state.rows.classes = () => [
      { id: "c1", grade: "고1", group_id: null, name: "3" },
      { id: "c2", grade: "고1", group_id: null, name: "4" },
    ];
    kit.state.rows.teacher_class_assignments = () => [
      { teacher_id: "t1", class_id: "c1" },
      { teacher_id: "t1", class_id: "c2" },
    ];

    const r = await post({
      rows: [
        row(),
        row({ name: "박교사", phone: "010-7777-8888", className: "4반" }),
      ],
    });

    expect(r.body).toEqual({
      rows: [
        { index: 0, verdict: "same" },
        { index: 1, verdict: "changed" },
      ],
    });
  });

  describe("학원의 다학년 학급(적용이 fn_class_ensure 의 이름 우선으로 그 학급에 넣는다)", () => {
    beforeEach(() => {
      kit.state.rows.tenants = () => ({
        org_type: "사기업",
        school_year: 2026,
      });
      kit.state.rows.teachers = (f) =>
        Array.isArray(f.phone) || Array.isArray(f.name)
          ? []
          : [
              {
                id: "t1",
                name: "김교사",
                phone: "01011112222",
                deleted_at: null,
              },
            ];
      kit.state.rows.classes = () => [
        { id: "c-g", grade: "고1", group_id: null, name: "A" },
        { id: "c-m", grade: null, group_id: null, name: "A" },
      ];
      kit.state.rows.teacher_class_assignments = () => [
        { teacher_id: "t1", class_id: "c-m" },
      ];
    });

    test("같은 그룹과 이름의 다학년 학급이 학년 학급보다 먼저라 그 학급의 담임과 견준다", async () => {
      const same = await post({ rows: [row({ className: "A" })] });
      const other = await post({
        rows: [
          row({
            name: "박교사",
            phone: "010-7777-8888",
            grade: "고2",
            className: "A",
          }),
        ],
      });

      expect(
        importPreviewResponseSchema.parse(same.body).rows[0]?.verdict,
      ).toBe("same");
      expect(
        importPreviewResponseSchema.parse(other.body).rows[0]?.verdict,
      ).toBe("changed");
    });

    test("학년이 달라도 같은 다학년 학급을 가리키는 두 행은 학급 중복이다", async () => {
      kit.state.rows.teacher_class_assignments = () => [];

      const r = await post({
        rows: [
          row({ className: "A" }),
          row({
            name: "이교사",
            phone: "010-3333-4444",
            grade: "고2",
            className: "A",
          }),
        ],
      });

      expect(
        importPreviewResponseSchema.parse(r.body).rows.map((x) => x.verdict),
      ).toEqual(["new", "class_duplicate"]);
    });

    test("모든 행이 다학년이어도 이미 있는 다학년 학급의 담임과 견준다", async () => {
      const same = await post({
        rows: [row({ grade: "", className: "A" })],
      });
      const other = await post({
        rows: [
          row({
            name: "박교사",
            phone: "010-7777-8888",
            grade: "다학년",
            className: "A",
          }),
        ],
      });

      expect(
        importPreviewResponseSchema.parse(same.body).rows[0]?.verdict,
      ).toBe("same");
      expect(
        importPreviewResponseSchema.parse(other.body).rows[0]?.verdict,
      ).toBe("changed");
    });

    test("다학년 학급이 아닌 이름은 지금처럼 그 학년의 학급과 견준다", async () => {
      kit.state.rows.classes = () => [
        { id: "c-g", grade: "고1", group_id: null, name: "B" },
        { id: "c-m", grade: null, group_id: null, name: "A" },
      ];
      kit.state.rows.teacher_class_assignments = () => [
        { teacher_id: "t1", class_id: "c-g" },
      ];

      const r = await post({ rows: [row({ className: "B" })] });

      expect(importPreviewResponseSchema.parse(r.body).rows[0]?.verdict).toBe(
        "same",
      );
    });
  });

  describe("형식 오류(결정 118): 학년은 중1~고3, 반은 글자나 숫자, 어긋난 칸을 reasons 로 알린다", () => {
    const verdictOf = async (over: Record<string, string>) => {
      const r = await post({ rows: [row(over)] });
      return importPreviewResponseSchema.parse(r.body).rows[0];
    };

    test.each([["반"], ["0"], ["00반"], [" 0 반"], [""]])(
      "반 '%s' 은 형식 오류이다",
      async (className) => {
        expect(await verdictOf({ className })).toEqual({
          index: 0,
          verdict: "format_error",
          reasons: ["class"],
        });
      },
    );

    test.each(["A", "B반", "3학년 2반", "1-2", "3 반", "3", "03반", " 12반 "])(
      "학교에서 반 '%s' 은 유효하다",
      async (className) => {
        expect((await verdictOf({ className }))?.verdict).toBe("new");
      },
    );

    test("학원도 글자 반은 유효하다", async () => {
      kit.state.rows.tenants = () => ({
        org_type: "캠퍼스",
        school_year: 2026,
      });
      expect((await verdictOf({ className: "A반" }))?.verdict).toBe("new");
    });

    test.each(["3학년", "3", "고 3", "고4", ""])(
      "학년 '%s' 은 형식 오류이다",
      async (grade) => {
        expect(await verdictOf({ grade })).toEqual({
          index: 0,
          verdict: "format_error",
          reasons: ["grade"],
        });
      },
    );

    test.each(["중1", "중2", "중3", "고1", "고2", "고3"])(
      "학년 '%s' 은 유효하다",
      async (grade) => {
        expect((await verdictOf({ grade }))?.verdict).toBe("new");
      },
    );

    test("틀린 칸을 열 순서대로 모두 알린다", async () => {
      expect(
        await verdictOf({
          name: " ",
          phone: "123",
          grade: "7학년",
          className: "반",
        }),
      ).toEqual({
        index: 0,
        verdict: "format_error",
        reasons: ["name", "phone", "grade", "class"],
      });
    });

    test("그룹만 있고 학년과 반이 없으면 group_without_class 이다", async () => {
      expect(await verdictOf({ group: "A", grade: "", className: "" })).toEqual(
        { index: 0, verdict: "format_error", reasons: ["group_without_class"] },
      );
    });

    test("실제 고객 파일 모양: 학년 '3학년' 4행은 모두 학년 오류이고, '고3' 으로 바꾸면 신규이다", async () => {
      kit.state.rows.tenants = () => ({
        org_type: "캠퍼스",
        school_year: 2026,
      });
      kit.state.rows.class_groups = () =>
        ["ACE1", "ACE2", "Vgroup", "Mathink"].map((name, i) => ({
          id: `g${i}`,
          name,
        }));
      const customer = (grade: string) =>
        [
          ["ACE1", "1"],
          ["ACE2", "2"],
          ["Vgroup", "1"],
          ["Mathink", "1"],
        ].map(([group, className], i) => ({
          name: `가상교사${i + 1}`,
          phone: `0100000000${i + 1}`,
          grade,
          group: group as string,
          className: className as string,
        }));

      const bad = await post({ rows: customer("3학년") });
      const good = await post({ rows: customer("고3") });

      expect((bad.body as { rows: unknown[] }).rows).toEqual(
        [0, 1, 2, 3].map((index) => ({
          index,
          verdict: "format_error",
          reasons: ["grade"],
        })),
      );
      expect(
        importPreviewResponseSchema.parse(good.body).rows.map((x) => x.verdict),
      ).toEqual(["new", "new", "new", "new"]);
    });
  });

  describe("학원의 다학년 칸: '다학년' 이나 빈 학년 칸에 반이 있으면 다학년 학급이다", () => {
    beforeEach(() => {
      kit.state.rows.tenants = () => ({
        org_type: "사기업",
        school_year: 2026,
      });
    });

    const judged = async (rows: Record<string, string>[]) =>
      importPreviewResponseSchema.parse((await post({ rows })).body).rows;

    test.each(["다학년", " 다 학년 ", ""])(
      "학년 '%s' 은 유효하다",
      async (grade) => {
        expect(await judged([row({ grade })])).toEqual([
          { index: 0, verdict: "new" },
        ]);
      },
    );

    test("그 밖의 글은 학년 오류, 반 없는 '다학년' 은 반 오류이다", async () => {
      expect(
        await judged([
          row({ grade: "고4" }),
          row({ grade: "다학년", className: "" }),
        ]),
      ).toEqual([
        { index: 0, verdict: "format_error", reasons: ["grade"] },
        { index: 1, verdict: "format_error", reasons: ["class"] },
      ]);
    });

    test("학교는 '다학년' 과 빈 학년 칸이 학년 오류이다", async () => {
      kit.state.rows.tenants = () => ({ org_type: "학교", school_year: 2026 });

      expect(
        await judged([row({ grade: "다학년" }), row({ grade: "" })]),
      ).toEqual([
        { index: 0, verdict: "format_error", reasons: ["grade"] },
        { index: 1, verdict: "format_error", reasons: ["grade"] },
      ]);
    });
  });

  describe("학원의 다학년 학급과 학년 학급의 이름이 겹치면 만들 수 없다(mixed_class_conflict)", () => {
    const conflict = (index: number) => ({
      index,
      verdict: "format_error",
      reasons: ["mixed_class_conflict"],
    });
    const second = (over: Record<string, string>) =>
      row({ name: "이교사", phone: "010-3333-4444", ...over });
    const judged = async (rows: Record<string, string>[]) =>
      importPreviewResponseSchema.parse((await post({ rows })).body).rows;

    beforeEach(() => {
      kit.state.rows.tenants = () => ({
        org_type: "사기업",
        school_year: 2026,
      });
    });

    test("이번 학년도에 같은 그룹과 이름의 학년 학급이 있는 다학년 행", async () => {
      kit.state.rows.classes = () => [
        { id: "c-g", grade: "고1", group_id: null, name: "A" },
      ];

      expect(
        await judged([
          row({ grade: "다학년", className: "a" }),
          second({ grade: "", className: "B" }),
        ]),
      ).toEqual([conflict(0), { index: 1, verdict: "new" }]);
    });

    test("파일 안에서 다학년과 학년으로 갈리는 행은 모두, 그룹이 다르면 상관없다", async () => {
      kit.state.rows.class_groups = () => [{ id: "g1", name: "ACE" }];

      expect(
        await judged([
          row({ grade: "고1", className: "A" }),
          second({ grade: "", className: "A" }),
          row({
            name: "박교사",
            phone: "010-7777-8888",
            group: "ACE",
            className: "A",
          }),
        ]),
      ).toEqual([conflict(0), conflict(1), { index: 2, verdict: "new" }]);
    });

    test("이미 다학년 학급이 있으면 학년 행도 그 학급으로 가고 뒤 행은 학급 중복이다", async () => {
      kit.state.rows.classes = () => [
        { id: "c-m", grade: null, group_id: null, name: "A" },
      ];

      expect(
        await judged([
          row({ grade: "고1", className: "A" }),
          second({ grade: "", className: "A" }),
        ]),
      ).toEqual([
        { index: 0, verdict: "new" },
        { index: 1, verdict: "class_duplicate" },
      ]);
    });

    test("다른 오류로 빠지는 행은 겹침에 넣지 않는다", async () => {
      expect(
        await judged([
          row({ grade: "고1", className: "A" }),
          second({ name: "", grade: "", className: "A" }),
        ]),
      ).toEqual([
        { index: 0, verdict: "new" },
        { index: 1, verdict: "format_error", reasons: ["name"] },
      ]);
    });
  });

  test("행이 없거나 200개를 넘으면 400 이다", async () => {
    for (const rows of [[], Array.from({ length: 201 }, () => row())]) {
      const r = await post({ rows });

      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ code: "VALIDATION_FAILED" });
    }
  });

  test("담임은 403 이다", async () => {
    kit.state.actor = { ...kit.state.actor, kind: "homeroom" };

    expect((await post({ rows: [row()] })).status).toBe(403);
  });
});
