// 대입모집요강 구조화 문서(AdmissionDoc) 타입. 렌더러, 어드민 에디터, 검증기가 함께 쓴다.
// apps/web/src/lib/admissionDoc.ts 가 같은 이름으로 다시 내보내므로 기존 import 경로는 그대로다.

export type SectionKey =
  | "previous_year_changes"
  | "selection_method"
  | "minimum_requirements"
  | "exam_schedule"
  | "school_record_method"
  | "recruitment_quota";

/**
 * jsonb 컬럼 1개 = doc 1개.
 * v - 렌더러는 v!==1이면 doc을 무시하고 html 폴백(조용한 성공 금지).
 * generator - 예: 'admissionParsing@<git short sha>'
 * generatedAt - ISO8601. 변경 감지 비교(stableStringifyDoc)에서 제외.
 * wrapModifier - 루트 wrap에 붙는 modifier. 특수대학 wrap 표현용.
 * blocks - 빈 배열 = 콘텐츠 없음(isEmptyDoc 판정의 유일 기준).
 * warnings - 렌더 무영향. 어드민/검증/QA가 읽는다.
 */
export interface AdmissionDoc {
  v: 1;
  section: SectionKey;
  source:
    | "parser"
    | "legacy-html"
    | "html-import"
    | "bundled-special"
    | "manual";
  generator: string;
  generatedAt: string;
  wrapModifier?: "special";
  blocks: Block[];
  warnings?: Warning[];
}

export type Block =
  | TableBlock
  | KeyValueBlock
  | PlainListBlock
  | PreTextBlock
  | EmptyBoxBlock
  | NoteBlock
  | FootnoteBlock
  | HeadingBlock
  | GroupBlock
  | RawHtmlBlock;

/**
 * role - 'type'|'name'|'seats'|'minimum'|'method'|'target'|'schedule'|'areas'|'note'|'no'|'title'|'content'|'group'|'unit'|'series'|'data' 등.
 * label - 표시 문자열.
 * align - 미지정 시 variant 기본 규칙.
 */
export interface Column {
  role: string;
  label: string;
  align?: "left" | "center";
}

/**
 * 표. 렌더러가 variant 값으로 (a) className 조합 (b) 셀 클래스 규칙
 * (c) 빈값 표기('-' 리터럴 vs muted span) (d) 스크롤 래퍼 modifier를 전부 결정한다.
 * rows - 항상 columns.length 길이(직사각형).
 * groups - recruitExact 전용 상단 그룹 헤더.
 * fixedColumnCount - groups가 있을 때 rowSpan=2를 받는 선두 컬럼 수.
 */
export interface TableBlock extends Record<string, unknown> {
  kind: "table";
  variant:
    | "selection"
    | "change"
    | "exam"
    | "minimum"
    | "recordInfo"
    | "score"
    | "special"
    | "recruit"
    | "recruitExact"
    | "generic";
  columns: Column[];
  rows: Cell[][];
  groups?: { name: string; count: number }[];
  fixedColumnCount?: number;
}

export type Cell =
  | string
  | { text: string; badge: "minimumHas" | "minimumNone" }
  | { chips: { label: string; value: string }[] };

interface KeyValueBlock extends Record<string, unknown> {
  kind: "keyValue";
  rows: { label: string; content: string }[];
}

interface PlainListBlock extends Record<string, unknown> {
  kind: "plainList";
  items: { type: "bullet" | "subtitle" | "text"; text: string }[];
}

interface PreTextBlock extends Record<string, unknown> {
  kind: "preText";
  text: string;
}

interface EmptyBoxBlock extends Record<string, unknown> {
  kind: "emptyBox";
  message: string;
}

interface NoteBlock extends Record<string, unknown> {
  kind: "note";
  text: string;
}

interface FootnoteBlock extends Record<string, unknown> {
  kind: "footnote";
  items: string[];
}

interface HeadingBlock extends Record<string, unknown> {
  kind: "heading";
  text: string;
}

/** 제목 + 표를 하나로 묶는 grid 컨테이너. 특수대학과 환산표 필수. */
interface GroupBlock extends Record<string, unknown> {
  kind: "group";
  title?: string;
  children: Block[];
}

/** 탈출 해치, 구조화 표현이 존재한 적 없는 입력을 무손실 보존. 잔량이 곧 남은 부채의 정량 지표다. */
interface RawHtmlBlock extends Record<string, unknown> {
  kind: "rawHtml";
  html: string;
  reason: "curated-html" | "input-was-html" | "import-failed";
}

export interface Warning {
  code:
    | "fallback-plain-list"
    | "label-inferred"
    | "chunk-split-heuristic"
    | "group-header-reinferred"
    | "subject-marks-flattened"
    | "merge-info-lost"
    | "masked-token"
    | "curated-html-preserved";
  detail?: string;
}
