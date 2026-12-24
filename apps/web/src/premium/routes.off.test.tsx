// 프리미엄 표시가 꺼져 있으면 라우트 트리를 건드리지 않는다.
import { expect, it } from "vitest";
import { allRoutes, routes } from "@/App";

it("기본 사이트의 라우트는 원본 그대로다", () => {
  expect(routes).toBe(allRoutes);
});
