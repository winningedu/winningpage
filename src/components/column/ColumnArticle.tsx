import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import ColumnBanner from "@/components/column/ColumnBanner";
import ColumnBody, {
  type ColumnBodyPost,
  hasBlockContent,
} from "@/components/column/ColumnBody";
import YoutubePlayer from "@/components/YoutubePlayer";
import { withDedupedKeys } from "@/lib/reactKeys";
import { getCoverUrl, normalizeImageUrls } from "@/pages/column/columnData";
import { getVideoId } from "@/pages/column/kind";

interface ColumnArticleProps {
  post: ColumnBodyPost;
  label: ReactNode;
  action: ReactNode;
  // 제목이 비었을 때 대신 보일 글. 미리보기만 넘긴다.
  emptyTitle?: string;
  // 있으면 본문 자리에 대신 그린다. 미리보기의 빈 본문 안내.
  emptyBody?: ReactNode;
}

// 칼럼 상세의 글 영역. 공개 상세 페이지와 어드민 미리보기가 같이 써서 모양이 어긋나지 않는다.
export default function ColumnArticle({
  post,
  label,
  action,
  emptyTitle,
  emptyBody,
}: ColumnArticleProps) {
  const title = typeof post.title === "string" ? post.title : "";
  const coverUrl = getCoverUrl(post);
  const remainingImages = normalizeImageUrls(post).slice(1);
  const hasBlocks = hasBlockContent(post);
  const linkUrl = typeof post.link_url === "string" ? post.link_url : "";
  const videoId = getVideoId(post);

  const titleBlock = (
    <div className="flex flex-col gap-2">
      {label}

      <div className="flex items-start justify-between gap-6">
        <h1 className="break-keep text-3xl font-semibold leading-[1.3] tracking-[-0.02em] text-ink sm:text-[2.25rem]">
          {title || emptyTitle}
        </h1>

        {action}
      </div>
    </div>
  );

  return (
    <>
      {coverUrl ? (
        <>
          <ColumnBanner src={coverUrl} alt={title} />
          <section className="mt-16 md:mt-25">
            <div className="mx-auto w-full max-w-content px-5 sm:px-8">
              {titleBlock}
            </div>
          </section>
        </>
      ) : (
        <div className="flex h-104 w-full flex-col justify-end bg-[#F4F4F4] pb-10 md:h-136 md:pb-25">
          <div className="mx-auto w-full max-w-content px-5 sm:px-8">
            {titleBlock}
          </div>
        </div>
      )}

      <section>
        <div className="mx-auto w-full max-w-content px-5 sm:px-8">
          {videoId && (
            <div className="mt-16 md:mt-24">
              <YoutubePlayer key={videoId} videoId={videoId} title={title} />
            </div>
          )}
          {linkUrl && !videoId && (
            <a
              href={linkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-16 inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-6 text-sm font-semibold text-white md:mt-24"
            >
              바로가기
              <ExternalLink size={16} aria-hidden="true" />
            </a>
          )}
          {emptyBody ?? (
            <ColumnBody
              post={post}
              className={
                linkUrl
                  ? "mt-8"
                  : `mt-16 ${coverUrl ? "md:mt-24" : "md:mt-23.75"}`
              }
            />
          )}

          {remainingImages.length > 0 && !hasBlocks && (
            <div className="mt-10 space-y-5">
              {withDedupedKeys(remainingImages).map(
                ({ item: url, key }, index) => (
                  <img
                    key={key}
                    src={url}
                    alt={`${title} 이미지 ${index + 2}`}
                    className="w-full rounded-xl object-cover"
                  />
                ),
              )}
            </div>
          )}
        </div>
      </section>
    </>
  );
}
