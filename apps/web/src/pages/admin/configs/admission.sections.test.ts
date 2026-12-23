import { describe, expect, test } from "vitest";
import { HWP_SECTION_ORDER } from "@/lib/admissionParsing";
import { admissionConfigs } from "@/pages/admin/configs/admission";

// AdminEngine 은 섹션 라벨이 없는 group 을 키 그대로 보이지 않는다. 그래서 모집요강
// 설정의 group 은 모두 라벨이 있는 섹션 키여야 한다.
describe("모집요강 설정의 섹션 group", () => {
  test("모든 group 이 HWP_SECTION_ORDER 의 섹션 키다", () => {
    const groups = Object.values(admissionConfigs).flatMap((config) =>
      (config.fields ?? []).flatMap((field) =>
        field.group ? [field.group] : [],
      ),
    );
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) expect(HWP_SECTION_ORDER).toContain(group);
  });
});
