import { Navigate, Outlet, type RouteObject } from "react-router";
import {
  GoalAccessBoundary,
  GoalAccessCheckingFallback,
} from "@/components/routeGuards/RouteGuardUi";
import { PREMIUM_INBOX_PATH } from "@/lib/premiumPaths";
import {
  requireGoalAccessMiddleware,
  requireGoalOnboardingDoneMiddleware,
} from "@/lib/routeMiddleware";
import AccessGate from "@/premium/AccessGate";
import GoalReport from "@/premium/GoalReport";
import Home from "@/premium/Home";
import Materials from "@/premium/Materials";
import MyServices from "@/premium/MyServices";
import Notifications from "@/premium/Notifications";
import Overview from "@/premium/Overview";
import Popup from "@/premium/Popup";
import Report from "@/premium/Report";

// 프리미엄 사이트에 두지 않는 경로: 결제, 가격표, 이용신청, 가입, 어드민.
const CLOSED =
  /^\/(admin|checkout|pricing|payment|signup|premium-apply|mentor-apply|page\/(premium|mentor)-apply|usage-guide|service-offer)(\/|-|$)/;

// 안내 화면 없이 바로 서비스 화면을 연다(SVC-005). 이용 권한 확인은 서비스 화면이 한다.
const SERVICE_APPS: Record<string, string> = {
  "/services/learning-diagnosis": "/app/learning-diagnosis/survey",
  "/services/goal": "/app/goal",
  "/services/performance": "/app/performance",
  "/services/self-assessment": "/app/selfeval",
  "/services/research": "/app/inquiry",
  "/services/growth": "/app/growth",
};

// 목표관리 리포트는 서비스 셸 없이 열고, 접근 판정은 목표관리 경로와 같은 middleware 두 개를 건다.
const GOAL_REPORT_ROUTE: RouteObject = {
  middleware: [requireGoalAccessMiddleware],
  HydrateFallback: GoalAccessCheckingFallback,
  ErrorBoundary: GoalAccessBoundary,
  children: [
    {
      path: "/premium/my/reports/goal",
      middleware: [requireGoalOnboardingDoneMiddleware],
      HydrateFallback: GoalAccessCheckingFallback,
      ErrorBoundary: GoalAccessBoundary,
      Component: GoalReport,
    },
  ],
};

// 팝업은 문 아래에 둔다. 문이 안내 화면만 보일 때는 부르지 않는다. 컨설턴트 콘솔은 문이 여는 화면이다.
function WithPopup() {
  return (
    <>
      <Outlet />
      <Popup />
    </>
  );
}

/** 모든 화면을 이용 안내의 문 아래에 둔다(COM-002). 뿌리 레이아웃은 그대로 맨 위다. */
export function gatePremiumRoutes(routes: RouteObject[]): RouteObject[] {
  return routes.map((route) =>
    route.children
      ? {
          ...route,
          children: [
            {
              Component: AccessGate,
              children: [{ Component: WithPopup, children: route.children }],
            },
          ],
        }
      : route,
  ) as RouteObject[];
}

export function toPremiumRoutes(routes: RouteObject[]): RouteObject[] {
  return routes.flatMap((route): RouteObject[] => {
    if (route.path && CLOSED.test(route.path)) return [];

    // 첫 화면은 12칸 홈이다(HOME-001). 자료함, 정기 리포트, 옵션 서비스, MY서비스, 종합현황표는 프리미엄 사이트에만 있어 홈과 함께 둔다.
    if (route.path === "/" && !route.children) {
      return [
        { path: "/", Component: Home },
        { path: "/premium/materials", Component: Materials },
        { path: "/premium/reports", element: <Materials view="regular" /> },
        { path: "/premium/options", element: <Materials view="options" /> },
        { path: "/premium/my", Component: MyServices },
        { path: "/premium/my/reports/:service/:id", Component: Report },
        GOAL_REPORT_ROUTE,
        { path: PREMIUM_INBOX_PATH, Component: Notifications },
        { path: "/premium/overview", Component: Overview },
      ];
    }

    const app = route.path ? SERVICE_APPS[route.path] : undefined;
    if (route.path && app) {
      return [{ path: route.path, element: <Navigate to={app} replace /> }];
    }

    if (route.index || !route.children) return [route];
    const children = toPremiumRoutes(route.children);
    // 하위가 모두 빠진 경로 없는 묶음은 함께 뺀다.
    if (!children.length && !route.path) return [];
    return [{ ...route, children }];
  });
}
