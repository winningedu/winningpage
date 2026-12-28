import { Bell, UserRound } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { site } from "@/config/site";
import { useAuth } from "@/context/AuthProvider";
import { classifyMember } from "@/lib/memberAccess";
import { useMyProfile } from "@/lib/mypage/hooks";
import { currentEntry } from "@/lib/premium-entry/state";
import { PREMIUM_INBOX_PATH } from "@/lib/premiumPaths";
import { signOutLocally } from "@/lib/signOutLocally";
import { cn } from "@/lib/utils";
import { CONSOLE_BASE } from "@/pages/console/menu";

const BUTTON_CLASS =
  "inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full px-4 text-sm font-semibold sm:px-5";
const PRIMARY_CLASS = `${BUTTON_CLASS} bg-[#0f1e4a] text-white hover:bg-[#1c3170]`;
const GHOST_CLASS = `${BUTTON_CLASS} border border-[#0f1e4a]/15 bg-white text-[#0f1e4a] hover:bg-[#f6f8fb]`;

export default function Header() {
  const { session, isReady } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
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
    <header className="fixed inset-x-0 top-0 z-50 flex h-16 items-center justify-between gap-3 border-b border-black/5 bg-white px-4 sm:px-5 md:px-10">
      <Link
        to="/"
        className="flex shrink-0 items-center gap-2 whitespace-nowrap font-bold text-[#0f1e4a] sm:min-w-0 sm:shrink"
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
              <Link
                to={CONSOLE_BASE}
                className={cn(PRIMARY_CLASS, "px-3 sm:px-5")}
              >
                컨설턴트 관리
              </Link>
            )}
            {!currentEntry() && (
              <Link
                to={PREMIUM_INBOX_PATH}
                className={cn(
                  GHOST_CLASS,
                  "w-10 justify-center px-0 sm:w-auto sm:px-5",
                )}
              >
                <Bell aria-hidden="true" className="size-5 sm:hidden" />
                <span className="sr-only sm:not-sr-only">알림함</span>
              </Link>
            )}
            {profile?.name && !currentEntry() && (
              <Link
                to="/mypage"
                className="hidden truncate text-sm font-medium text-[#0f1e4a] hover:underline sm:block"
              >
                {profile.name}님
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className={cn(GHOST_CLASS, "hidden sm:inline-flex")}
            >
              로그아웃
            </button>
            <Popover open={menuOpen} onOpenChange={setMenuOpen}>
              <PopoverTrigger
                aria-label="내 메뉴"
                className={cn(
                  GHOST_CLASS,
                  "w-10 justify-center px-0 sm:hidden",
                )}
              >
                <UserRound aria-hidden="true" className="size-5" />
              </PopoverTrigger>
              <PopoverContent
                aria-label="내 메뉴"
                side="bottom"
                align="end"
                className="flex min-w-40 flex-col items-stretch gap-2"
              >
                {profile?.name && !currentEntry() && (
                  <Link
                    to="/mypage"
                    onClick={() => setMenuOpen(false)}
                    className="px-2 py-2 font-medium text-[#0f1e4a] hover:underline"
                  >
                    {profile.name}님
                  </Link>
                )}
                <button
                  type="button"
                  onClick={handleLogout}
                  className={cn(GHOST_CLASS, "justify-center")}
                >
                  로그아웃
                </button>
              </PopoverContent>
            </Popover>
          </>
        )}
      </div>
    </header>
  );
}
