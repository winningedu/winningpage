// 멘토 지원서 증빙 파일 규칙. 저장 버킷, 허용 형식과 상한, 경로 형식, 업로드된 객체 재검증.
// 업로드 주소 발급(mentor-apply-upload-url)과 제출(mentor-apply)이 같은 상수를 쓴다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { MENTOR_APPLY_ERROR } from "@winning/shared/apply/mentor-apply.js";
import { ProblemError } from "#api/_lib/hono/problem.js";

export const BUCKET = "mentor-applications";

// 첨부 상한. (구)버전은 base64 본문이 Vercel 4.5MB 벽에 걸려 이 값을 3.2MB 로
// 낮춰야 했지만, 파일이 Storage 로 직접 업로드되는 지금은 그 제약이 없다.
//
// 값은 100MB(시안 원문)가 아니라 **50MB** 다, Supabase 프로젝트 전역 Storage
// 업로드 상한을 실측(Management API `/v1/projects/{ref}/config/storage`)한
// 결과 dev, 운영 둘 다 `fileSizeLimit: 52428800`(50MB) 였고, 버킷
// file_size_limit 을 얼마로 걸든 그보다 먼저 전역 상한이 막는다. 100MB 를
// 쓰려면 요금제 확인 + 전역 상한 상향이 선행돼야 하므로, 증빙서류 용도로는
// 50MB 로 충분하다는 판단 하에 상향 대신 50MB 정렬을 사용자 승인 하에 택했다
// (2026-08-10 확정, docs/mentor-apply-spec.md §0-1 결정 로그 / §미해결 42, 44).
// FileDropzone.jsx 의 DEFAULT_MAX_SIZE_BYTES(클라이언트 UX 용, 번들 분리로
// 이 상수를 import 하지 않고 별도로 든다)와 반드시 같은 값을 유지할 것.
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_FILE_MB_LABEL = "50";

// 확장자, 허용 MIME. 확장자만 보면 파일명을 바꿔 우회되고, MIME 만 보면 브라우저가
// 값을 안 채워주는 경우(특히 .hwp)를 전부 막게 되므로 둘 다 본다.
export const ALLOWED_FILE_TYPES: Record<string, string[]> = {
  pdf: ["application/pdf"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  // 한컴오피스는 OS, 브라우저마다 MIME 이 제각각이다. 어느 것도 표준이 아니라 알려진
  // 값을 모두 받는다.
  hwp: [
    "application/x-hwp",
    "application/haansofthwp",
    "application/vnd.hancom.hwp",
    "application/hwp",
  ],
};

// 브라우저가 MIME 을 판정하지 못하면 '' 또는 octet-stream 을 준다. 이때는 확장자
// 판정만으로 통과시킨다, 여기서 막으면 정상 .hwp 제출이 통째로 거절된다.
export const NEUTRAL_MIME_TYPES = ["", "application/octet-stream"];

// 증빙 파일 저장 경로 형식. apps/api/_routes/apply/mentor-apply-upload-url.ts 가 만드는 형식과 정확히
// 일치해야 한다, `YYYY-MM-DD/<uuid>.<확장자>`. 클라이언트가 이 값을 그대로 돌려
// 보내므로, 전체 문자열이 이 패턴과 정확히 일치하지 않으면 무조건 거부한다, 이
// 정규식 자체가 `../`, 슬래시 삽입 같은 경로 조작의 차단선이다.
export const PROOF_PATH_PATTERN = new RegExp(
  `^\\d{4}-\\d{2}-\\d{2}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(${Object.keys(
    ALLOWED_FILE_TYPES,
  ).join("|")})$`,
);

/**
 * 클라이언트가 이미 Storage 에 올려둔 증빙 파일을 서버가 직접 재검증한다.
 *
 * proof_file_path 는 FIELD_SPECS(PROOF_PATH_PATTERN)에서 형식이 이미 걸러진
 * 뒤라 여기 도달한 시점엔 경로 조작 여지가 없다. 이 함수가 하는 일은 그
 * 경로에 실제로 객체가 있는지, 그리고 **클라이언트가 upload-url 발급 시 선언한
 * size/contentType 이 아니라 Storage 가 실제로 들고 있는 값**으로 상한, 화이트
 * 리스트를 다시 검사하는 것이다, 선언값은 거짓말할 수 있어 믿지 않는다.
 *
 * 위반(크기 초과, 형식 불일치)이면 그 객체를 지운다. 존재하지 않으면(=업로드
 * URL만 받고 실제 업로드는 안 한 경우) 지울 것이 없으니 그냥 거절한다.
 */
export async function verifyUploadedProof(
  supabase: SupabaseClient,
  path: string,
): Promise<void> {
  const extension = (path.split(".").pop() ?? "").toLowerCase();
  const allowedMimes = ALLOWED_FILE_TYPES[extension] ?? [];

  const { data: info, error: infoError } = await supabase.storage
    .from(BUCKET)
    .info(path);

  if (infoError || !info) {
    throw new ProblemError(
      400,
      "첨부파일 업로드가 확인되지 않았습니다. 다시 첨부해 주세요.",
      MENTOR_APPLY_ERROR.FILE_NOT_UPLOADED,
      { field: "proof_file" },
    );
  }

  const size = Number(info.size ?? info.metadata?.size ?? 0);
  const contentType = String(
    info.contentType ?? info.metadata?.mimetype ?? "",
  ).toLowerCase();

  const sizeOk = Number.isFinite(size) && size > 0 && size <= MAX_FILE_BYTES;
  const typeOk =
    NEUTRAL_MIME_TYPES.includes(contentType) ||
    allowedMimes.includes(contentType);

  if (sizeOk && typeOk) return;

  const { error: removeError } = await supabase.storage
    .from(BUCKET)
    .remove([path]);

  if (removeError) {
    console.error("[mentor-apply] 위반 첨부파일 정리 실패:", path, removeError);
  }

  if (!sizeOk) {
    throw new ProblemError(
      413,
      `첨부파일은 ${MAX_FILE_MB_LABEL}MB 이하만 올릴 수 있습니다.`,
      MENTOR_APPLY_ERROR.FILE_TOO_LARGE,
      { field: "proof_file" },
    );
  }

  throw new ProblemError(
    415,
    "파일 형식이 확장자와 일치하지 않습니다.",
    MENTOR_APPLY_ERROR.FILE_TYPE_NOT_ALLOWED,
    { field: "proof_file" },
  );
}
