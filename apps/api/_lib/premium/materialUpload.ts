// 자료 올리기 두 단계. 임시 버킷에 직접 올린 뒤(1, 2단계) 완료 요청이 확인하고 자료 버킷에 저장한다(3단계).

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  PREMIUM_FILE_RULES,
  PREMIUM_MATERIAL_CODE,
  PREMIUM_MATERIALS_BUCKET,
  PREMIUM_MIME_BY_EXT,
  type PremiumMaterial,
  type PremiumUploadUrl,
  type premiumMaterialCreateSchema,
} from "@winning/shared/premium/materials.js";
import type { z } from "zod";
import {
  buildTempName,
  extensionOf,
  parseTempName,
  TMP_BUCKET,
  uploadExpired,
} from "#api/_lib/admin-uploads/tmp.js";
import { scheduleAfterResponse } from "#api/_lib/afterResponse.js";
import { mustRead } from "#api/_lib/db/must.js";
import { ProblemError } from "#api/_lib/hono/problem.js";
import { checkMaterialFile } from "#api/_lib/premium/materialFile.js";
import { readMaterial } from "#api/_lib/premium/materials.js";
import { sendPremiumNotifications } from "#api/_lib/premium/notify.js";
import type { Actor } from "#api/_lib/premium/types.js";

type CreateInput = z.output<typeof premiumMaterialCreateSchema>;

const TOO_LARGE = "파일이 너무 커요.";

// 임시 이름의 필드 자리에는 붙임표를 쓸 수 없다.
const uploaderKey = (userId: string) => userId.replaceAll("-", "");

const invalid = (message: string) =>
  new ProblemError(400, message, PROBLEM_CODE.VALIDATION_FAILED);

export async function createMaterialUploadUrl(
  db: SupabaseClient,
  userId: string,
  fileName: string,
): Promise<PremiumUploadUrl> {
  const ext = extensionOf(fileName);
  const tempName =
    ext &&
    Object.hasOwn(PREMIUM_MIME_BY_EXT, ext) &&
    buildTempName({
      uuid: randomUUID(),
      fieldKey: uploaderKey(userId),
      fileName,
    });
  if (!tempName) throw invalid("올릴 수 없는 파일 형식이에요.");
  const { data, error } = await db.storage
    .from(TMP_BUCKET)
    .createSignedUploadUrl(tempName);
  if (error) throw new Error(`premium upload url: ${error.message}`);
  return { tempName, uploadUrl: data.signedUrl };
}

const rejected = (message: string) =>
  new ProblemError(409, message, PREMIUM_MATERIAL_CODE.REJECTED);

const REJECTIONS: Record<string, () => ProblemError> = {
  premium_invalid_input: () => invalid("입력한 값을 확인해 주세요."),
  premium_inactive_account: () => rejected("탈퇴한 계정이에요."),
  premium_not_designated: () => rejected("프리미엄 회원이 아니에요."),
  premium_round_invalid: () => rejected("등록된 회차가 아니에요."),
  premium_material_path_taken: () =>
    rejected("이미 사용한 파일이에요. 파일을 다시 올려 주세요."),
};

function addProblem(error: { code?: string; message: string }): Error {
  if (error.code === "42501") {
    return new ProblemError(
      403,
      "이 학생의 자료를 올릴 수 없어요.",
      PROBLEM_CODE.FORBIDDEN,
    );
  }
  return (
    REJECTIONS[error.message]?.() ??
    new Error(`fn_premium_add_material: ${error.code} ${error.message}`)
  );
}

// 회차는 그 학생의 것이고 항목이 같아야 한다. DB 함수는 항목이 회차와 같은지 보지 않는다.
async function assertRound(db: SupabaseClient, input: CreateInput) {
  if (input.roundId === null) return;
  const round = await mustRead<{ id: string } | null>(
    db
      .from("premium_rounds")
      .select("id")
      .eq("id", input.roundId)
      .eq("student_id", input.studentId)
      .eq("item", input.item)
      .maybeSingle(),
    "premium round",
  );
  if (!round) throw invalid("등록된 회차가 아니에요.");
}

// 앞선 완료 요청이 이미 저장했으면 자료 버킷에 있다.
async function readUploaded(
  db: SupabaseClient,
  tempName: string,
  path: string,
) {
  const temp = await db.storage.from(TMP_BUCKET).download(tempName);
  if (temp.data) return { blob: temp.data, saved: false };
  const stored = await db.storage.from(PREMIUM_MATERIALS_BUCKET).download(path);
  if (stored.data) return { blob: stored.data, saved: true };
  throw uploadExpired();
}

