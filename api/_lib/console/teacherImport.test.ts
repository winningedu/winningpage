// loadJudgeContext 의 앞선 읽기 넷(기관, 그룹, 전화번호가 같은 교사, 이름이 같은 교사)이 함께 시작하는지 본다.
// 읽기를 미리 시작해도 확인은 원래 순서대로 해서 먼저 실패한 읽기의 오류가 나온다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, test } from "vitest";
import { RpcError } from "#api/_lib/console/teacherAccounts.js";
import { previewTeacherImport } from "#api/_lib/console/teacherImport.js";

interface Settled {
  data?: unknown;
  error?: { code: string } | null;
}

// 읽기는 시작할 때 started 에 쌓고 release 가 불러 줄 때까지 끝나지 않는다.
function deferredAdmin(answers: Record<string, Settled | undefined>) {
  const started: string[] = [];
  const releases: (() => void)[] = [];
  const read = (label: string) =>
    new Promise<Settled>((resolve) => {
      started.push(label);
      releases.push(() =>
        resolve({ data: [], error: null, ...answers[label] }),
      );
    });
  const admin = {
    from(table: string) {
      let column = "";
      const label = () => (column ? `${table}.${column}` : table);
      const chain: unknown = new Proxy(
        {},
        {
          get(_target, prop) {
            if (prop === "then") {
              return (
                resolve: (value: Settled) => unknown,
                reject: (reason: unknown) => unknown,
              ) => read(label()).then(resolve, reject);
            }
            if (prop === "maybeSingle") return () => read(label());
            return (...args: unknown[]) => {
              if (prop === "in") column = String(args[0]);
              return chain;
            };
          },
        },
      );
      return chain;
    },
  };
  return {
    admin: admin as unknown as SupabaseClient,
    started,
    releaseAll: () => {
      for (const release of releases.splice(0)) release();
    },
  };
}

const ROW = {
  name: "김교사",
  phone: "010-1234-5678",
  grade: "",
  group: "",
  className: "",
};
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("previewTeacherImport 의 판정 읽기", () => {
  test("기관, 그룹, 전화번호, 이름 읽기를 앞선 읽기가 끝나기 전에 함께 시작한다", async () => {
    const { admin, started, releaseAll } = deferredAdmin({
      tenants: { data: { org_type: "학교", school_year: 2026 } },
    });

    const preview = previewTeacherImport(admin, "tenant-1", [ROW]);
    await tick();

    expect(started).toEqual([
      "tenants",
      "class_groups",
      "teachers.phone",
      "teachers.name",
    ]);
    releaseAll();
    await expect(preview).resolves.toEqual([{ index: 0, verdict: "new" }]);
  });

  test("여러 읽기가 실패해도 앞선 읽기의 오류를 던진다", async () => {
    const { admin, releaseAll } = deferredAdmin({
      tenants: { data: { org_type: "학교", school_year: 2026 } },
      class_groups: { error: { code: "WC001" } },
      "teachers.phone": { error: { code: "WC002" } },
    });

    const preview = previewTeacherImport(admin, "tenant-1", [ROW]);
    await tick();
    releaseAll();

    await expect(preview).rejects.toMatchObject({
      constructor: RpcError,
      code: "WC001",
    });
  });
});
