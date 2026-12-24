// 자료 올리기 두 단계. 임시 버킷에 직접 올린 뒤(1, 2단계) 완료 요청이 확인하고 옮긴다(3단계).

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PROBLEM_CODE } from "@winning/shared/http/codes.js";
import {
  PREMIUM_MIME_BY_EXT,
  type PremiumUploadUrl,
} from "@winning/shared/premium/materials.js";
import {
  buildTempName,
  extensionOf,
  TMP_BUCKET,
} from "#api/_lib/admin-uploads/tmp.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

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
  if (!tempName) throw invalid("올릴 수 없는 파일 형식입니다.");
  const { data, error } = await db.storage
    .from(TMP_BUCKET)
    .createSignedUploadUrl(tempName);
  if (error) throw new Error(`premium upload url: ${error.message}`);
  return { tempName, uploadUrl: data.signedUrl };
}
