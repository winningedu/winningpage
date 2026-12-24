import { formatDate } from "@winning/core/time/format.js";
import { KIND_LABEL, STATUS_LABEL } from "@winning/shared/qna/labels.js";
import {
  QNA_KINDS,
  QNA_TITLE_MAX,
  type QnaKind,
  type QnaListQuery,
  type QnaPostList,
} from "@winning/shared/qna/posts.js";
import { Lock } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import BoardPagination from "@/components/board/BoardPagination";
import BoardSearchBar from "@/components/board/BoardSearchBar";
import { DialogContentBox } from "@/components/DialogContentBox";
import { USAGE_GUIDE_PATH } from "@/components/premium/premiumRoutesPaths";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { site } from "@/config/site";
import { useAuth } from "@/context/AuthProvider";
import { useToast } from "@/context/ToastContext";
import { useQnaPosts } from "@/pages/qna/api";
import { qnaErrorMessage } from "@/pages/qna/errors";

// 온라인문의 아래쪽 게시판 목록(결정 10). 최신순 10개씩, 유형 탭, 제목 검색, 회원은 "내 문의".
// 필터와 쪽은 주소(?page, kind, mine, q)에 두어 글 보기에서 돌아와도 그대로다.

interface QnaBoardRowProps {
  row: QnaRow;
  onOpen: () => void;
}

type QnaRow = QnaPostList["items"][number];

type Tab = QnaKind | "all" | "mine";

const WRITE_PATH = "/online-inquiry/write";

const SECRET_TOAST = "비밀글은 작성자와 관리자만 볼 수 있어요.";

function isKind(value: string | null): value is QnaKind {
  return (QNA_KINDS as readonly string[]).includes(value ?? "");
}

function readQuery(params: URLSearchParams, signedIn: boolean): QnaListQuery {
  const page = Number(params.get("page"));
  const kind = params.get("kind");
  const q = params.get("q")?.trim();
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    mine: signedIn && params.get("mine") === "true",
    ...(isKind(kind) ? { kind } : {}),
    ...(q ? { q } : {}),
  };
}

function activeTab(query: QnaListQuery): Tab {
  if (query.mine) return "mine";
  return query.kind ?? "all";
}

