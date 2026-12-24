import { formatDate } from "@winning/core/time/format.js";
import type { BoardRow } from "@winning/shared/board/rows.js";

export type { BoardRow };

/**
 * 게시판(회사소식/공지사항) 공통 데이터 레이어.
 * `apps/web/src/pages/column/columnData.js` 계보 — 페이지/컴포넌트는 supabase를 직접 부르지 않는다.
 *
 * 공통 규약
 * - 정렬: is_pinned desc → sort_order asc → created_at desc
 *   (Events.jsx:74-76, CompanyNews.jsx:832-834, Home.jsx:339-341 3종 게시판 관용 그대로)
 * - 페이지네이션은 클라이언트 방식(전량 로드 후 slice). 저장소에 .range()/count:'exact'
 *   사용처가 0건이고, 서버 페이징으로 가면 "이미 로드된 rows에서 find"하는 기존 `?id=`
 *   상세 구조(CompanyNews.jsx:863, Events.jsx:119)가 깨진다.
 * - 검색은 제목+내용 대상, 클라이언트 필터, 대소문자 무시.
 */

/**
 * 소비자가 임의 테이블명을 넘기는 것을 막는 화이트리스트.
 * 값은 실제 Supabase 테이블명이며 RPC 화이트리스트와도 동일한 문자열이어야 한다.
 */
export const BOARD_SOURCES = Object.freeze({
  companyNews: "company_news",
  notices: "notices",
});

/** 페이지당 행 수 (설계 결정 D5). */
export const BOARD_PAGE_SIZE = 10;

/**
 * view_count 컬럼이 아직 없는 환경(마이그레이션 미적용)에서는 null.
 * 표에서는 null 이면 '-' 를 표시하고, 전 행이 null 이면 컬럼 자체를 숨긴다
 * (ColumnList.jsx:39 hasViewCounts 계약과 동일한 취급).
 */
export function getViewCount(row: BoardRow): number | null {
  return Number.isFinite(row?.view_count) ? (row.view_count as number) : null;
}

/**
 * 보는 사람의 브라우저 시간대 기준 'YYYY-MM-DD'(tz 로 바꿀 수 있다).
 * 파싱 불가 값은 원문 앞 10자 반환(기존 formatDate 7벌의 공통 폴백 관행 유지).
 */
export function formatBoardDate(value: unknown, tz?: string): string {
  if (!value) return "";

  const date = new Date(value as string | number | Date);

  if (Number.isNaN(date.getTime())) {
    return String(value).slice(0, 10);
  }

  return formatDate(date, tz);
}

/**
 * 제목+내용 대상 클라이언트 필터. 공백 trim, 대소문자 무시. 빈 키워드면 원본 배열 그대로 반환.
 * content는 HTML을 담을 수 있어(renderContent의 SafeHtml 분기 참고) 태그를 벗기지 않고
 * 원문 그대로 대상에 포함한다 — 태그 자체에 검색어가 없어도 본문 텍스트가 태그 사이에
 * 있는 한 매칭에는 지장이 없다(includes는 부분 문자열 검사라 태그가 섞여 있어도 본문
 * 토큰은 그대로 유지된다).
 */
export function filterBoardRows(
  rows: BoardRow[] | null | undefined,
  keyword: string | null | undefined,
): BoardRow[] {
  const list = Array.isArray(rows) ? rows : [];
  const query = String(keyword ?? "")
    .trim()
    .toLowerCase();

  if (!query) return list;

  return list.filter((row) => {
    const title = String(row?.title ?? "").toLowerCase();
    const content = String(row?.content ?? "").toLowerCase();
    return title.includes(query) || content.includes(query);
  });
}

/**
 * 전량 로드 후 slice. AdmissionGuidelines.jsx:1245-1249 관행 이식 + 하한 클램프 추가.
 * 빈 목록에서도 totalPages 는 1 (페이지네이션 컴포넌트가 totalPages <= 1 이면 null 렌더).
 */
export function paginate(
  rows: BoardRow[] | null | undefined,
  page: number,
  pageSize: number = BOARD_PAGE_SIZE,
): { pageRows: BoardRow[]; totalPages: number; safePage: number } {
  const list = Array.isArray(rows) ? rows : [];
  const size =
    Number.isFinite(pageSize) && pageSize > 0
      ? Math.floor(pageSize)
      : BOARD_PAGE_SIZE;

  const totalPages = Math.max(1, Math.ceil(list.length / size));
  const requested = Number.isFinite(page) ? Math.floor(page) : 1;
  const safePage = Math.min(Math.max(requested, 1), totalPages);

  const start = (safePage - 1) * size;

  return { pageRows: list.slice(start, start + size), totalPages, safePage };
}

/**
 * 전체 역순 일련번호 — 가장 위 행이 total, 아래로 갈수록 1씩 감소 (설계 결정 D4).
 * id 가 uuid PK 라 id 를 그대로 노출할 수 없어 위치 기반으로 매긴다.
 *
 * 기준 배열 = **필터(검색) 결과**다. total 에는 filterBoardRows 결과 길이를 넘긴다.
 *   근거: 전체 배열 기준으로 매기면 검색 시 번호가 47 → 23 → 8 처럼 불연속으로 튀고,
 *   "12개 중 3번째"라는 위치 감각이 사라진다. 한국형 게시판 관행도 검색 시 재번호다.
 *   번호는 글의 영구 식별자가 아니라 "현재 보고 있는 목록에서의 위치"이며, 영구 식별은
 *   상세 링크의 `?id=` 가 담당한다.
 *   페이지가 바뀌어도 indexInFiltered 는 필터 배열 전체 기준 인덱스이므로
 *   (= (safePage - 1) * pageSize + 페이지 내 인덱스) 페이지 간 번호는 연속한다.
 *
 * 중요(is_pinned) 행은 번호 대신 '중요' 칩을 노출하므로 null 을 반환한다.
 * 단 인덱스 자리는 그대로 소비하므로 나머지 행의 번호는 중복 없이 단조 감소한다.
 *
 * @param row 대상 행
 * @param indexInFiltered 필터 결과 배열에서의 0-based 인덱스
 * @param total 필터 결과 배열의 길이
 * @returns 표시 번호. 중요 행 또는 계산 불가 시 null
 */
export function getDisplayNumber(
  row: BoardRow,
  indexInFiltered: number,
  total: number,
): number | null {
  if (row?.is_pinned === true) return null;

  if (!Number.isFinite(total) || !Number.isFinite(indexInFiltered)) return null;

  const displayNumber = total - indexInFiltered;

  return displayNumber > 0 ? displayNumber : null;
}
