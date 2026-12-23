// POST /api/mentor-apply
//
// 멘토 지원서 제출. mentor_applications insert 를 처리한다(명세
// docs/mentor-apply-spec.md §백엔드/데이터 3). 증빙 파일은 이 요청에 실리지
// 않는다. 클라이언트가 이 요청 **이전에** POST /api/mentor-apply-upload-url 로
// signed upload URL 을 받아 Supabase Storage 에 **직접** 올려두고, 이 요청은
// 그 결과 경로만 받아 실제로 존재하는지, 크기와 형식이 맞는지 재검증한다.
// (Vercel 함수 요청 본문 4.5MB 하드 리밋을 넘는 첨부를 받으려는 2단계 구조다.)
//
// ⚠️ 이 라우트는 service_role 키를 쓴다 = RLS 를 통째로 우회한다.
// mentor_applications 와 mentor-applications 버킷에는 anon insert 정책이 **없으므로**,
// "누가 무엇을 할 수 있는지"의 판정을 DB 가 아니라 이 파일(과 mentor-apply-upload-url.ts)이
// 전부 진다. 아래 7가지를 서버에서 직접 검사한다:
//   1) phone_verifications 의 verified_at 유효성(미인증 제출 거부) + consumed_at 기록
//   2) 증빙 파일 경로 형식 검증(경로 조작 차단) + Storage 에 실제 존재하는지 확인
//   3) 실제 업로드된 객체의 크기, MIME 을 서버가 직접 읽어 화이트리스트, 상한 재검증
//   4) 저장 경로는 이 라우트가 아니라 mentor-apply-upload-url.ts 가 서버에서 생성한다
//   5) 제출 rate limit(전화번호 기준 + IP 기준)
//   6) 필수 필드 존재, 길이, 허용값 재검증(apps/api/_lib/mentor-application/fields.ts)
//   7) 필수 동의 3종 true 확인
//
// 실패는 problem 이다. code 가 옛 reason, detail 이 화면에 보일 문구이고, 어느 항목
// 문제인지는 field, 다시 시도할 수 있는 초는 retry_after 확장 멤버로 실린다.
// 성공은 { application_id } 다. code 목록은 packages/shared/apply/mentor-apply.ts 에 있다.
//
// ⚠️ 휴대폰 인증은 이 요청 **이전에** /api/send-phone-code(purpose:'mentor_apply')
//    와 /api/verify-phone-code 로 끝나 있어야 한다. 이 라우트가 consumed_at 을 소비한다.
//
// 고아 파일: 업로드 URL 을 받고 업로드까지 했지만 제출에 이르지 못하면 버킷에 아무도
// 참조하지 않는 객체가 남는다. 이 라우트는 크기, 형식 위반 객체와, 검증 뒤 insert 가
// 실패한 객체만 지운다. 정리 배치는 후속 과제다.
//
// RLS 거울: 이 쓰기는 원래도 service_role 이었다(브라우저에서 mentor_applications 로 직접 쓰지 않는다).

import {
  MENTOR_APPLY_ERROR,
  mentorApplyBody,
  type mentorApplyResponseSchema,
} from "@winning/shared/apply/mentor-apply.js";
import { isRecord } from "@winning/shared/common/isRecord.js";
import type { z } from "zod";
import { publicFactory } from "#api/_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "#api/_lib/hono/problem.js";
import { publicRoute } from "#api/_lib/hono/public.js";
import { nodeHeaders } from "#api/_lib/hono/request.js";
import { validate } from "#api/_lib/hono/validate.js";
import { validateFields } from "#api/_lib/mentor-application/fields.js";
import { assertSubmitAllowed } from "#api/_lib/mentor-application/limits.js";
import {
  BUCKET,
  verifyUploadedProof,
} from "#api/_lib/mentor-application/proof.js";
import { requireJson } from "#api/_lib/mentor-application/requireJson.js";
import { consumePhoneVerification } from "#api/_lib/mentor-application/verification.js";
import {
  getClientIp,
  isValidMobile,
  maskPhone,
  normalizePhone,
} from "#api/_lib/phoneCode.js";

