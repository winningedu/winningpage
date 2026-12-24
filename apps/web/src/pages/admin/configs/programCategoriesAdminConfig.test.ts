import { describe, expect, test } from "vitest";
import {
  bannerFormToPayload,
  loadTenantOptions,
} from "@/pages/admin/configs/bannersForm";
import { mainConfigs } from "@/pages/admin/configs/main";

interface Field {
  key: string;
  label: string;
  type?: string;
  emptyLabel?: string;
  loadOptions?: unknown;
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
const bannerField = (configs.banners as Config).fields.find(
  (f) => f.key === "tenant_id",
) as Field;

describe("핵심 서비스 노출 대상", () => {
  test("입력란은 순서, 노출 대상, 프리미엄 배지 순서다", () => {
    expect(config.fields.map((f) => f.key).slice(-3)).toEqual([
      "sort_order",
      "tenant_id",
      "is_premium",
    ]);
  });

  test("노출 대상은 배너와 같은 기관 선택란이다", () => {
    const field = config.fields.find((f) => f.key === "tenant_id") as Field;
    expect(field).toMatchObject({
      label: "노출 대상",
      type: "select",
      emptyLabel: "공통",
      help: bannerField.help,
    });
    expect(field.loadOptions).toBe(loadTenantOptions);
  });

  test("목록의 노출 대상 열은 순서 열 바로 앞이다", () => {
    const keys = config.columns.map((c) => c.key);
    expect(keys.indexOf("tenant_id")).toBe(keys.indexOf("sort_order") - 1);
    const column = config.columns.find((c) => c.key === "tenant_id") as Field;
    expect(column).toMatchObject({ label: "노출 대상", emptyLabel: "공통" });
    expect(column.loadOptions).toBe(loadTenantOptions);
  });

  test("공통을 고르면 null 로 저장한다", () => {
    expect(config.formToPayload).toBe(bannerFormToPayload);
    expect(bannerFormToPayload({ name: "a", tenant_id: "" })).toEqual({
      name: "a",
      tenant_id: null,
    });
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
