import { ChevronRight, Link as LinkIcon, Share2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import ColumnArticle from "@/components/column/ColumnArticle";
import ColumnCard from "@/components/column/ColumnCard";
import { site } from "@/config/site";
import {
  useColumn,
  useColumnCategories,
  useColumns,
  useIncrementBoardView,
} from "@/lib/board/hooks";
import { useQueryErrorLog } from "@/lib/site/hooks";
import {
  ALL_CATEGORY,
  type ColumnRow,
  getCategoryLabel,
} from "@/pages/column/columnData";

const RELATED_PAGE_SIZE = 4;

export default function ColumnDetail() {
  const { id } = useParams();
  const categories = useColumnCategories();
  const postQuery = useColumn(id);
  const poolQuery = useColumns();
  useQueryErrorLog(poolQuery.error, "교육칼럼 조회 실패:");
  const post: ColumnRow | null = postQuery.data ?? null;
  const relatedPool: ColumnRow[] = useMemo(
    () => poolQuery.data?.items ?? [],
    [poolQuery.data],
  );
  const loading = postQuery.isLoading || poolQuery.isPending;
  const [sharePopoverOpen, setSharePopoverOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [relatedStart, setRelatedStart] = useState(0);

  // 다른 글로 넘어가면 공유 팝오버, 복사 표시, 관련 글 페이지를 처음으로 되돌린다.
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    setSharePopoverOpen(false);
    setCopied(false);
    setRelatedStart(0);
  }

  const relatedRows = useMemo(() => {
    if (!post) return [];

    const categoryLabel = getCategoryLabel(post, categories);
    const pool = relatedPool.filter((row) => row.id !== post.id);
    const sameCategory =
      categoryLabel !== ALL_CATEGORY
        ? pool.filter(
            (row) => getCategoryLabel(row, categories) === categoryLabel,
          )
        : pool;

    return sameCategory.length > 0 ? sameCategory : pool;
  }, [post, relatedPool, categories]);

  // 연 글마다 조회수를 한 번 올린다. StrictMode 의 effect 이중 실행은 ref 로 막는다.
  const { mutate: incrementView } = useIncrementBoardView();
  const viewedIdRef = useRef<string | number | null>(null);
  const postId = post?.id;
  useEffect(() => {
    if (!postId || viewedIdRef.current === postId) return;
    viewedIdRef.current = postId;
    incrementView({ table: "galleries", id: postId });
  }, [postId, incrementView]);

  const visibleRelated = relatedRows.slice(
    relatedStart,
    relatedStart + RELATED_PAGE_SIZE,
  );
  const hasMoreRelated = relatedStart + RELATED_PAGE_SIZE < relatedRows.length;

  function handleShareClick() {
    setSharePopoverOpen((prev) => !prev);
    setCopied(false);
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (loading) {
    return (
      <main className="bg-white pt-16">
        <div className="mx-auto w-full max-w-content px-5 py-24 text-center sm:px-8">
          <p className="text-sm font-bold text-gray-400">불러오는 중입니다.</p>
        </div>
      </main>
    );
  }

  if (!post) {
    return (
      <main className="bg-white pt-16">
        <div className="mx-auto w-full max-w-content px-5 py-24 text-center sm:px-8">
          <h1 className="text-xl font-bold text-ink">
            게시글을 찾을 수 없습니다.
          </h1>
          <Link
            to="/info/column"
            className="mt-8 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-semibold text-white"
          >
            {site.columnTitle} 홈으로
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="bg-white pt-16">
      <ColumnArticle
        post={post}
        label={
          <Link
            to="/info/column"
            className="w-fit text-base font-semibold leading-[1.4] tracking-[-0.02em] text-accent"
          >
            {site.columnTitle}
          </Link>
        }
        action={
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={handleShareClick}
              aria-label="공유하기"
              className="flex h-12 w-12 items-center justify-center rounded-full text-ink transition-colors hover:bg-[#F4F4F4]"
            >
              <Share2 size={24} />
            </button>

            {sharePopoverOpen && (
              <div className="absolute right-0 top-14 z-10 flex w-29.25 flex-col items-center gap-2 rounded-2xl bg-white p-4 shadow-[0_0.5rem_1.5rem_rgba(0,0,0,0.15)]">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  aria-label="링크 복사"
                  className="flex h-12 w-12 items-center justify-center rounded-full bg-[#F4F4F4] text-ink"
                >
                  <LinkIcon size={35} />
                </button>
                <span className="text-xs font-medium text-[#7A7A7A]">
                  {copied ? "복사되었습니다" : "링크 복사"}
                </span>
              </div>
            )}
          </div>
        }
      />

      {relatedRows.length > 0 && (
        <section className="mt-20 pb-20 sm:pb-24 md:mt-25 md:pb-33">
          <div className="mx-auto w-full max-w-content px-5 sm:px-8">
            <h2 className="break-keep text-2xl sm:text-[2.25rem] font-semibold leading-[1.3] tracking-[-0.02em] text-black">
              함께 읽으면 좋은 글
            </h2>

            <div className="relative mt-10">
              <div className="grid grid-cols-1 gap-x-5 gap-y-9 sm:grid-cols-2 wide:grid-cols-4">
                {visibleRelated.map((row) => (
                  <ColumnCard
                    key={row.id}
                    column={row}
                    categories={categories}
                    variant="grid"
                  />
                ))}
              </div>

              {hasMoreRelated && (
                <button
                  type="button"
                  onClick={() =>
                    setRelatedStart((prev) => prev + RELATED_PAGE_SIZE)
                  }
                  aria-label="다음 관련 글"
                  className="absolute -right-4 top-1/2 flex h-12 w-12.5 -translate-y-1/2 items-center justify-center rounded-full bg-white text-ink shadow-[0_0.25rem_0.75rem_rgba(0,0,0,0.15)] sm:right-0 sm:translate-x-1/2 wide:top-22.75"
                >
                  <ChevronRight size={24} />
                </button>
              )}
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
