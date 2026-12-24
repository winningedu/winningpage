import type { RouteObject } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

// 경로를 가진 라우트를 깊이 우선으로 찾는다. 함께 돌려주는 ancestors 는 바깥부터의 조상 라우트다.
function findRoute(
  routes: RouteObject[],
  path: string,
  ancestors: RouteObject[] = [],
): { route: RouteObject; ancestors: RouteObject[] } | undefined {
  for (const route of routes) {
    if (route.path === path) return { route, ancestors };
    const found = findRoute(route.children ?? [], path, [...ancestors, route]);
    if (found) return found;
  }
  return undefined;
}

// authRoutes 는 모듈 로드 때 사이트 플래그로 학생 가입 화면을 고른다.
// 값을 바꿔 다시 검증하려면 모듈을 새로 평가해야 한다.
async function loadStudentSignupRoute(schoolSignup: boolean) {
  vi.resetModules();
  vi.doMock("@/config/site", () => ({
    site: { features: { schoolSignup } },
  }));
  const { default: authRoutes } = await import("@/routes/authRoutes");
  const route = findRoute(authRoutes, "/signup/student")?.route;
  return {
    Component: route?.Component,
    SchoolSignup: (await import("@/pages/signup/school/SchoolSignup")).default,
    StudentForm: (await import("@/pages/signup/StudentForm")).default,
  };
}

afterEach(() => {
  vi.doUnmock("@/config/site");
});

describe("authRoutes /signup/student", () => {
  it("학교 가입 사이트는 학교 가입 화면을 쓴다", async () => {
    const { Component, SchoolSignup } = await loadStudentSignupRoute(true);

    expect(Component).toBe(SchoolSignup);
  });

  it("위닝은 기존 학생 가입 폼을 쓴다", async () => {
    const { Component, StudentForm } = await loadStudentSignupRoute(false);

    expect(Component).toBe(StudentForm);
  });
});

describe("authRoutes 위닝식 학생 가입 경로", () => {
  const winningOnlyPaths = [
    "/signup/student/birth",
    "/signup/student/under14/verify",
    "/signup/student/under14",
  ];

  async function loadRoute(schoolSignup: boolean, path: string) {
    vi.resetModules();
    vi.doMock("@/config/site", () => ({
      site: { features: { schoolSignup } },
    }));
    const { default: authRoutes } = await import("@/routes/authRoutes");
    return findRoute(authRoutes, path)?.route;
  }

  async function redirectOf(route: Awaited<ReturnType<typeof loadRoute>>) {
    const loader = route?.loader as (() => Response) | undefined;
    return loader?.();
  }

  it.each(winningOnlyPaths)(
    "학교 가입 사이트는 %s 를 학교 가입 화면으로 돌려보낸다",
    async (path) => {
      const response = await redirectOf(await loadRoute(true, path));

      expect(response?.status).toBe(302);
      expect(response?.headers.get("Location")).toBe("/signup/student");
    },
  );

  it.each(winningOnlyPaths)("위닝은 %s 를 그대로 연다", async (path) => {
    const route = await loadRoute(false, path);

    expect(route?.loader).toBeUndefined();
    expect(route?.Component).toBeDefined();
  });
});

describe("authRoutes 카카오 가입 방법 선택", () => {
  it("/signup/method 는 가입 흐름 상태와 가입 오픈 게이트 안에 있다", async () => {
    vi.resetModules();
    vi.doMock("@/config/site", () => ({
      site: { features: { schoolSignup: false } },
    }));
    const { default: authRoutes } = await import("@/routes/authRoutes");
    const found = findRoute(authRoutes, "/signup/method");

    expect(found?.route.Component).toBe(
      (await import("@/pages/signup/Method")).default,
    );
    expect(found?.ancestors.some((route) => route.middleware)).toBe(true);
  });
});

describe("authRoutes 카카오 결과 화면", () => {
  it("/login/kakao 는 가입 흐름 상태 안에 있되 가입 오픈 게이트 밖에 있다", async () => {
    vi.resetModules();
    vi.doMock("@/config/site", () => ({
      site: { features: { schoolSignup: false } },
    }));
    const { default: authRoutes } = await import("@/routes/authRoutes");
    const found = findRoute(authRoutes, "/login/kakao");
    const method = findRoute(authRoutes, "/signup/method");

    expect(found?.route.Component).toBe(
      (await import("@/pages/login/KakaoLanding")).default,
    );
    expect(found?.ancestors.some((route) => route.middleware)).toBe(false);
    expect(found?.ancestors[0]).toBe(method?.ancestors[0]);
  });
});

describe("authRoutes 카카오 연결 화면", () => {
  it("/login/kakao/link 는 최상위 라우트로 가입 흐름 상태와 가입 오픈 게이트 밖에 있다", async () => {
    vi.resetModules();
    vi.doMock("@/config/site", () => ({
      site: { features: { schoolSignup: false } },
    }));
    const { default: authRoutes } = await import("@/routes/authRoutes");
    const found = findRoute(authRoutes, "/login/kakao/link");

    expect(found?.route.Component).toBe(
      (await import("@/pages/login/KakaoLink")).default,
    );
    expect(found?.ancestors).toEqual([]);
  });
});
