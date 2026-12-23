// 서버 섹션 레지스트리 단위 검증. 컬럼 목록은 생성된 DB 타입 파일의 Update 키와 맞춘다.

import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  getSection,
  SECTION_EXPORT_CHUNK,
  SECTION_PAGE_SIZE,
  SECTIONS,
  type SectionKey,
} from "#api/_lib/admin-sections/registry.js";

const TYPES = readFileSync(
  new URL("../../../../packages/core/db/database.types.ts", import.meta.url),
  "utf8",
);

// Tables 안의 `<table>: { Row: ... Update: { ... } }` 블록에서 Update 키만 읽는다.
function updateKeys(table: string): string[] {
  const start = TYPES.indexOf(`\n      ${table}: {\n        Row: {`);
  if (start < 0) throw new Error(`타입 파일에 ${table} 테이블이 없다`);
  const update = TYPES.indexOf("Update: {", start);
  const end = TYPES.indexOf("\n        }", update);
  return TYPES.slice(update, end)
    .split("\n")
    .slice(1)
    .map((line) => line.trim().replace(/\??:.*$/, ""))
    .filter(Boolean);
}

const PROTECTED = ["id", "created_at", "updated_at"];

describe("섹션 레지스트리", () => {
  test("범용 엔진 섹션은 33개다", () => {
    expect(Object.keys(SECTIONS)).toHaveLength(33);
  });

  test("REV-01#1.9: 오프라인 장부 enrollments 를 읽고 쓰는 섹션이 없다", () => {
    const tables = Object.values(SECTIONS).map((entry) => entry.table);
    expect(tables).not.toContain("enrollments");
  });

  test("REV-03#1.4: 환불 수기 대장 테이블 refunds 를 읽고 쓰는 섹션이 없다", () => {
    const tables = Object.values(SECTIONS).map((entry) => entry.table);
    expect(tables).not.toContain("refunds");
  });

  test("목록 크기와 내보내기 청크 상수", () => {
    expect(SECTION_PAGE_SIZE).toBe(10);
    expect(SECTION_EXPORT_CHUNK).toBe(1000);
  });

  test("getSection 은 등록된 키만 돌려주고 프로토타입 키는 거른다", () => {
    expect(getSection("notices")?.table).toBe("notices");
    for (const key of ["nope", "constructor", "__proto__", "toString", ""]) {
      expect(getSection(key)).toBeUndefined();
    }
  });

  test.each(
    Object.entries(SECTIONS) as [SectionKey, (typeof SECTIONS)[SectionKey]][],
  )(
    "%s columns 는 테이블 Update 키에서 보호 컬럼과 목록 전용 컬럼을 뺀 것과 같고 writable 은 그 부분집합이다",
    (_key, entry) => {
      if (entry.readOnly) {
        expect(entry.columns).toEqual([]);
        expect(entry.writable).toEqual([]);
        return;
      }
      expect(entry.columns).toEqual(
        expect.arrayContaining([...entry.writable]),
      );
      const expected = updateKeys(entry.table).filter(
        (column) =>
          !PROTECTED.includes(column) &&
          !(entry.listOnlyColumns ?? []).includes(column),
      );
      expect([...entry.columns].sort()).toEqual(expected.sort());
    },
  );

  test("premiumConsults writable 은 폼 필드(운영 메모, 상태, 읽기 전용 신청 정보)와 같다", () => {
    expect([...SECTIONS.premiumConsults.writable].sort()).toEqual([
      "admin_note",
      "email",
      "message",
      "name",
      "phone",
      "service",
      "status",
    ]);
  });

  test("refundRequests 는 승인 여부, 상태, 처리 결과 컬럼을 쓸 수 없다(상태는 전이 함수 전용)", () => {
    const { writable } = SECTIONS.refundRequests;
    for (const column of [
      "approval_status",
      "completed_at",
      "processed_by",
      "toss_cancel",
      "gross_amount",
      "status",
    ]) {
      expect(writable).not.toContain(column);
    }
    // 일반 수정은 없다. 관리자 메모도 전용 API 만 쓴다(REV-02-1#2.2).
    expect(writable).toEqual([]);
  });

  test("refundRequests 목록은 학생 결제 표시(student_paid)를 더한 뷰에서 읽고 그 칸은 쓰기에서 뗀다", () => {
    expect(SECTIONS.refundRequests.table).toBe("refund_requests");
    expect(SECTIONS.refundRequests.listTable).toBe(
      "admin_refund_request_entries",
    );
    expect(SECTIONS.refundRequests.listOnlyColumns).toEqual([
      "student_paid",
      "student_name",
      "tenant_name",
      "paid_amount",
      "processed_by_name",
    ]);
  });

  test("지식 DB 두 섹션은 embedding, search_text 를 쓸 수 없다", () => {
    for (const key of [
      "winningSuhaengTopicDb",
      "winningSuhaengResourceDb",
    ] as const) {
      expect(SECTIONS[key].writable).not.toContain("embedding");
      expect(SECTIONS[key].writable).not.toContain("search_text");
      expect(SECTIONS[key].columns).toContain("embedding");
    }
  });

  test("교육칼럼 섹션은 상단 배너 주소를 올리고 쓸 수 있다", () => {
    expect(SECTIONS.galleries.uploads?.banner_image_url).toEqual({
      kind: "image",
      folder: "admin",
    });
    expect(SECTIONS.galleries.columns).toContain("banner_image_url");
    expect(SECTIONS.galleries.writable).toContain("banner_image_url");
  });

  test("섹션별 특수 설정", () => {
    expect(SECTIONS.admissionSusiJungsi.fixedCategories).toEqual([
      "susi",
      "jungsi",
    ]);
    expect(SECTIONS.winningSuhaengTopicDb.fixedValues).toEqual({
      knowledge_type: "topic_pattern",
    });
    expect(SECTIONS.admissionResults.serverPaginate).toBe(true);
    expect(SECTIONS.refundRequests.listTable).toBe(
      "admin_refund_request_entries",
    );
    const metaKeys = Object.entries(SECTIONS)
      .filter(([, entry]) => entry.meta)
      .map(([key]) => key);
    expect(metaKeys).toEqual(["admissionGuidelines"]);
    const viewCountKeys = Object.entries(SECTIONS)
      .filter(([, entry]) => entry.viewCountEditable)
      .map(([key]) => key);
    expect(viewCountKeys).toEqual(["notices", "companyNews", "galleries"]);
    expect(SECTIONS.notices.shiftSortOrder).toBe(true);
    expect(SECTIONS.galleries.shiftSortOrder).toBe(false);
  });
});
