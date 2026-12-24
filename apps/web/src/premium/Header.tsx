import { Link } from "react-router";
import { site } from "@/config/site";
import { useAuth } from "@/context/AuthProvider";
import { classifyMember } from "@/lib/memberAccess";
import { useMyProfile } from "@/lib/mypage/hooks";
import { currentEntry } from "@/lib/premium-entry/state";
import { PREMIUM_INBOX_PATH } from "@/lib/premiumPaths";
import { signOutLocally } from "@/lib/signOutLocally";
import { CONSOLE_BASE } from "@/pages/console/menu";

const BUTTON_CLASS =
  "inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold sm:px-5";
const PRIMARY_CLASS = `${BUTTON_CLASS} bg-[#0f1e4a] text-white hover:bg-[#1c3170]`;
const GHOST_CLASS = `${BUTTON_CLASS} border border-[#0f1e4a]/15 bg-white text-[#0f1e4a] hover:bg-[#f6f8fb]`;

export default function Header() {
  const { session, isReady } = useAuth();
  const signedIn = isReady && !!session?.user;
  const { data: profile } = useMyProfile(signedIn);
  const isConsultant =
    !!profile &&
    classifyMember({
      role: profile.role,
      memberType: profile.member_type,
    }) === "teacher";

  async function handleLogout() {
    await signOutLocally();
    window.location.replace("/login");
  }

  return (
    <header className="fixed inset-x-0 top-0 z-50 flex h-16 items-center justify-between gap-3 border-b border-black/5 bg-white px-5 md:px-10">
      <Link
        to="/"
        className="flex min-w-0 items-center gap-2 whitespace-nowrap font-bold text-[#0f1e4a]"
      >
        {site.siteName}
        <span className="hidden text-sm font-medium text-[#e5484d] md:inline">
          (프리미엄 컨설팅 회원 전용)
        </span>
      </Link>
      <div className="flex shrink-0 items-center gap-2">
        {isReady && !signedIn && (
          <>
            <Link to="/login" className={PRIMARY_CLASS}>
              학생
            </Link>
            <Link to={CONSOLE_BASE} className={GHOST_CLASS}>
              컨설턴트
            </Link>
          </>
        )}
        {signedIn && (
          <>
            {isConsultant && (
              <Link to={CONSOLE_BASE} className={PRIMARY_CLASS}>
                컨설턴트 화면
              </Link>
            )}
            {!currentEntry() && (
              <Link to={PREMIUM_INBOX_PATH} className={GHOST_CLASS}>
                알림함
              </Link>
            )}
            {profile?.name && !currentEntry() && (
              <Link
                to="/mypage"
                className="truncate text-sm font-medium text-[#0f1e4a] hover:underline"
              >
                {profile.name}님
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className={GHOST_CLASS}
            >
              로그아웃
            </button>
          </>
        )}
      </div>
    </header>
  );
}
