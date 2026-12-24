import type { ResourceTitles } from "@/pages/admin/knowledge/evals/types";

// 기대 자료 id 를 사람이 읽을 라벨로 바꾼다. id 는 운영자가 어떤 자료를 고칠지 알 수
// 있게 작은 보조 글씨로만 붙인다. 불러오는 중이나 실패를 "없는 자료"로 말하지 않는다.

interface ResourceLabel {
  main: string | null;
  sub: string | null;
}

export const TITLES_ERROR = "자료 제목을 불러오지 못했어요";

export function resourceLabel(
  id: string,
  source: ResourceTitles,
): ResourceLabel {
  if (source.status === "loading") return { main: null, sub: null };
  if (source.status === "error") return { main: null, sub: id };
  const title = source.titles[id];
  if (title === undefined) return { main: "찾을 수 없는 자료", sub: id };
  if (title === "") return { main: "제목 없는 자료", sub: id };
  return { main: title, sub: null };
}

/** title 속성처럼 한 줄 글로 쓸 때. */
export function resourceLabelText(id: string, source: ResourceTitles): string {
  const { main, sub } = resourceLabel(id, source);
  return [main, sub].filter(Boolean).join(" ");
}

export default function ResourceTitle({
  id,
  source,
}: {
  id: string;
  source: ResourceTitles;
}) {
  const { main, sub } = resourceLabel(id, source);
  return (
    <div className="min-w-0">
      {main !== null && <span className="block break-words">{main}</span>}
      {sub !== null && (
        <span className="block break-all text-xs text-muted-foreground">
          {sub}
        </span>
      )}
    </div>
  );
}
