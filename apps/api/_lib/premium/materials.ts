// 올라간 자료(premium_materials) 읽기. 응답에는 저장 경로와 주소를 싣지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PremiumMaterial } from "@winning/shared/premium/materials.js";
import { mustRead } from "#api/_lib/db/must.js";

interface MaterialRow {
  id: string;
  kind: PremiumMaterial["kind"];
  item: string;
  round_id: string | null;
  round: { round: number } | null;
  file_name: string;
  size_bytes: number;
  format: string;
  created_at: string;
}

const COLUMNS =
  "id, kind, item, round_id, round:premium_rounds(round), file_name, size_bytes, format, created_at";

const toMaterial = (row: MaterialRow): PremiumMaterial => ({
  id: row.id,
  kind: row.kind,
  item: row.item,
  roundId: row.round_id,
  round: row.round?.round ?? null,
  fileName: row.file_name,
  sizeBytes: row.size_bytes,
  format: row.format,
  createdAt: new Date(row.created_at).toISOString(),
});

export async function readMaterial(
  db: SupabaseClient,
  id: string,
): Promise<PremiumMaterial> {
  return toMaterial(
    await mustRead<MaterialRow>(
      db.from("premium_materials").select(COLUMNS).eq("id", id).single(),
      "premium material",
    ),
  );
}
