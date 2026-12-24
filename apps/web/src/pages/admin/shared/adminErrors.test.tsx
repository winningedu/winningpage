// @vitest-environment jsdom
// 어드민 오류 안내 문구 회귀 테스트 (QA 316 · 335).
//
// 이 파일이 지켜야 하는 계약은 둘이다.
//   1. 제약 위반은 **어느 항목** 때문인지 말한다. 못 말하면 관리자는 배너 등록에서
//      겪은 것처럼 "등록된 값이 아닌데 왜?" 로 막힌다.
//   2. 그러면서 DB 원문·실제 값은 alert 로 새지 않는다. details 의 값 부분에는
//      중복된 이름·연락처가 그대로 들어 있어 그걸 띄우면 개인정보 노출이다.

import { act, render, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Toaster, toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/http/client";
import {
  AdminChunkError,
  buildFieldLabels,
  reportAdminError,
} from "@/pages/admin/shared/adminErrors";

afterEach(() => {
  vi.restoreAllMocks();
});

// 관리자에게 보이는 토스트 문구(제목과 설명)를 이어 붙여 돌려준다.
function captureAlert(
  error: unknown,
  labels: Record<string, string> = {},
): string {
  const addSpy = vi.spyOn(toast, "add").mockReturnValue("toast-id");
  vi.spyOn(console, "error").mockImplementation(() => {});
  reportAdminError("등록 실패", error as never, labels);
  const options = addSpy.mock.calls.at(-1)?.[0];
  return `${options?.title ?? ""}: ${options?.description ?? ""}`;
}

test("오류는 window.alert 대신 토스트로 보인다", async () => {
  const alertSpy = vi.spyOn(window, "alert").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  render(<Toaster />);

  reportAdminError("등록 실패", { message: "WC035" });

  // Base UI 가 스크린리더용 사본도 렌더하므로 토스트 본체의 슬롯으로 집는다.
  await waitFor(() =>
    expect(
      document.querySelector('[data-slot="toast-title"]'),
    ).toHaveTextContent("등록 실패"),
  );
  expect(
    document.querySelector('[data-slot="toast-description"]'),
  ).toHaveTextContent("아직 승인되지 않은 환불 신청입니다.");
  expect(alertSpy).not.toHaveBeenCalled();
});

// 2026-08-31 메인 배너 관리에서 실제로 뜬 케이스. banners_seed_unique_idx 는
// 제목·강조문구·부제·이미지·버튼문구·버튼링크·순서를 통째로 묶은 **식 인덱스**라
// details 에 coalesce(...) 가 그대로 실린다.
const BANNER_DUPLICATE = {
  code: "23505",
  message:
    'duplicate key value violates unique constraint "banners_seed_unique_idx"',
  details:
    "Key (coalesce(title, ''::text), coalesce(highlight, ''::text), coalesce(sort_order, 0))=(, , 1) already exists.",
};

const BANNER_LABELS = buildFieldLabels({
  columns: [
    { key: "title", label: "제목" },
    { key: "sort_order", label: "순서" },
  ],
  fields: [
    { key: "title", label: "제목" },
    { key: "highlight", label: "강조 문구" },
    { key: "sort_order", label: "순서" },
  ],
});

test("배너 중복 — 겹친 항목 이름을 전부 말한다", () => {
  const message = captureAlert(BANNER_DUPLICATE, BANNER_LABELS);

  expect(message).toContain("「제목」");
  expect(message).toContain("「강조 문구」");
  // 순서가 진짜 원인이었는데 옛 문구는 이걸 못 알려줬다.
  expect(message).toContain("「순서」");
  expect(message).toContain("이 중 하나를 바꿔");
});

test("중복 안내에 DB 원문·실제 값이 새지 않는다", () => {
  const message = captureAlert(BANNER_DUPLICATE, BANNER_LABELS);

  expect(message).not.toContain("banners_seed_unique_idx");
  expect(message).not.toContain("duplicate key");
  expect(message).not.toContain("coalesce");
  expect(message).not.toContain("already exists");
});

test("한 칸만 겹치면 그 칸만 짚는다", () => {
  const message = captureAlert(
    {
      code: "23505",
      message:
        'duplicate key value violates unique constraint "admission_universities_name_key"',
      details: "Key (name)=(서울대학교) already exists.",
    },
    { name: "대학명" },
  );

  expect(message).toContain("「대학명」");
  expect(message).toContain("다른 값으로 바꿔");
  // 실제 값(서울대학교)은 노출하지 않는다.
  expect(message).not.toContain("서울대학교");
});

test("NOT NULL 위반은 비어 있는 칸 이름을 말한다 (QA 335)", () => {
  const message = captureAlert(
    {
      code: "23502",
      message:
        'null value in column "school_name" of relation "enrollments" violates not-null constraint',
      details: "Failing row contains (1, null, ...).",
    },
    { school_name: "학교명" },
  );

  expect(message).toContain("「학교명」");
  expect(message).not.toContain("school_name の");
  expect(message).not.toContain("not-null constraint");
});

test("라벨을 모르는 컬럼은 컬럼 이름이라도 보여준다", () => {
  const message = captureAlert(
    {
      code: "23502",
      message:
        'null value in column "weird_column" of relation "x" violates not-null constraint',
    },
    {},
  );

  expect(message).toContain("「weird_column」");
});

test("컬럼을 알아낼 수 없으면 기존 문구로 물러난다", () => {
  // details 없이 코드만 오는 경우(RPC 래핑 등).
  expect(
    captureAlert({ code: "23505", message: "duplicate key" }, {}),
  ).toContain("이미 등록된 값입니다(중복)");
  expect(captureAlert({ code: "23502", message: "null value" }, {})).toContain(
    "필수 값이 비어 있습니다",
  );
});

test("기존 WC 코드 매핑은 그대로다", () => {
  expect(captureAlert({ message: "WC035" })).toContain(
    "아직 승인되지 않은 환불 신청입니다.",
  );
  expect(
    captureAlert({ code: "23514", message: "check constraint" }),
  ).toContain("저장 조건을 벗어났습니다");
  expect(captureAlert({ message: "무슨 소린지 모를 오류" })).toContain(
    "요청을 처리하지 못했습니다",
  );
});

test("fn_create_tenant 의 최고 관리자 아님(WC067)은 한국어 안내로 바뀐다", () => {
  const text = captureAlert({ message: "not_super_admin", code: "WC067" });
  expect(text).toContain("최고 관리자만 소속을 등록할 수 있습니다.");
  expect(text).not.toContain("not_super_admin");
});

test("마지막 최고 관리자 보호(WC059)는 DB 가 주던 안내를 한국어로 보여준다", () => {
  const text = captureAlert({
    message: "최고 관리자가 1명뿐이라 강등, 정지, 삭제할 수 없다.",
    code: "WC059",
  });
  expect(text).toContain(
    "최고 관리자가 1명뿐이라 강등, 정지, 삭제할 수 없습니다. 다른 사람을 먼저 최고 관리자로 올려 주세요.",
  );
  expect(text).not.toContain("할 수 없다.");
});

test("QA 계정 쓰기 차단(WC104)은 DB 가 주던 안내를 한국어로 보여준다", () => {
  const text = captureAlert({
    message: "QA 계정이라 이 기능은 작동하지 않아요.",
    code: "WC104",
  });
  expect(text).toContain("QA 계정이라 이 기능은 작동하지 않아요.");
});

test("buildFieldLabels 는 fields 라벨을 columns 보다 우선한다", () => {
  const labels = buildFieldLabels({
    columns: [{ key: "phone", label: "전화번호" }],
    fields: [{ key: "phone", label: "연락처" }],
  });

  expect(labels.phone).toBe("연락처");
});

test("오류 토스트는 high 우선순위이고 자동으로 닫히지 않는다", () => {
  const addSpy = vi.spyOn(toast, "add").mockReturnValue("toast-id");
  vi.spyOn(console, "error").mockImplementation(() => {});

  reportAdminError("등록 실패", { message: "WC035" });

  const options = addSpy.mock.calls[0]?.[0];
  expect(options?.priority).toBe("high");
  expect(options?.timeout).toBe(0);
});

test("오류 토스트는 10초가 지나도 화면에 남는다", async () => {
  vi.useFakeTimers();
  try {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Toaster />);

    act(() => {
      reportAdminError("등록 실패", { message: "WC035" });
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(
      document.querySelector('[data-slot="toast-title"]'),
    ).toHaveTextContent("등록 실패");
  } finally {
    vi.useRealTimers();
  }
});

test("토스트에 error.message 원문과 details 는 실리지 않고 console.error 에만 남는다", () => {
  const addSpy = vi.spyOn(toast, "add").mockReturnValue("toast-id");
  const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  const error = {
    code: "99999",
    message: "relation secret_table 홍길동 010-1234-5678",
    details: "Key (phone)=(010-1234-5678) already exists.",
  };

  reportAdminError("등록 실패", error);

  const shown = JSON.stringify(addSpy.mock.calls[0]?.[0]);
  expect(shown).not.toContain("secret_table");
  expect(shown).not.toContain("홍길동");
  expect(shown).not.toContain("010-1234-5678");
  expect(errorSpy).toHaveBeenCalledWith("등록 실패", error);
});

// 서버(/api/admin/sections)가 DB 오류를 problem 으로 바꿔 보낸다. 확장 멤버 columns 로
// SQLSTATE 경로와 같은 라벨 문구를 만든다.
function apiError(
  status: number,
  code: string,
  detail: string,
  columns?: string[],
) {
  return new ApiError({
    status,
    code,
    detail,
    problem: {
      type: "about:blank",
      title: "error",
      status,
      detail,
      code,
      ...(columns ? { columns } : {}),
    },
  });
}

test("DB_UNIQUE_VIOLATION 은 컬럼 라벨이 든 23505 문구를 만든다", () => {
  const labels = { title: "제목", sort_order: "순서" };
  const generic = "이미 등록된 값입니다(중복).";
  const one = captureAlert(
    apiError(409, "DB_UNIQUE_VIOLATION", generic, ["title"]),
    labels,
  );
  const many = captureAlert(
    apiError(409, "DB_UNIQUE_VIOLATION", generic, ["title", "sort_order"]),
    labels,
  );

  expect(one).toBe(
    "등록 실패: 「제목」 값이 이미 등록돼 있습니다. 다른 값으로 바꿔 주세요.",
  );
  expect(many).toBe(
    "등록 실패: 「제목」\u00b7「순서」 조합이 이미 등록된 항목과 같습니다. 이 중 하나를 바꿔 주세요.",
  );
});

test("DB_NOT_NULL_VIOLATION 은 컬럼 라벨이 든 23502 문구를 만든다", () => {
  const message = captureAlert(
    apiError(400, "DB_NOT_NULL_VIOLATION", "필수 값이 비어 있습니다.", [
      "school_name",
    ]),
    { school_name: "학교명" },
  );

  expect(message).toBe(
    "등록 실패: 필수 값이 비어 있습니다 \u2014 「학교명」 항목을 입력해 주세요.",
  );
});

test("그 밖의 ApiError 는 서버가 쓴 detail 을 그대로 보인다", () => {
  const check = "입력값이 저장 조건을 벗어났습니다. 값을 다시 확인해 주세요.";
  expect(captureAlert(apiError(400, "DB_CHECK_VIOLATION", check, ["c"]))).toBe(
    `등록 실패: ${check}`,
  );
  expect(
    captureAlert(apiError(403, "FORBIDDEN", "이 메뉴를 쓸 권한이 없습니다.")),
  ).toBe("등록 실패: 이 메뉴를 쓸 권한이 없습니다.");
});

// 엑셀 일괄 반영은 청크 실패를 AdminChunkError 로 감싼다. 서버가 행 사유를 errors 에 담아도 화면에는 코드만 보이는 지금 문구가 그대로다.
test("청크로 감싼 검증 실패는 코드만 병기한 일반 안내를 보인다", () => {
  const cause = new ApiError({
    status: 400,
    code: "VALIDATION_FAILED",
    detail: "요청 값이 올바르지 않아요.",
    problem: {
      type: "about:blank",
      title: "Bad Request",
      status: 400,
      detail: "요청 값이 올바르지 않아요.",
      code: "VALIDATION_FAILED",
      errors: [
        { path: "items.1", message: "2번째 행: 행 형식이 올바르지 않습니다." },
      ],
    },
  });

  expect(
    captureAlert(new AdminChunkError("엑셀 적용 실패", "1~2", cause)),
  ).toBe(
    "등록 실패: 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요. (코드: VALIDATION_FAILED)",
  );
});

// 유일 index 는 아직 옛 열 tenant_id 를 알려 주고 필드 key 는 tenant_ids 다.
test("tenant_ids 이름표만 있으면 tenant_id 중복에도 그 이름표를 보인다", () => {
  const labels = buildFieldLabels({
    fields: [{ key: "tenant_ids", label: "노출 대상" }],
  });
  const message = captureAlert(
    {
      code: "23505",
      details:
        "Key (tenant_id, lower(TRIM(BOTH FROM name)))=(x, y) already exists.",
    },
    labels,
  );

  expect(message).toContain("「노출 대상」");
  expect(message).not.toContain("tenant_id");
});

test("tenant_id 이름표가 있으면 그대로 둔다", () => {
  const labels = buildFieldLabels({
    fields: [
      { key: "tenant_id", label: "대상 기관" },
      { key: "tenant_ids", label: "노출 대상" },
    ],
  });

  expect(labels.tenant_id).toBe("대상 기관");
});
