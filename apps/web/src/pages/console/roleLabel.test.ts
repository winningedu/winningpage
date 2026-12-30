import { describe, expect, it } from "vitest";
import {
  ADMIN_ROLE_LABEL,
  HOMEROOM_ROLE_LABEL,
  homeroomRoleLabel,
} from "@/pages/console/roleLabel";

describe("roleLabel", () => {
  it("역할 이름은 표준 용어를 쓴다", () => {
    expect(HOMEROOM_ROLE_LABEL).toBe("담임 선생님");
    expect(ADMIN_ROLE_LABEL).toBe("전체 관리자");
  });

  it("담임 역할 이름은 프리미엄 기관이면 프리미엄 컨설턴트다", () => {
    expect(homeroomRoleLabel(true)).toBe("프리미엄 컨설턴트");
    expect(homeroomRoleLabel(false)).toBe("담임 선생님");
  });
});