type Response = z.output<typeof mentorApplyResponseSchema>;

// 요청 본문 상한. 첨부 파일이 이 요청에 실리지 않으므로 Vercel 함수 본문 하드 리밋(4.5MB)을
// 역산할 이유가 없다. 30여 개 필드가 전부 한글로 꽉 찬 최악의 경우도 문자 수 합 약 8천자,
// UTF-8 한글 3바이트로 약 24KB 라, JSON 키와 구조 오버헤드를 감안해도 8배(약 192KB) 여유면 충분하다.
const MAX_BODY_BYTES = 192 * 1024;

const guard = publicRoute({
  unhandledMessage:
    "지원서 제출 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
  logLabel: "mentor-apply",
});

export const mentorApply = publicFactory
  .createApp()
  .post(
    "/",
    guard,
    requireJson(MAX_BODY_BYTES),
    validate("json", mentorApplyBody),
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

      // IP 기준 한도와 기록에 쓴다. 헤더가 없으면 한도를 건너뛰지 않고 막는다.
      const ip = getClientIp({ headers: nodeHeaders(c) });

      if (!ip) {
        throw new ProblemError(
          400,
          "요청을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.",
          MENTOR_APPLY_ERROR.CLIENT_IP_MISSING,
        );
      }

      // verifyUploadedProof 가 위반 객체를 스스로 지우므로, 여기서 추적하는 건 "검증까지
      // 통과했는데 그 뒤(insert) 단계가 실패한" 경우뿐이다. 이때만 고아가 남는다.
      let objectPath: string | undefined;
      let objectVerified = false;

      // 이 아래로는 값싼 검사부터 비싼 검사 순으로 배치한다:
      //   rate limit(DB 카운트 조회), 필드 화이트리스트 검증(메모리), 휴대폰 인증
      //   확인(DB, 성공과 실패 불문 소비), Storage 객체 재검증(외부 API 호출), insert.
      // 인증 확인을 객체 검증보다 앞에 두는 이유는 인증 없는 공개 엔드포인트에서 비싼
      // 외부 호출을 반복시키는 값싼 공격 경로를 막기 위해서다.
      try {
        const supabase = c.var.supabaseAdmin();

        await assertSubmitAllowed(supabase, { phone, ip });

        const values = validateFields(body);

        const verifiedAt = await consumePhoneVerification(supabase, phone);

        // 인증된 번호만 여기 도달한다. 이제부터 비싼 작업(Storage 조회)을 한다.
        const proofPath = String(values.proof_file_path);
        objectPath = proofPath;

        await verifyUploadedProof(supabase, proofPath);

        objectVerified = true;

        const { data: inserted, error: insertError } = await supabase
          .from("mentor_applications")
          .insert({
            ...values,
            phone,
            phone_verified_at: verifiedAt,
            request_ip: ip,
          })
          .select("id")
          .single();

        if (insertError) throw insertError;

        return c.json({ application_id: inserted.id } satisfies Response);
      } catch (error) {
        if (error instanceof ProblemError) throw error;

        // insert 가 실패했는데 검증까지 끝낸 파일만 남으면 아무도 참조하지 않는
        // 고아가 된다. 정리 자체가 또 실패할 수 있으므로 실패해도 원래 에러 응답은
        // 그대로 낸다.
        if (objectVerified && objectPath) {
          const { error: removeError } = await c.var
            .supabaseAdmin()
            .storage.from(BUCKET)
            .remove([objectPath]);

          if (removeError) {
            console.error(
              "[mentor-apply] 고아 파일 정리 실패:",
              objectPath,
              removeError,
            );
          }
        }

        // 로그에도 번호를 그대로 남기지 않는다(phoneCode.ts maskPhone 관례).
        // 경로, 파일명 같은 내부 식별자는 응답에 넣지 않는다.
        console.error("[mentor-apply] 제출 실패:", maskPhone(phone), error);

        throw new ProblemError(
          500,
          "지원서 제출 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
          MENTOR_APPLY_ERROR.UNKNOWN,
        );
      }
    },
  )
  .all("/", methodNotAllowed("POST"));
