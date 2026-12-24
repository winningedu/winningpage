// POST /api/mentor-apply-upload-url
//
// 멘토 지원서 증빙파일용 Supabase Storage **signed upload URL** 발급. 2단계
// 제출 흐름의 1단계다. 요청, 응답, code 는 packages/shared/apply/mentor-apply-upload-url.ts 와
// mentor-apply.ts 의 계약을 따른다. 성공은 { path, token, signedUrl } 이고, 파일 바이트는
// 브라우저가 signedUrl 로 직접 PUT 한다(Vercel 함수 본문 4.5MB 한도를 거치지 않는다).
// 실패는 problem 이다. code 가 옛 reason, 어느 항목인지는 field, 다시 시도할 수 있는 초는
// retry_after 확장 멤버다.
//
// ⚠️ 이 라우트가 발급하는 토큰은 **그 경로 하나에만** 유효하다. RLS insert
// 정책 없이도 업로드가 되는 이유다(mentor-applications 버킷은 비공개 유지).
// 그래서 이 라우트 자체가 "누가 업로드할 수 있는지"를 판정하는 유일한 관문이고,
// 그 판정의 핵심은 아래 2) 휴대폰 인증 확인이다. 이걸 빼면 인증 없이 누구나 버킷에
// 무제한 업로드할 수 있게 된다.
//
// 검사 순서(값싼 것부터): rate limit(in-memory), 휴대폰 인증 확인(DB 읽기,
// **소비하지 않음**), 확장자와 MIME 화이트리스트(메모리), 선언된 size 상한(메모리),
// 경로 생성, createSignedUploadUrl(외부 API 호출).
//
// RLS 거울: 이 발급은 원래도 service_role 이었다(브라우저에서 이 버킷에 직접 쓰지 않는다).

import crypto from "node:crypto";
import { MENTOR_APPLY_ERROR } from "@winning/shared/apply/mentor-apply.js";
import {
  mentorApplyUploadUrlBody,
  type mentorApplyUploadUrlResponseSchema,
  UPLOAD_URL_ERROR,
} from "@winning/shared/apply/mentor-apply-upload-url.js";
import { isRecord } from "@winning/shared/common/isRecord.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { clean } from "#api/_lib/mentor-application/fields.js";
import {
  ALLOWED_FILE_TYPES,
  BUCKET,
  MAX_FILE_BYTES,
  MAX_FILE_MB_LABEL,
  NEUTRAL_MIME_TYPES,
} from "#api/_lib/mentor-application/proof.js";
import { requireJson } from "#api/_lib/mentor-application/requireJson.js";
import { findValidPhoneVerification } from "#api/_lib/mentor-application/verification.js";
import {
  getClientIp,
  isValidMobile,
  maskPhone,
  normalizePhone,
} from "#api/_lib/phoneCode.js";

type Response = z.output<typeof mentorApplyUploadUrlResponseSchema>;

// ---------------------------------------------------------------------------
// 발급 rate limit, in-memory, best-effort
//
// 이 엔드포인트 전용 시도 기록 테이블이 없다(이번 작업 범위가 apps/api/_routes/apply/mentor-apply.ts
// 와 이 파일 두 개로 한정되어, 새 테이블, 새 공유 모듈을 만들지 않았다, 후속
// 과제로 리포트에 남긴다). 그래서 함수 인스턴스 메모리에 있는 카운터로 막는다.
// Vercel 서버리스는 콜드스타트마다, 그리고 동시 실행 인스턴스마다 메모리가
// 분리되므로 이 카운터는 **정확한 전역 상한이 아니라 완화 장치일 뿐**이다.
//
// 실질적인 남용 방어선은 이 카운터가 아니라 아래 1) 휴대폰 인증 확인이다 ,
// 인증된 번호 자체가 이미 send-phone-code.js 의 발송 rate limit(번호, IP, 전역
// 4중, phoneCode.js checkSendLimits)을 통과해야만 존재하므로, 인증되지 않은
// 요청은 이 카운터 이전에 이미 걸러진다. 이 카운터는 "인증은 됐지만 그 번호로
// 업로드 URL을 비정상적으로 반복 요청하는" 좁은 창을 완화한다.
const attemptLog = new Map<string, number[]>(); // key: timestamp(ms)[]

