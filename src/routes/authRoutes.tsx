import type { RouteObject } from "react-router";
import { Outlet, redirect } from "react-router";
import { site } from "@/config/site";
import { SignupProvider } from "@/context/SignupContext";
import { requireSignupEnabledMiddleware } from "@/lib/routeMiddleware";
import FindAccount from "@/pages/FindAccount";
import FindPassword from "@/pages/FindPassword";
import Login from "@/pages/Login";
import KakaoLanding from "@/pages/login/KakaoLanding";
import KakaoLink from "@/pages/login/KakaoLink";
import ResetPassword from "@/pages/ResetPassword";
// 회원가입 플로우(§5.2) — 유형 선택 → 생년월일 → 학생/학부모 분기 폼 → 완료/온보딩
import MemberType from "@/pages/signup/MemberType";
import Method from "@/pages/signup/Method";
import InviteChild from "@/pages/signup/parent/InviteChild";
import InviteDone from "@/pages/signup/parent/InviteDone";
import LinkChoice from "@/pages/signup/parent/LinkChoice";
import LinkCode from "@/pages/signup/parent/LinkCode";
import LinkDone from "@/pages/signup/parent/LinkDone";
import ParentForm from "@/pages/signup/parent/ParentForm";
import ParentHome from "@/pages/signup/parent/ParentHome";
import StudentBirth from "@/pages/signup/StudentBirth";
import StudentComplete from "@/pages/signup/StudentComplete";
import StudentForm from "@/pages/signup/StudentForm";
import SchoolSignup from "@/pages/signup/school/SchoolSignup";
import Under14Form from "@/pages/signup/Under14Form";
import Under14Verify from "@/pages/signup/Under14Verify";

// /signup 하위 라우트 전용 컨텍스트 경계 — 유형 선택부터 완료/온보딩까지 단계 간 데이터
// (memberType/birthDate/폼데이터/인증 상태)를 SignupProvider(§5.3)로 공유한다.
function SignupFlowLayout() {
  return (
    <SignupProvider>
      <Outlet />
    </SignupProvider>
  );
}

// 로그인·회원가입 리뉴얼(§5.2) — 헤더/푸터 포함 풀 페이지가 시안 확정이므로
// SiteLayout 안으로 편입(구 Login.jsx/Signup.jsx의 pt-16 보정 관례 그대로 재사용).
// 위닝식 학생 가입 단계(생년월일, 14세 미만)는 스쿨멘토에서 열지 않는다. 스쿨멘토 학생은
// 소속 확인과 이메일 인증을 거치는 학교 가입(/signup/student)으로만 가입한다.
const winningStudentGate: Pick<RouteObject, "loader"> = site.features
  .schoolSignup
  ? { loader: () => redirect("/signup/student") }
  : {};

// 가입 오픈 게이트 안의 가입 단계들.
const signupRoutes: RouteObject[] = [
  { path: "/signup", Component: MemberType },
  // 유형 선택 뒤 카카오로 가입할지 이메일로 가입할지 고른다(copy.md 1절).
  { path: "/signup/method", Component: Method },
  {
    path: "/signup/student/birth",
    Component: StudentBirth,
    ...winningStudentGate,
  },
  // 스쿨멘토는 소속 확인 5단계 가입, 위닝은 기존 폼(features.schoolSignup).
  {
    path: "/signup/student",
    Component: site.features.schoolSignup ? SchoolSignup : StudentForm,
  },
  {
    path: "/signup/student/under14/verify",
    Component: Under14Verify,
    ...winningStudentGate,
  },
  {
    path: "/signup/student/under14",
    Component: Under14Form,
    ...winningStudentGate,
  },
  // 통합 가입 폼(/signup/unified, VITE_UNIFIED_SIGNUP_ENABLED)은 2026-08-25 폐기 —
  // 시안 미확정 임시 라우트였고, 정식 폼 3종(학생/14세 미만/학부모)이 가입 필수 항목
  // (생년월일·성별)을 받도록 확장되면서 레거시 폼은 필수값을 보내지 못해 가입 자체가
  // 불가능한 죽은 코드가 됐다.
  { path: "/signup/student/complete", Component: StudentComplete },
  { path: "/signup/parent", Component: ParentForm },
  { path: "/signup/parent/link", Component: LinkChoice },
  {
    path: "/signup/parent/link/add",
    Component: () => <LinkChoice mode="add" />,
  },
  { path: "/signup/parent/link/code", Component: LinkCode },
  { path: "/signup/parent/link/done", Component: LinkDone },
  { path: "/signup/parent/invite", Component: InviteChild },
  { path: "/signup/parent/invite/done", Component: InviteDone },
  { path: "/signup/parent/home", Component: ParentHome },
];

const authRoutes: RouteObject[] = [
  { path: "/login", Component: Login },
  // 아이디·비밀번호 찾기(QA 지시 2026-08-21) — SignupProvider 밖(회원가입 단계 데이터와
  // 무관)에 둔다. reset-password는 FindPassword가 보낸 이메일 링크의 redirectTo다.
  { path: "/login/find-id", Component: FindAccount },
  { path: "/login/find-password", Component: FindPassword },
  { path: "/login/reset-password", Component: ResetPassword },
  // 같은 이메일 회원의 카카오 연결(비밀번호 한 번). 가입 흐름 상태도 가입 오픈 게이트도 쓰지 않는다.
  { path: "/login/kakao/link", Component: KakaoLink },

  {
    Component: SignupFlowLayout,
    children: [
      // 카카오 결과 화면. 새 가입이면 가입 흐름 상태에 카카오 값을 채우므로 같은 SignupProvider 아래 두고,
      // 로그인에도 쓰이므로 가입 오픈 게이트 밖에 둔다.
      { path: "/login/kakao", Component: KakaoLanding },
      {
        // 가입 오픈 여부 게이트(app_settings.signup_enabled) — /signup 하위 전체에
        // 건다(SignupFlowLayout 안 어떤 단계로 직접 진입해도 걸리도록).
        middleware: [requireSignupEnabledMiddleware],
        children: signupRoutes,
      },
    ],
  },
];

export default authRoutes;
