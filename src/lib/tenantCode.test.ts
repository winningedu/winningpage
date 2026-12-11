import { describe, expect, it } from "vitest";
import { isValidTenantCodeFormat, normalizeTenantCode } from "@/lib/tenantCode";

// 허용 알파벳 31자: 0/O/1/I/L 제외 (fn_generate_tenant_code 와 같다)
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

describe("소속코드 형식 (PRD-02#6.8)", () => {
  it("PRD-02#6.8 소속코드는 시스템이 만드는 8자 코드이고 형식이 정해져 있다: 허용 알파벳 8자는 통과한다", () => {
    expect(isValidTenantCodeFormat(ALPHABET.slice(0, 8))).toBe(true);
    expect(isValidTenantCodeFormat(ALPHABET.slice(-8))).toBe(true);
  });

  it.each([
    ["7자", "ABCDEFG"],
    ["9자", "ABCDEFGHJ"],
    ["빈 문자열", ""],
  ])("PRD-02#6.8 8자 코드: %s 는 형식 오류다", (_name, value) => {
    expect(isValidTenantCodeFormat(value)).toBe(false);
  });

  it.each(["0", "O", "1", "I", "L"])(
    "PRD-02#6.8 형식이 정해진 코드: 헷갈리는 글자 %s 가 들어가면 형식 오류다",
    (ch) => {
      expect(isValidTenantCodeFormat(`ABCDEFG${ch}`)).toBe(false);
    },
  );

  it("PRD-02#6.8 형식이 정해진 코드: 소문자, 공백, 하이픈 변형은 저장 형식으로 맞춘 뒤 판정한다", () => {
    expect(normalizeTenantCode("abcd-efgh")).toBe("ABCDEFGH");
    expect(normalizeTenantCode("ab cd efgh")).toBe("ABCDEFGH");
    expect(isValidTenantCodeFormat("abcd-2345")).toBe(true);
  });

  it("PRD-02#6.8 시스템이 만드는 8자 코드: 견본 WINN2026 같은 8자라도 O/I 가 든 글자는 통과하지 않는다", () => {
    expect(isValidTenantCodeFormat("WINN2026")).toBe(false);
  });
});
