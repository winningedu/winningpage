import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PagerProps {
  page: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  label?: string;
  look?: "app" | "board";
}

const APP_ARROW = buttonVariants({ variant: "ghost", size: "icon" });
const APP_NUMBER = "w-auto min-w-8 px-2";
const BOARD_ARROW =
  "flex h-4 w-4 items-center justify-center text-ink transition hover:text-primary disabled:cursor-not-allowed disabled:opacity-40";
const BOARD_NUMBER =
  "flex h-8 w-8 items-center justify-center rounded-full text-base tracking-[-0.02em] transition";

// app 은 관리자와 콘솔, board 는 고객 게시판(시안 1882:1291 실측값)이다.
const LOOKS = {
  app: {
    root: "mt-5 flex flex-col items-center gap-2",
    nav: "mx-auto flex w-full justify-center gap-0.5",
    arrows: "flex items-center gap-0.5",
    numbers: "flex items-center gap-0.5",
    arrow: APP_ARROW,
    icon: undefined,
    number: cn(APP_ARROW, APP_NUMBER),
    current: cn(
      buttonVariants({ variant: "outline", size: "icon" }),
      APP_NUMBER,
    ),
  },
  board: {
    root: undefined,
    nav: "mt-8 flex flex-wrap items-center justify-center gap-5",
    arrows: "flex items-center gap-2",
    numbers: "flex items-center",
    arrow: BOARD_ARROW,
    icon: "h-4 w-4",
    number: cn(BOARD_NUMBER, "font-normal text-ink hover:text-primary"),
    current: cn(BOARD_NUMBER, "bg-primary font-medium text-white"),
  },
};

/** 목록 아래 쪽 이동. 한 화면에 표가 둘이면 label 을 다르게 준다. */
export default function Pager({
  page,
  totalPages,
  onPageChange,
  label = "페이지 이동",
  look = "app",
}: PagerProps) {
  if (totalPages <= 1) return null;
  const styles = LOOKS[look];
  // 현재 쪽을 가운데 두고 최대 10칸. 수천 쪽에서도 중간 쪽에 닿을 수 있어야 한다.
  const size = Math.min(totalPages, 10);
  const start = Math.min(
    Math.max(1, page - Math.floor(size / 2)),
    totalPages - size + 1,
  );

  const arrow = (
    name: string,
    Icon: typeof ChevronLeft,
    target: number,
    disabled: boolean,
  ) => (
    <button
      type="button"
      className={styles.arrow}
      aria-label={name}
      disabled={disabled}
      onClick={() => onPageChange(target)}
    >
      <Icon className={styles.icon} />
    </button>
  );
  const atFirst = page <= 1;
  const atLast = page >= totalPages;

  return (
    <div className={styles.root}>
      <nav aria-label={label} className={styles.nav}>
        <div className={styles.arrows}>
          {arrow("첫 페이지", ChevronsLeft, 1, atFirst)}
          {arrow("이전 페이지", ChevronLeft, page - 1, atFirst)}
        </div>
        <div className={styles.numbers}>
          {Array.from({ length: size }, (_, i) => start + i).map((num) => (
            <button
              key={num}
              type="button"
              className={num === page ? styles.current : styles.number}
              aria-label={`${num}페이지`}
              aria-current={num === page ? "page" : undefined}
              onClick={() => onPageChange(num)}
            >
              {num}
            </button>
          ))}
        </div>
        <div className={styles.arrows}>
          {arrow("다음 페이지", ChevronRight, page + 1, atLast)}
          {arrow("마지막 페이지", ChevronsRight, totalPages, atLast)}
        </div>
      </nav>
      {look === "app" && (
        <p className="text-xs font-semibold text-muted-foreground">
          {page.toLocaleString()} / {totalPages.toLocaleString()} 페이지
        </p>
      )}
    </div>
  );
}