async function removeTemp(db: SupabaseClient, tempName: string) {
  const { error } = await db.storage.from(TMP_BUCKET).remove([tempName]);
  // 남은 임시 파일은 정리 크론이 지운다.
  if (error) console.error("premium temp file cleanup failed", error.message);
}

// 임시 파일을 옮기지 않고 확인한 내용을 올린다. 확인 뒤에 임시 파일이 바뀌어도 저장되지 않는다.
async function saveMaterial(
  db: SupabaseClient,
  path: string,
  file: Buffer,
  contentType: string,
) {
  const bucket = db.storage.from(PREMIUM_MATERIALS_BUCKET);
  const { error } = await bucket.upload(path, file, { contentType });
  if (!error) return;
  // 이미 있으면 같은 완료 요청이 먼저 저장한 것이다.
  const { data } = await bucket.exists(path);
  if (!data) throw new Error(`premium material upload: ${error.message}`);
}

// DB 가 받지 않은 파일은 남기지 않는다. 다른 자료 행이 쓰는 파일은 지우지 않는다.
async function removeUnused(db: SupabaseClient, path: string) {
  const rows = await mustRead<{ id: string }[]>(
    db.from("premium_materials").select("id").eq("storage_path", path).limit(1),
    "premium material path",
  );
  if (rows.length > 0) return;
  const { error } = await db.storage
    .from(PREMIUM_MATERIALS_BUCKET)
    .remove([path]);
  if (error) console.error("premium material cleanup failed", error.message);
}

export async function completeMaterialUpload(
  db: SupabaseClient,
  actor: Actor,
  input: CreateInput,
): Promise<PremiumMaterial> {
  const parsed = parseTempName(input.tempName);
  if (!parsed || extensionOf(input.fileName) !== parsed.ext) {
    throw invalid("올바르지 않은 업로드예요.");
  }
  if (parsed.fieldKey !== uploaderKey(actor.userId)) {
    throw new ProblemError(
      403,
      "직접 올린 파일만 등록할 수 있어요.",
      PROBLEM_CODE.FORBIDDEN,
    );
  }
  await assertRound(db, input);

  // 한도를 넘는 파일은 메모리에 올리기 전에 거절한다. 임시 파일이 없으면 아래에서 판정한다.
  const { data: info } = await db.storage.from(TMP_BUCKET).info(input.tempName);
  if ((info?.size ?? 0) > PREMIUM_FILE_RULES[input.kind].maxBytes) {
    await removeTemp(db, input.tempName);
    throw invalid(TOO_LARGE);
  }

  // 같은 완료 요청은 같은 경로가 된다.
  const path = `${input.studentId.toLowerCase()}/${parsed.uuid}.${parsed.ext}`;
  const { blob, saved } = await readUploaded(db, input.tempName, path);
  const file = Buffer.from(await blob.arrayBuffer());
  const problem = checkMaterialFile(input.kind, input.fileName, file);
  if (problem) {
    if (!saved) await removeTemp(db, input.tempName);
    throw invalid(
      problem === "size" ? TOO_LARGE : "올릴 수 없는 파일 형식이에요.",
    );
  }
  if (!saved) {
    const ext = parsed.ext as keyof typeof PREMIUM_MIME_BY_EXT;
    await saveMaterial(db, path, file, PREMIUM_MIME_BY_EXT[ext]);
    await removeTemp(db, input.tempName);
  }

  const { data, error } = await db.rpc("fn_premium_add_material", {
    p_actor: actor.userId,
    p_ip: actor.ip,
    p_student: input.studentId,
    p_kind: input.kind,
    p_round: input.roundId,
    p_item: input.item,
    p_file_name: input.fileName,
    p_storage_path: path,
    p_size_bytes: file.length,
    p_format: parsed.ext,
  });
  if (error) {
    const problem = addProblem(error);
    // 거절이 분명할 때만 지운다. 연결이 끊긴 것이면 같은 요청이 이 파일로 이어서 끝난다.
    if (problem instanceof ProblemError) await removeUnused(db, path);
    throw problem;
  }
  // 새 자료일 때만 채워지는 알림 행에 보낸다. 응답에는 싣지 않는다.
  scheduleAfterResponse(() =>
    sendPremiumNotifications(db, data[0].notification_ids),
  );
  // DB 함수는 같은 경로면 앞 행을 돌려준다. 다른 내용의 요청이면 성공으로 보이지 않게 한다.
  const material = await readMaterial(db, data[0].material_id);
  if (
    !material ||
    material.kind !== input.kind ||
    material.item !== input.item ||
    material.roundId !== (input.roundId?.toLowerCase() ?? null)
  ) {
    throw addProblem({ message: "premium_material_path_taken" });
  }
  return material;
}
