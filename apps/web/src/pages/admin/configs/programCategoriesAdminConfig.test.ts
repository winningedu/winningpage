import { describe, expect, test } from "vitest";
import { mainConfigs } from "@/pages/admin/configs/main";
import { searchTenantOptions } from "@/pages/admin/configs/tenantSearch";

interface Field {
  key: string;
  label: string;
  type?: string;
  emptyLabel?: string;
  loadOptions?: unknown;
  searchOptions?: unknown;
  help?: string;
}
interface Config {
  guideText: string;
  columns: Field[];
  fields: Field[];
  formToPayload?: unknown;
}

const configs = mainConfigs as unknown as Record<string, Config>;
const config = configs.programCategories as Config;

describe("핵심 서비스 노출 대상", () => {
  test("입력란은 순서, 노출 대상, 프리미엄 배지 순서다", () => {
    expect(config.fields.map((f) => f.key).slice(-3)).toEqual([
      "sort_order",
      "tenant_ids",
      "is_premium",
    ]);
  });

  test("노출 대상은 기관을 여러 개 고르는 선택란이다", () => {
    const field = config.fields.find((f) => f.key === "tenant_ids") as Field;
    expect(field).toMatchObject({
      label: "노출 대상",
      type: "multiSelect",
      emptyLabel: "공통",
      help: "비워 두면 공통으로 모두에게 노출합니다. 본사를 고르면 로그인하지 않은 방문자와 소속 기관이 없는 회원에게, 기관을 고르면 그 기관의 소속 회원에게 노출합니다. 여러 곳을 함께 고를 수 있습니다.",
    });
    expect(field.searchOptions).toBe(searchTenantOptions);
    expect(field.loadOptions).toBeUndefined();
  });

  test("목록의 노출 대상 열은 순서 열 바로 앞이다", () => {
    const keys = config.columns.map((c) => c.key);
    expect(keys.indexOf("tenant_ids")).toBe(keys.indexOf("sort_order") - 1);
    const column = config.columns.find((c) => c.key === "tenant_ids") as Field;
    expect(column).toMatchObject({
      label: "노출 대상",
      type: "multiSelect",
      emptyLabel: "공통",
    });
    expect(column.searchOptions).toBe(searchTenantOptions);
    expect(column.loadOptions).toBeUndefined();
  });

  test("빈 대상 정리는 DB 가 하므로 저장 전에 값을 바꾸지 않는다", () => {
    expect(config.formToPayload).toBeUndefined();
  });

  test("위쪽 안내는 새 세 문장으로 시작하고 기존 안내는 남는다", () => {
    expect(
      config.guideText.startsWith(
        "랜딩 '핵심 서비스'는 한 회원에게 보이는 카드(공통 카드와 그 회원의 기관 카드)를 9개(3×3)까지 권장합니다. 10개 이상이면 다음 행으로 자연히 이어집니다. 기관 카드는 공통 카드와 함께 보입니다. ",
      ),
    ).toBe(true);
    expect(config.guideText).toContain("줄바꿈(Enter)");
    expect(config.guideText).toContain("'프리미엄 배지'를 켜면");
  });
});
