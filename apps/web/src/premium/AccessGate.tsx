// 프리미엄 사이트의 입구. 로그인한 사람의 판정(GET /api/premium/access)을 읽어 회원이 아니면 안내 화면만 보인다.
// 막는 일의 정본은 서버다. 여기서는 화면을 고르기만 한다.

import { PREMIUM_ACCESS_CODE } from "@winning/shared/premium/access.js";
import { Link, matchPath, Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "@/context/AuthProvider";
import { ApiError } from "@/lib/http/client";
import { SERVICE_PATHS } from "@/lib/premium-entry/actions";
import { currentEntry } from "@/lib/premium-entry/state";
import { PREMIUM_INBOX_PATH } from "@/lib/premiumPaths";
import { CONSOLE_BASE } from "@/pages/console/menu";
import { useConsoleMeQuery } from "@/pages/console/useConsoleMe";
import { useIdleLogout } from "@/pages/console/useIdleLogout";
import { usePremiumAccess, useRequestConsult } from "@/premium/api";
import mentors from "@/premium/art/mentors.webp";
import Footer from "@/premium/Footer";
import Header from "@/premium/Header";

// 판정 없이 여는 경로: 로그인과 비밀번호 찾기, 약관, 환불 규정, 콘솔(콘솔의 문이 따로 본다).
const OPEN = ["/login/*", "/terms/*", "/refund/*", "/privacy/*", "/teacher/*"];

// 학생과 학부모가 직접 쓰지 않는 3종(MTR-001). 완료한 리포트는 MY서비스의 리포트 화면이 연다.
const MENTOR_APPS = Object.values(SERVICE_PATHS);

// 학생 계정에 들어가지 않은 컨설턴트에게도 여는 화면. 12칸 홈과 게시판이다.
const CONSULTANT_PATHS = [
  "/",
  "/info/column",
  "/info/column/list",
  "/info/column/:id",
];

const BUTTON_CLASS =
  "inline-flex h-12 items-center rounded-full bg-[#0f1e4a] px-6 text-sm font-semibold text-white hover:bg-[#1c3170] disabled:opacity-50";

function Screen({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-5 pt-16 text-center">
        {children}
      </main>
      <Footer />
    </>
  );
}

const TITLE_CLASS = "text-2xl font-bold text-[#0f1e4a]";
const TEXT_CLASS = "text-sm text-[#0f1e4a]/70";

function Notice({
  title,
  children,
}: {
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <Screen>
      <h1 className={TITLE_CLASS}>{title}</h1>
      {children}
      <p className={TEXT_CLASS}>
        이용권으로 쓰는 서비스는 위닝에듀에서 이용해 주세요
      </p>
    </Screen>
  );
}

function ConsultRequest() {
  const { mutate, isPending, error, isSuccess } = useRequestConsult();
  // 처리 전인 요청이 이미 있다는 거절은 보낸 뒤와 같은 상태다.
  const sent =
    isSuccess ||
    (error instanceof ApiError &&
      error.code === PREMIUM_ACCESS_CODE.CONSULT_ALREADY_SENT);
  if (sent) {
    return (
      <p role="status" className="font-semibold text-[#0f1e4a]">
        재등록 상담 요청을 보냈어요
      </p>
    );
  }
  return (
    <>
      <button
        type="button"
        className={BUTTON_CLASS}
        disabled={isPending}
        onClick={() => mutate()}
      >
        재등록 상담 요청
      </button>
      {error && (
        <p role="alert" className="text-sm text-[#e5484d]">
          상담 요청을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요
        </p>
      )}
    </>
  );
}

function MentorNotice() {
  return (
    <Screen>
      <p className={TITLE_CLASS}>위닝에듀가 함께해요</p>
      <img
        src={mentors}
        alt="위닝에듀 단체 사진"
        width={1280}
        height={720}
        className="h-auto w-full max-w-[36rem] rounded-[1.25rem]"
      />
      <p className={TITLE_CLASS}>
        멘토와 함께 진행하는 서비스입니다. 학교 안내문이 있으면 멘토에게 전달해
        주세요. 결과자료는 MY서비스에서 확인할 수 있습니다
      </p>
      <div className="flex gap-4 font-semibold text-[#0f1e4a] underline">
        <Link to="/premium/materials">자료함</Link>
        <Link to="/premium/my">MY서비스</Link>
      </div>
    </Screen>
  );
}

function Loading() {
  return (
    <Screen>
      <p className={TEXT_CLASS}>불러오는 중이에요</p>
    </Screen>
  );
}

// console 판정은 컨설턴트와 관리자가 같아 console/me 로 가른다. 나머지 상태는 콘솔의 문이 다룬다.
function ConsultantPage() {
  // 전에는 컨설턴트가 늘 콘솔에서 시작했다. 첫 화면에서도 유휴 로그아웃을 지킨다.
  useIdleLogout();
  const { data, isPending } = useConsoleMeQuery();
  if (isPending) return <Loading />;
  const consultant =
    data?.state === "ok" &&
    data.me.kind === "homeroom" &&
    !data.me.mustChangePassword;
  return consultant ? <Outlet /> : <Navigate to={CONSOLE_BASE} replace />;
}

export default function AccessGate() {
  const { pathname } = useLocation();
  const { session, isReady } = useAuth();
  const open = OPEN.some((pattern) => matchPath(pattern, pathname));
  const userId = open ? undefined : session?.user.id;
  const { data, isError, refetch } = usePremiumAccess(userId);

  // 로그인하지 않은 사람은 각 화면의 기존 가드가 로그인으로 보낸다.
  if (open || (isReady && !userId)) return <Outlet />;
  // 읽어 둔 판정이 있으면 다시 읽기가 실패해도 쓰던 화면을 지우지 않는다.
  if (isError && !data) {
    return (
      <Screen>
        <h1 className={TITLE_CLASS}>
          정보를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요
        </h1>
        <button
          type="button"
          className={BUTTON_CLASS}
          onClick={() => void refetch()}
        >
          다시 시도
        </button>
      </Screen>
    );
  }
  if (!data) return <Loading />;

  switch (data.status) {
    case "member": {
      // 학생 계정에 들어간 컨설턴트는 console 판정이라 여기 오지 않는다.
      const mentorOnly = MENTOR_APPS.some((app) =>
        matchPath(`${app}/*`, pathname),
      );
      return mentorOnly ? <MentorNotice /> : <Outlet />;
    }
    case "console": {
      // 컨설턴트도 자기 알림은 본다(NOTI-007).
      // 학생 계정에 들어간 컨설턴트는 들어간 서비스의 화면만 연다. 학생으로 처리할지는 서버가 정한다.
      const entry = currentEntry();
      if (
        !entry &&
        CONSULTANT_PATHS.some((path) => matchPath(path, pathname))
      ) {
        return <ConsultantPage />;
      }
      const allowed = entry
        ? `${SERVICE_PATHS[entry.service]}/*`
        : PREMIUM_INBOX_PATH;
      return matchPath(allowed, pathname) ? (
        <Outlet />
      ) : (
        <Navigate to={CONSOLE_BASE} replace />
      );
    }
    case "not_member":
      return <Notice title="프리미엄 회원 전용" />;
    case "not_started":
      return (
        <Notice title="아직 이용 기간 전이에요">
          <p className={TEXT_CLASS}>{data.startDate}부터 이용할 수 있어요</p>
        </Notice>
      );
    case "ended":
      return (
        <Notice title="이용 기간이 끝난 계정이에요">
          <p className={TEXT_CLASS}>
            재등록하면 기존 기록과 리포트를 그대로 이어서 볼 수 있어요
          </p>
          {data.canRequestConsult && <ConsultRequest />}
        </Notice>
      );
  }
}