const UPLOAD_URL_COOLDOWN_SECONDS = 3;
const MAX_UPLOAD_URLS_PER_PHONE_HOUR = 20;
const MAX_UPLOAD_URLS_PER_IP_HOUR = 40;

function recentAttempts(key: string, windowSeconds: number) {
  const cutoff = Date.now() - windowSeconds * 1000;
  const timestamps = (attemptLog.get(key) || []).filter((t) => t > cutoff);
  attemptLog.set(key, timestamps);
  return timestamps;
}

function recordAttempt(key: string) {
  const timestamps = attemptLog.get(key) || [];
  timestamps.push(Date.now());
  attemptLog.set(key, timestamps);
}

function checkLocalRateLimit({ phone, ip }: { phone: string; ip: string }): {
  allowed: boolean;
  reason?: string;
  retryAfter?: number;
} {
  const phoneKey = `phone:${phone}`;
  const phoneHour = recentAttempts(phoneKey, 3600);

  const lastAttempt = phoneHour.at(-1);

  if (lastAttempt !== undefined) {
    const elapsed = (Date.now() - lastAttempt) / 1000;

    if (elapsed < UPLOAD_URL_COOLDOWN_SECONDS) {
      return {
        allowed: false,
        reason: UPLOAD_URL_ERROR.COOLDOWN,
        retryAfter: Math.ceil(UPLOAD_URL_COOLDOWN_SECONDS - elapsed),
      };
    }
  }

  if (phoneHour.length >= MAX_UPLOAD_URLS_PER_PHONE_HOUR) {
    return {
      allowed: false,
      reason: UPLOAD_URL_ERROR.PHONE_HOURLY_LIMIT,
      retryAfter: 3600,
    };
  }

  const ipHour = recentAttempts(`ip:${ip}`, 3600);

  if (ipHour.length >= MAX_UPLOAD_URLS_PER_IP_HOUR) {
    return {
      allowed: false,
      reason: MENTOR_APPLY_ERROR.IP_HOURLY_LIMIT,
      retryAfter: 3600,
    };
  }

  return { allowed: true };
}

const guard = publicRoute({
  unhandledMessage:
    "업로드 준비 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
  logLabel: "mentor-apply-upload-url",
});

const fileProblem = (status: number, detail: string, code: string) =>
  new ProblemError(status, detail, code, { field: "proof_file" });

