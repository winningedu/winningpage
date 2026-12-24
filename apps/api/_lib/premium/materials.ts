// 올라간 자료(premium_materials) 읽기. 응답에는 저장 경로와 주소를 싣지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PremiumMaterial } from "@winning/shared/premium/materials.js";
import { PREMIUM_MATERIALS_BUCKET } from "@winning/shared/premium/materials.js";
import { mustRead } from "#api/_lib/db/must.js";
import { notFound } from "#api/_lib/hono/problem.js";

interface MaterialTarget {
  student_id: string;
  storage_path: string;
  file_name: string;
  created_at: string;
}

interface MaterialRecord {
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

const DOWNLOAD_SECONDS = 600;

const COLUMNS =
  "id, kind, item, round_id, round:premium_rounds(round), file_name, size_bytes, format, created_at";

const toMaterial = (row: MaterialRecord): PremiumMaterial => ({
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

/** 학생 한 명의 자료. 상세의 일부라 쪽을 나누지 않는다. */
export async function listMaterials(
  db: SupabaseClient,
  studentId: string,
): Promise<PremiumMaterial[]> {
  const rows = await mustRead<MaterialRecord[]>(
    db
      .from("premium_materials")
      .select(COLUMNS)
      .eq("student_id", studentId)
      .is("hidden_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: true }),
    "premium materials",
  );
  return rows.map(toMaterial);
}

/** 숨기지 않은 자료 하나. 숨겼거나 없으면 404. */
export async function findMaterial(
  db: SupabaseClient,
  id: string,
): Promise<MaterialTarget> {
  const row = await mustRead<MaterialTarget | null>(
    db
      .from("premium_materials")
      .select("student_id, storage_path, file_name, created_at")
      .eq("id", id)
      .is("hidden_at", null)
      .maybeSingle(),
    "premium material",
  );
  if (!row) throw notFound("자료");
  return row;
}

/** 요청마다 만드는 첨부 내려받기 주소. 권한은 부르는 쪽이 먼저 본다. */
export async function createDownloadUrl(
  db: SupabaseClient,
  { storage_path, file_name }: MaterialTarget,
): Promise<string> {
  const { data, error } = await db.storage
    .from(PREMIUM_MATERIALS_BUCKET)
    .createSignedUrl(storage_path, DOWNLOAD_SECONDS);
  if (error) throw new Error(`premium material url: ${error.message}`);
  // storage-js 의 download 옵션은 한글 이름을 두 번 인코딩해서 직접 붙인다.
  return `${data.signedUrl}&download=${encodeURIComponent(file_name)}`;
}

/** 지우기는 숨김이다. 저장소 파일은 탈퇴 때만 지운다. */
export async function hideMaterial(
  db: SupabaseClient,
  id: string,
): Promise<void> {
  const rows = await mustRead<{ id: string }[]>(
    db
      .from("premium_materials")
      .update({ hidden_at: new Date().toISOString() })
      .eq("id", id)
      .is("hidden_at", null)
      .select("id"),
    "premium material hide",
  );
  if (rows.length === 0) throw notFound("자료");
}

/** 숨기지 않은 자료의 응답 모양. 숨겼거나 없으면 null. */
export async function readMaterial(
  db: SupabaseClient,
  id: string,
): Promise<PremiumMaterial | null> {
  const row = await mustRead<MaterialRecord | null>(
    db
      .from("premium_materials")
      .select(COLUMNS)
      .eq("id", id)
      .is("hidden_at", null)
      .maybeSingle(),
    "premium material",
  );
  return row && toMaterial(row);
}
