// POST /api/create-consult-request  { name, phone, email, service, message, agree }
//
// 프리미엄 이용신청 페이지의 "상담 신청" 저장.
//
// service_role로만 접근하는 이유
//   sql/48_premium_consult.sql 은 anon/authenticated insert 정책을 열지
//   않았다. Supabase Data API에 요청 제한이 없어 anon insert를 열면
//   스팸 유입을 DB 레이어에서 막을 수단이 없기 때문이다. 저장은 반드시
//   이 서버 함수를 거친다.
//
// 여기가 최종 방어선이다. 클라이언트(PremiumApply.tsx) 검증은 UX용일
// 뿐 신뢰하지 않는다.

import type { z } from "zod";
import {
  CONSULT_REQUEST_ERROR,
  createConsultRequestBody,
  type createConsultRequestResponseSchema,
} from "../../../shared/apply/create-consult-request.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import { notifyConsultReceived } from "../../_lib/consult/notify.js";
import { USAGE_GUIDE_SERVICE_OPTIONS } from "../../_lib/consult/usageGuideServices.js";
import { publicFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed, ProblemError } from "../../_lib/hono/problem.js";
import { publicRoute } from "../../_lib/hono/public.js";
import { nodeHeaders } from "../../_lib/hono/request.js";
import { validate } from "../../_lib/hono/validate.js";
import { takeIpAttempt } from "../../_lib/ipAttempt.js";
import { getClientIp } from "../../_lib/phoneCode.js";
import { assertNotQaRequester } from "../../_lib/qaAccount.js";
import { isSchoolmentorSite } from "../../_lib/site.js";

type Response = z.output<typeof createConsultRequestResponseSchema>;

interface ConsultInput {
  name: string;
  phone: string;
  email: string;
  service: string;
  message: string;
}

// PremiumApply.tsx PREMIUM_SERVICE_OPTIONS 와 글자 단위로 동일해야 한다.
// 목록 밖 값은 위조된 요청으로 보고 거절한다.
const PREMIUM_SERVICE_OPTIONS = [
  "대입컨설팅 프로그램",
  "특목고입학 프로그램",
  "대학원입학 프로그램",
  "해외명문대 진학컨설팅",
  "국제학교 학습관리",
  "국제・해외고 국내대 입학컨설팅",
];

// 스쿨멘토는 이용안내 화면(UsageGuide.tsx)의 선택지를 쓴다. 두 사이트가 같은 테이블 구조를
// 각자의 DB에 두므로 저장 위치와 어드민 화면은 같고 선택지만 사이트별이다.
function getServiceOptions(): readonly string[] {
  return isSchoolmentorSite()
    ? USAGE_GUIDE_SERVICE_OPTIONS
    : PREMIUM_SERVICE_OPTIONS;
}

const NAME_MAX_LENGTH = 40;
const EMAIL_MAX_LENGTH = 100;
const MESSAGE_MAX_LENGTH = 1000;

// 정상 사용은 한 번 제출하고 끝난다. 같은 번호로 이 안에 재요청이
// 오면 중복 제출, 도배로 본다.
const DUPLICATE_WINDOW_SECONDS = 60;

// 한 사람이 상담을 하루에 여러 번 신청할 일은 드물다. 같은 IP 에서 1시간에 5번이면 도배로 본다.
const CONSULT_IP_LIMIT = {
  scope: "consult_request",
  max: 5,
  windowSeconds: 3600,
};

function clean(value: unknown) {
  return String(value ?? "").trim();
}

// 하이픈 제거 후 숫자만 남긴 값이 9~13자리인지. 서비스 전화/국제번호까지
// 폭넓게 받되 명백히 짧거나 긴 값은 거른다.
function isValidPhoneDigits(digits: string) {
  return /^[0-9]{9,13}$/.test(digits);
}

// 형식 검증기를 새로 들이지 않고 '@' 앞뒤 존재, 공백 없음만 보는
// 최소 검사다. 실제 유효성은 상담 연락 시 확인된다.
function isValidEmail(value: string) {
  return /^\S+@\S+$/.test(value);
}

