import { afterEach, expect, test, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

test.each([
  ["", false],
  ["dpl_1", true],
])("배포 id 가 %j 면 checker 존재 여부는 %s", async (id, exists) => {
  vi.stubEnv("VITE_VERCEL_DEPLOYMENT_ID", id);
  const { versionChecker } = await import("@/lib/version/runningVersion");
  expect(versionChecker !== null).toBe(exists);
});