export const mentorApplyUploadUrl = publicFactory
  .createApp()
  .post(
    "/",
    guard,
    requireJson(),
    validate("json", mentorApplyUploadUrlBody),
    async (c) => {
      const body = c.req.valid("json");

      if (!isRecord(body)) {
        throw new ProblemError(
          400,
          "요청 본문을 읽을 수 없습니다.",
          MENTOR_APPLY_ERROR.INVALID_PAYLOAD,
        );
      }

      const phone = normalizePhone(body.phone);

      if (!isValidMobile(phone)) {
        throw new ProblemError(
          400,
          "휴대폰 번호 형식이 올바르지 않습니다.",
          MENTOR_APPLY_ERROR.INVALID_PHONE,
          { field: "phone" },
        );
      }

      // IP 기준 한도에 쓴다. 헤더가 없으면 한도를 건너뛰지 않고 막는다.
      const ip = getClientIp({ headers: nodeHeaders(c) });

      if (!ip) {
        throw new ProblemError(
          400,
          "요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.",
          MENTOR_APPLY_ERROR.CLIENT_IP_MISSING,
        );
      }

      // 1) rate limit. 가장 값싼 검사부터. DB 를 열기 전에 반복 요청을 끊는다.
      const localLimit = checkLocalRateLimit({ phone, ip });

      if (!localLimit.allowed) {
        throw new ProblemError(
          429,
          "잠시 후 다시 시도해 주세요.",
          localLimit.reason,
          { retry_after: localLimit.retryAfter },
        );
      }

      recordAttempt(`phone:${phone}`);
      recordAttempt(`ip:${ip}`);

      const fileName = clean(body.fileName);
      const declaredType = clean(body.contentType).toLowerCase();
      const size = Number(body.size);

      try {
        const supabase = c.var.supabaseAdmin();

        // 2) 휴대폰 인증 확인. 이게 이 엔드포인트의 유일한 실질 남용 방어선이다.
        // consumed_at 을 찍지 않는다(findValidPhoneVerification 주석 참고).
        // 실제 제출(mentor-apply)에서만 소비한다.
        await findValidPhoneVerification(supabase, phone);

        // 3) 확장자와 MIME 화이트리스트. mentor-apply 와 같은 상수를 그대로 쓴다.
        if (!fileName) {
          throw fileProblem(
            400,
            "재학 증빙 서류를 첨부해 주세요.",
            MENTOR_APPLY_ERROR.FILE_REQUIRED,
          );
        }

        const extension = fileName.toLowerCase().split(".").pop() ?? "";
        const allowedMimes = ALLOWED_FILE_TYPES[extension];

        if (!fileName.includes(".") || !allowedMimes) {
          throw fileProblem(
            415,
            "PDF \u00b7 PNG \u00b7 JPG \u00b7 HWP 파일만 첨부할 수 있습니다.",
            MENTOR_APPLY_ERROR.FILE_TYPE_NOT_ALLOWED,
          );
        }

        if (
          !NEUTRAL_MIME_TYPES.includes(declaredType) &&
          !allowedMimes.includes(declaredType)
        ) {
          throw fileProblem(
            415,
            "파일 형식이 확장자와 일치하지 않습니다.",
            MENTOR_APPLY_ERROR.FILE_TYPE_NOT_ALLOWED,
          );
        }

        // 4) 선언된 size 검증. **1차 필터일 뿐이다.** 클라이언트가 실제 파일보다
        // 작게 선언하고 더 큰 파일을 PUT 할 수 있으므로, 실제 크기는 mentor-apply 의
        // verifyUploadedProof 가 제출 시 service_role 로 Storage 객체를 직접 읽어
        // 재검증한다. 여기서는 명백히 잘못된 요청만 조기에 걸러 불필요한 signed URL
        // 발급, 업로드 시도를 막는다.
        if (!Number.isFinite(size) || size <= 0) {
          throw fileProblem(
            400,
            "파일 크기 정보를 확인할 수 없습니다.",
            MENTOR_APPLY_ERROR.INVALID_PAYLOAD,
          );
        }

        if (size > MAX_FILE_BYTES) {
          throw fileProblem(
            413,
            `첨부파일은 ${MAX_FILE_MB_LABEL}MB 이하만 올릴 수 있습니다.`,
            MENTOR_APPLY_ERROR.FILE_TOO_LARGE,
          );
        }

        // 5) 경로는 서버가 생성한다. 클라이언트가 준 파일명을 경로에 쓰면 `../` 나
        // 제어문자로 다른 객체를 덮어쓰거나, 파일명 자체가 경로에 개인정보로 남는다.
        // 날짜 폴더는 어드민이 스토리지에서 눈으로 찾을 때와, 후속 과제인 고아 파일
        // 정리 배치가 보존기간을 판정할 때 쓰인다. 형식은 proof.ts 의
        // PROOF_PATH_PATTERN 과 정확히 맞아야 한다.
        const dateFolder = new Date().toISOString().slice(0, 10); // tz-literal-ok: 서버는 UTC 로 계산한다, 폴더명은 UTC 날짜다
        const objectPath = `${dateFolder}/${crypto.randomUUID()}.${extension}`;

        const { data: signed, error: signError } = await supabase.storage
          .from(BUCKET)
          .createSignedUploadUrl(objectPath);

        if (signError || !signed) {
          console.error(
            "[mentor-apply-upload-url] signed URL 발급 실패:",
            signError,
          );
          throw new ProblemError(
            500,
            "업로드 준비 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
            UPLOAD_URL_ERROR.UPLOAD_URL_FAILED,
          );
        }

        return c.json({
          path: signed.path,
          token: signed.token,
          signedUrl: signed.signedUrl,
        } satisfies Response);
      } catch (error) {
        if (error instanceof ProblemError) throw error;

        console.error(
          "[mentor-apply-upload-url] 발급 실패:",
          maskPhone(phone),
          error,
        );

        throw new ProblemError(
          500,
          "업로드 준비 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
          MENTOR_APPLY_ERROR.UNKNOWN,
        );
      }
    },
  )
  .all("/", methodNotAllowed("POST"));