/** 항목 순서대로 보고 처음 어긋난 항목을 400 으로 돌려준다. 통과하면 저장할 값을 준다. */
function readInput(
  body: z.output<typeof createConsultRequestBody>,
): ConsultInput | ProblemError {
  const name = clean(body.name);
  if (!name || name.length > NAME_MAX_LENGTH) {
    return new ProblemError(
      400,
      "이름을 정확히 입력해 주세요.",
      CONSULT_REQUEST_ERROR.INVALID_NAME,
    );
  }

  const phoneInput = clean(body.phone);
  if (!phoneInput || !/^[0-9-]+$/.test(phoneInput)) {
    return new ProblemError(
      400,
      "휴대폰 번호 형식이 올바르지 않습니다.",
      CONSULT_REQUEST_ERROR.INVALID_PHONE,
    );
  }
  const phone = phoneInput.replace(/-/g, "");
  if (!isValidPhoneDigits(phone)) {
    return new ProblemError(
      400,
      "휴대폰 번호 형식이 올바르지 않습니다.",
      CONSULT_REQUEST_ERROR.INVALID_PHONE,
    );
  }

  const email = clean(body.email);
  if (email && (email.length > EMAIL_MAX_LENGTH || !isValidEmail(email))) {
    return new ProblemError(
      400,
      "이메일 형식이 올바르지 않습니다.",
      CONSULT_REQUEST_ERROR.INVALID_EMAIL,
    );
  }

  const service = clean(body.service);
  if (!getServiceOptions().includes(service)) {
    return new ProblemError(
      400,
      "상담 분야를 선택해 주세요.",
      CONSULT_REQUEST_ERROR.INVALID_SERVICE,
    );
  }

  const message = clean(body.message);
  if (message.length > MESSAGE_MAX_LENGTH) {
    return new ProblemError(
      400,
      "문의 내용은 1000자 이내로 입력해 주세요.",
      CONSULT_REQUEST_ERROR.MESSAGE_TOO_LONG,
    );
  }

  if (body.agree !== true) {
    return new ProblemError(
      400,
      "개인정보 수집\u00b7이용에 동의해 주세요.",
      CONSULT_REQUEST_ERROR.AGREEMENT_REQUIRED,
    );
  }

  return { name, phone, email, service, message };
}

const guard = publicRoute({
  unhandledMessage: "상담 신청 처리 중 오류가 발생했습니다.",
  logLabel: "create-consult-request",
});

export const createConsultRequest = publicFactory
  .createApp()
  .post("/", guard, validate("json", createConsultRequestBody), async (c) => {
    const supabase = c.var.supabaseAdmin();

    // 접수된 상담은 실제 상담원이 연락한다. 토큰이 있고 QA 계정이면 접수하지 않는다.
    // 확인은 먼저 시작해 두고, QA 403 이 입력 400 보다 먼저 나가도록 결과는 400 앞에서 본다.
    const qaCheck = startEarly(
      assertNotQaRequester(supabase, { headers: nodeHeaders(c) }),
    );

    const input = readInput(c.req.valid("json"));
    if (input instanceof ProblemError) {
      await qaCheck;
      throw input;
    }

    // serverless라 인스턴스별 메모리 카운터는 무의미하다. DB 조회로
    // 최근 제출 여부를 직접 확인한다. QA 확인과 함께 시작한다.
    const since = new Date(
      Date.now() - DUPLICATE_WINDOW_SECONDS * 1000,
    ).toISOString();
    const duplicateRead = startEarly(
      supabase
        .from("premium_consult_requests")
        .select("id", { count: "exact", head: true })
        .eq("phone", input.phone)
        .gte("created_at", since),
    );

    await qaCheck;

    const ip = getClientIp({ headers: nodeHeaders(c) });
    if (!ip) {
      throw new ProblemError(
        400,
        "요청 위치를 확인할 수 없어요.",
        CONSULT_REQUEST_ERROR.CLIENT_IP_MISSING,
      );
    }

    try {
      // 번호를 바꿔 가며 도배하는 것은 같은 번호 60초 검사로 못 막는다. IP 당 1시간 5회로 센다.
      if (!(await takeIpAttempt(supabase, ip, CONSULT_IP_LIMIT))) {
        throw new ProblemError(
          429,
          "상담 신청이 많아 잠시 막혔어요. 1시간 뒤 다시 시도해 주세요.",
          CONSULT_REQUEST_ERROR.RATE_LIMITED,
        );
      }

      const { count, error: dupError } = await duplicateRead;

      if (dupError) throw dupError;

      if ((count || 0) > 0) {
        throw new ProblemError(
          429,
          "잠시 후 다시 시도해 주세요.",
          CONSULT_REQUEST_ERROR.DUPLICATE_REQUEST,
        );
      }

      // status는 기본값('new')에 맡긴다. 명시적으로 넣지 않는다.
      const { data: saved, error: insertError } = await supabase
        .from("premium_consult_requests")
        .insert(input)
        .select("id, created_at")
        .single();

      if (insertError) throw insertError;

      // 담당자 알림은 저장 뒤의 부가 일이다(결정 25). 실패해도 접수는 성공으로 답한다.
      try {
        await notifyConsultReceived(supabase, {
          route: "consultRequest",
          table: "premium_consult_requests",
          rowId: saved.id,
          applicantName: input.name,
          receivedAt: saved.created_at,
          authorId: null,
        });
      } catch (error) {
        console.error(
          "[create-consult-request] 담당자 알림 오류:",
          error instanceof Error ? error.name : "unknown",
        );
      }

      return c.json({} satisfies Response);
    } catch (error) {
      if (error instanceof ProblemError) throw error;
      console.error("[create-consult-request] 오류:", error);
      throw new ProblemError(
        500,
        "상담 신청 처리 중 오류가 발생했습니다.",
        CONSULT_REQUEST_ERROR.UNKNOWN,
      );
    }
  })
  .all("/", methodNotAllowed("POST"));
