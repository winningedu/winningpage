// 학생 한 명의 항목별 자료 요약. 상세의 일부라 쪽을 나누지 않고, 자료 수는 DB 에서 센다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PREMIUM_ITEMS } from "@winning/shared/premium/items.js";
import type { PremiumMaterialSummary } from "@winning/shared/premium/rounds.js";
import { mustRead } from "#api/_lib/db/must.js";

interface RoundWithMaterials {
  id: string;
  item: string;
  round: number;
  status: "등록" | "해제";
  materials: { count: number }[];
  latest: { created_at: string }[];
}

/** 숨긴 자료는 수와 날짜에서 뺀다. 옵션은 status 가 "등록"이면 신청한 것이다. */
export async function readMaterialSummary(
  db: SupabaseClient,
  studentId: string,
  schoolYear: number,
): Promise<PremiumMaterialSummary> {
  const rows = await mustRead<RoundWithMaterials[]>(
    db
      .from("premium_rounds")
      .select(
        "id, item, round, status, materials:premium_materials(count), latest:premium_materials(created_at)",
      )
      .eq("student_id", studentId)
      .eq("school_year", schoolYear)
      .is("materials.hidden_at", null)
      .is("latest.hidden_at", null)
      .order("created_at", { referencedTable: "latest", ascending: false })
      .limit(1, { referencedTable: "latest" }),
    "premium material summary",
  );
  return {
    schoolYear,
    items: PREMIUM_ITEMS.map(({ item, rounds }) => ({
      item,
      rounds: rounds.map((_, index) => {
        const round = index + 1;
        const row = rows.find((r) => r.item === item && r.round === round);
        const latest = row?.latest[0]?.created_at;
        return {
          round,
          roundId: row?.id ?? null,
          status: row?.status ?? null,
          materialCount: row?.materials[0]?.count ?? 0,
          lastUploadedAt: latest ? new Date(latest).toISOString() : null,
        };
      }),
    })),
  };
}