export default function QnaBoard() {
  const { userId } = useAuth();
  const signedIn = userId !== null;
  const navigate = useNavigate();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const query = readQuery(params, signedIn);
  const [keyword, setKeyword] = useState(query.q ?? "");
  const [loginOpen, setLoginOpen] = useState(false);
  const postsQuery = useQnaPosts(query);

  const tabs: { key: Tab; label: string }[] = [
    { key: "all", label: "전체" },
    ...QNA_KINDS.map((kind) => ({ key: kind, label: KIND_LABEL[kind] })),
    ...(signedIn ? [{ key: "mine" as const, label: "내 문의" }] : []),
  ];

  function update(next: Partial<QnaListQuery>) {
    const merged = { ...query, page: 1, ...next };
    const search = new URLSearchParams();
    if (merged.page > 1) search.set("page", String(merged.page));
    if (merged.kind) search.set("kind", merged.kind);
    if (merged.mine) search.set("mine", "true");
    if (merged.q) search.set("q", merged.q);
    setParams(search);
  }

  function selectTab(tab: Tab) {
    update({
      kind: isKind(tab) ? tab : undefined,
      mine: tab === "mine",
    });
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    update({ q: keyword.trim() || undefined });
  }

  function openWrite() {
    if (signedIn) navigate(WRITE_PATH);
    else setLoginOpen(true);
  }

  function openRow(row: QnaRow) {
    if (row.locked && !row.isMine) toast.info(SECRET_TOAST);
    else navigate(`/online-inquiry/${row.id}`);
  }

  const list = postsQuery.data;
  const current = activeTab(query);

  return (
    <section aria-labelledby="qna-board-title" className="mt-16 sm:mt-24">
      <h2 id="qna-board-title" className="sr-only">
        온라인문의 게시판
      </h2>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={current === tab.key}
              onClick={() => selectTab(tab.key)}
              className="rounded-full border border-line px-4 py-2 text-sm font-semibold text-ink-sub transition aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-white"
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={openWrite}
          className="self-end rounded-[0.625rem] bg-primary px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 sm:self-auto"
        >
          문의 글쓰기
        </button>
      </div>

      <form onSubmit={submitSearch} className="mt-4 flex justify-end">
        <BoardSearchBar
          value={keyword}
          onChange={setKeyword}
          ariaLabel="문의 제목 검색"
          placeholder="제목 검색"
          maxLength={QNA_TITLE_MAX}
        />
      </form>

      <div className="mt-6 border-t-2 border-ink">
        <div
          aria-hidden="true"
          className="hidden grid-cols-[4rem_6rem_1fr_6rem_7rem_6rem] border-b border-line py-3 text-center text-sm font-semibold text-ink md:grid"
        >
          <span>번호</span>
          <span>유형</span>
          <span>제목</span>
          <span>작성자</span>
          <span>등록일</span>
          <span>상태</span>
        </div>
        {postsQuery.isError ? (
          <p className="py-16 text-center text-sm font-bold text-gray-400">
            {qnaErrorMessage(postsQuery.error)}
          </p>
        ) : list && list.items.length === 0 ? (
          <p className="py-16 text-center text-sm font-bold text-gray-400">
            {site.boardEmpty ?? "등록된 문의가 없어요."}
          </p>
        ) : (
          <ul>
            {list?.items.map((row) => (
              <QnaBoardRow key={row.id} row={row} onOpen={() => openRow(row)} />
            ))}
          </ul>
        )}
      </div>

      {list ? (
        <BoardPagination
          currentPage={list.page}
          totalPages={Math.ceil(list.total / list.pageSize)}
          onPageChange={(page) => update({ ...query, page })}
        />
      ) : null}

      <p className="mt-6 break-keep text-sm text-ink-sub">
        작성자 이름은 일부를 가려 보여 줘요. 비밀글은 작성자와 관리자만 열 수
        있어요.
      </p>
      {/* 스쿨멘토 비회원은 기존 이용안내 도입 문의 폼으로 문의한다(위닝 회신 3번). */}
      {!signedIn && site.features.usageGuide ? (
        <p className="mt-2 break-keep text-sm text-ink-sub">
          회원이 아닌 기관은{" "}
          <Link
            to={USAGE_GUIDE_PATH}
            className="font-semibold text-primary underline"
          >
            이용안내
          </Link>
          에서 도입 문의를 남길 수 있어요.
        </p>
      ) : null}

      <Dialog open={loginOpen} onOpenChange={setLoginOpen}>
        <DialogContentBox>
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-ink">
              로그인한 회원만 문의를 남길 수 있어요
            </DialogTitle>
            <DialogDescription className="break-keep text-sm text-ink-sub">
              공개된 문의와 답변은 로그인하지 않아도 볼 수 있어요. 바로 상담이
              필요하면 카카오톡 문의하기를 이용해 주세요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setLoginOpen(false)}
              className="h-10 rounded-[0.625rem] border border-line px-5 text-sm font-semibold text-ink"
            >
              닫기
            </button>
            <Link
              to={`/login?redirect=${encodeURIComponent(WRITE_PATH)}`}
              className="flex h-10 items-center justify-center rounded-[0.625rem] bg-primary px-5 text-sm font-semibold text-white"
            >
              로그인
            </Link>
          </DialogFooter>
        </DialogContentBox>
      </Dialog>
    </section>
  );
}

// 휴대폰은 제목 줄과 "유형, 작성자, 날짜, 상태" 줄 두 줄, md 이상은 여섯 칸 한 줄.
function QnaBoardRow({ row, onOpen }: QnaBoardRowProps) {
  return (
    <li className="border-b border-line">
      <button
        type="button"
        onClick={onOpen}
        className="grid w-full grid-cols-1 gap-1 px-2 py-4 text-left text-sm text-ink transition hover:bg-gray-50 md:grid-cols-[4rem_6rem_1fr_6rem_7rem_6rem] md:items-center md:gap-0 md:text-center"
      >
        <span className="hidden md:order-1 md:block">{row.number}</span>
        <span className="flex min-w-0 items-center gap-1.5 font-semibold md:order-3 md:px-3 md:text-left">
          {row.locked ? (
            <Lock
              role="img"
              aria-label="비밀글"
              className="h-4 w-4 shrink-0 text-ink-sub"
            />
          ) : null}
          {row.unpublished ? (
            <span className="shrink-0 text-ink-sub">[미게시]</span>
          ) : null}
          <span className="truncate">{row.title}</span>
        </span>
        <span className="flex flex-wrap gap-x-2 text-ink-sub md:contents">
          <span className="md:order-2 md:text-ink">{KIND_LABEL[row.kind]}</span>
          <span className="md:order-4 md:text-ink">{row.authorName}</span>
          <span className="md:order-5 md:text-ink">
            {formatDate(row.createdAt)}
          </span>
          <span className="font-semibold text-primary md:order-6">
            {STATUS_LABEL[row.status]}
          </span>
        </span>
      </button>
    </li>
  );
}
