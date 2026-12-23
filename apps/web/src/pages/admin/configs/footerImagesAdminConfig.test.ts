import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { ADMIN_SECTION_KEYS } from "@/pages/admin/adminSectionKeys";
import {
  bannerFormToPayload,
  loadTenantOptions,
} from "@/pages/admin/configs/bannersForm";
import { mainConfigs } from "@/pages/admin/configs/main";

type Field = {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  compress?: boolean;
  folder?: string;
  cacheControl?: string;
  imageSpec?: { width?: number; height?: number; aspectOnly?: boolean };
  emptyLabel?: string;
  loadOptions?: unknown;
  help?: string;
};
type Config = {
  guideText?: string;
  title: string;
  table: string;
  order: string;
  fields: Field[];
  formToPayload?: unknown;
};

const configs = mainConfigs as unknown as Record<string, Config>;
const banners = configs.banners as Config;

describe("푸터관리 어드민 섹션", () => {
  test("footer_operator_images 를 sort_order 순으로 관리하는 config 가 있다", () => {
    const config = configs.footerImages as Config;
    expect(config).toMatchObject({
      title: "푸터관리",
      table: "footer_operator_images",
      order: "sort_order",
    });
    expect(config.fields.map((f) => [f.key, f.type, !!f.required])).toEqual([
      ["is_active", "radioBoolean", true],
      ["title", "text", true],
      ["image_url", "image", true],
      ["tenant_id", "select", false],
      ["sort_order", "number", false],
    ]);
  });

  test("목록에 이름과 순서 사이로 노출 대상 컬럼이 있고 기관 이름으로 보여 준다", () => {
    const config = configs.footerImages as Config & { columns: Field[] };
    expect(config.columns.map((c) => c.key)).toEqual([
      "image_url",
      "title",
      "tenant_id",
      "sort_order",
      "is_active",
    ]);
    const column = config.columns[2] as Field;
    expect(column.label).toBe("노출 대상");
    expect(column.emptyLabel).toBe("공통");
    expect(column.loadOptions).toBe(loadTenantOptions);
  });

  test("배너 목록에는 노출 대상 컬럼을 더하지 않는다", () => {
    for (const key of ["banners", "sideBanners"]) {
      const columns = (configs[key] as Config & { columns: Field[] }).columns;
      expect(columns.some((c) => c.loadOptions)).toBe(false);
    }
  });

  test("노출 대상은 배너와 같은 기관 선택이고 비우면 null 로 저장한다", () => {
    const config = configs.footerImages as Config;
    const field = config.fields.find((f) => f.key === "tenant_id") as Field;
    const bannerField = banners.fields.find(
      (f) => f.key === "tenant_id",
    ) as Field;
    expect(field.label).toBe("노출 대상");
    expect(field.emptyLabel).toBe("공통");
    expect(field.loadOptions).toBe(loadTenantOptions);
    expect(field.help).toBe(bannerField.help);
    expect(config.formToPayload).toBe(bannerFormToPayload);
    // 노출 시작일, 종료일이 없는 폼도 그대로 통과한다.
    expect(
      bannerFormToPayload({ title: "a", tenant_id: "", sort_order: 1 }),
    ).toEqual({ title: "a", tenant_id: null, sort_order: 1 });
  });

  test("안내 문구가 노출 대상 규칙을 설명한다", () => {
    const guide = (configs.footerImages as Config).guideText ?? "";
    expect(guide).toContain("노출 대상이 기관인 이미지");
    expect(guide).toContain("공통 이미지");
    expect(guide).toContain("순서가 가장 앞선");
    expect(guide).not.toContain("1장만");
  });

  test("이미지는 푸터 전용 폴더에 배너와 같은 캐시 설정으로 올리고, 비율만 안내한다", () => {
    const image = (configs.footerImages as Config).fields.find(
      (f) => f.key === "image_url",
    ) as Field;
    const bannerImage = banners.fields.find(
      (f) => f.key === "image_url",
    ) as Field;
    expect(image.folder).toBe("landing/footer");
    expect(image.cacheControl).toBe(bannerImage.cacheControl);
    expect(image.compress).toBe(true);
    expect(image.imageSpec).toMatchObject({
      width: 660,
      height: 250,
      aspectOnly: true,
    });
  });

  test("안내 문구가 사이트별 푸터 배경색과 권장 크기를 알려 준다", () => {
    const guide = (configs.footerImages as Config).guideText ?? "";
    expect(guide).toContain("스쿨멘토 푸터 배경은 짙은 남색");
    expect(guide).toContain("위닝에듀 푸터 배경은 연한 회색");
    expect(guide).toContain("660×250");
  });

  test("섹션 키가 메인화면 관리 키들 바로 뒤에 등록돼 있다", () => {
    const keys: readonly string[] = ADMIN_SECTION_KEYS;
    expect(keys.indexOf("footerImages")).toBe(
      keys.indexOf("mentorStrategies") + 1,
    );
  });

  test("사이드바 메인화면 관리 그룹에서 멘토스 소개 바로 뒤에 푸터관리가 있다", () => {
    const source = fs.readFileSync(
      path.resolve(import.meta.dirname, "../../Admin.tsx"),
      "utf8",
    );
    expect(source).toMatch(
      /\{ key: "mentorStrategies", label: "멘토스 소개" \},\s*\{ key: "footerImages", label: "푸터관리" \},/,
    );
  });

  test("admin_resources 메뉴 행을 넣는 데이터 SQL 이 있다", () => {
    const dataDir = path.resolve(
      import.meta.dirname,
      "../../../../../../supabase/data",
    );
    const file = fs
      .readdirSync(dataDir)
      .find((name) => name.endsWith("_admin_resources_footer_images.sql"));
    expect(file).toBeDefined();
    const sql = fs.readFileSync(path.join(dataDir, file as string), "utf8");
    expect(sql).toMatch(
      /values \('footerImages', '메인화면 관리', '푸터관리', 170, true\)/,
    );
    expect(sql).toMatch(/on conflict \(key\) do nothing/i);
    expect(sql).not.toMatch(/admin_role_resources|grant/i);
  });
});
