import { Menu } from "lucide-react";
import { Link } from "react-router";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { site } from "@/config/site";
import { cn } from "@/lib/utils";
import { CONSOLE_BASE } from "@/pages/console/menu";

interface AdminTopbarProps {
  onLogout: () => void;
}

const LINK_CLASS = cn(buttonVariants({ variant: "outline" }), "px-4 text-xs");

function ShortcutLinks() {
  return (
    <>
      {site.features.hqTenantAdmin && (
        <Link to={CONSOLE_BASE} className={LINK_CLASS}>
          선생님 화면으로 이동
        </Link>
      )}
      <Link to="/" className={LINK_CLASS}>
        메인으로 이동
      </Link>
    </>
  );
}

export function AdminTopbar({ onLogout }: AdminTopbarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-black/10 bg-white px-4 shadow-sm xl:px-7">
      <div className="flex min-w-0 items-center gap-3">
        <SidebarTrigger aria-label="사이드바 접기/펼치기" />
        <p className="sr-only text-[0.9375rem] font-semibold text-foreground sm:not-sr-only">
          안녕하세요, <strong>관리자님.</strong>
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <div className="hidden items-center gap-3 sm:flex">
          <ShortcutLinks />
        </div>
        <Popover>
          <PopoverTrigger
            aria-label="바로가기 메뉴 열기"
            className={cn(
              buttonVariants({ variant: "outline", size: "icon" }),
              "sm:hidden",
            )}
          >
            <Menu aria-hidden="true" />
          </PopoverTrigger>
          <PopoverContent
            side="bottom"
            align="end"
            className="flex flex-col gap-2"
          >
            <ShortcutLinks />
          </PopoverContent>
        </Popover>

        <Button
          type="button"
          variant="outline"
          onClick={onLogout}
          className="px-4 text-xs"
        >
          로그아웃
        </Button>
      </div>
    </header>
  );
}
