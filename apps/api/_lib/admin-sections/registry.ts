// 서버 섹션 레지스트리. 범용 엔진 섹션 35개의 테이블, 필터, 정렬, 쓰기 허용 컬럼을 서버가 따로 들고 있다.
// 브라우저 config(apps/web/src/pages/admin/configs)는 React 컴포넌트를 끌어와 api/ 가 import 할 수 없어서다.
// 둘이 어긋나면 registry.drift.test.ts 가 잡는다. 사이트별로 달라지는 값은 지금 없다(드리프트 테스트가 사이트마다 확인).
// 메뉴 권한 키는 섹션 키 그대로다(별칭, 최고 관리자 전용 키는 adminPermission.ts 가 알아서 푼다).

import type { Database } from "@winning/core/db/database.types.js";
import type { MaskKind } from "@winning/core/privacy/mask.js";
import { SUPABASE_PAGE_ROWS } from "#api/_lib/db/pageRows.js";
import type { UploadField } from "#api/_lib/types.js";

type Tables = Database["public"]["Tables"];
type Views = Database["public"]["Views"];

export interface SectionEntry {
  table: string;
  /** 목록만 조인 뷰에서 읽는 섹션. 쓰기는 table 을 쓴다. */
  listTable?: string;
  /** 응답에 실을 칸. 있으면 목록, export, 한 줄 조회가 `*` 대신 이 이름만 읽는다(한 줄 조회는 listOnlyColumns 를 뺀다). */
  readColumns?: readonly string[];
  fixedCategories?: readonly string[];
  fixedValues?: Readonly<Record<string, string>>;
  searchColumns?: readonly string[];
  /** 화면 드롭다운 필터(listFilter)가 eq 로 거는 열. */
  filterColumn?: string;
  /** 검색어 전체가 숫자일 때만 eq 로 찾는 정수 열과 그 DB 형식. */
  numberSearchColumns?: Readonly<
    Partial<Record<string, "smallint" | "integer">>
  >;
  order?: string;
  orderBy?: readonly (readonly [string, boolean])[];
  serverPaginate: boolean;
  /** 서버 페이지 섹션 목록이 읽는 열. 화면이 행에서 읽는 값만 적는다(수정, 삭제는 한 행 조회를 쓴다). */
  listColumns?: readonly string[];
  readOnly: boolean;
  noCreate: boolean;
  knowledgeReview: boolean;
  /** 개인정보를 가릴 칸. 있으면 목록과 한 줄 응답을 가리고 export 는 download 권한이 필요하다(REV-01#16.3). 빈 객체는 export 권한만 올린다. */
  masks?: Readonly<Record<string, MaskKind>>;
  /** 메타 편집 모달(saveAdmissionMeta)을 쓰는 섹션. */
  meta: boolean;
  /** 조인 뷰에만 있는 파생 컬럼. 쓰기 전에 떼어 낸다. */
  listOnlyColumns: readonly string[];
  /** config.fields 에 view_count 가 있으면 조회수를 직접 고칠 수 있다. 아니면 조용히 뗀다. */
  viewCountEditable: boolean;
  /** config.fields 에 sort_order 가 있으면 지정한 자리로 꽂도록 뒤를 민다. */
  shiftSortOrder: boolean;
  /** 이 컬럼 값이 같은 행끼리만 sort_order 를 민다. 없으면 테이블 전체가 한 묶음이다. */
  sortScope?: string;
  /** 예전 브라우저 RLS 가 관리자에게 허용하던 동작만 true. 서비스 롤은 RLS 를 건너뛰므로 서버가 막는다(registry.policy.test.ts 가 정책과 대조). */
  allowCreate: boolean;
  allowUpdate: boolean;
  allowDelete: boolean;
  /** 테이블의 실제 컬럼. Update 키에서 보호 컬럼과 listOnlyColumns 를 뺀 것(읽기 전용 섹션은 비어 있다). 여기 없는 키는 400. */
  columns: readonly string[];
  /** 파일을 올리는 폼 필드(키는 엔진 필드 키). 없으면 빈 객체. 드리프트 테스트가 브라우저 config 와 같은지 본다. */
  uploads: Readonly<Record<string, UploadField>>;
  /** 서버가 쓰는 컬럼. 이 섹션 폼이 만들 수 있는 것만이다(드리프트 테스트가 정확히 같은지 본다). columns 에만 있는 키는 조용히 버린다. */
  writable: readonly string[];
}

// 뷰는 쓸 수 없으므로 writable 이 비어야 한다(never).
type WritableColumn<T> = T extends keyof Tables
  ? keyof Tables[T]["Update"] & string
  : never;

type ListColumn<T> = T extends keyof Tables
  ? keyof Tables[T]["Row"] & string
  : never;

interface SectionInput<T extends keyof Tables | keyof Views> {
  table: T;
  listColumns?: readonly ListColumn<T>[];
  filterColumn?: ListColumn<T>;
  numberSearchColumns?: Readonly<
    Partial<Record<ListColumn<T>, "smallint" | "integer">>
  >;
  listTable?: string;
  readColumns?: readonly string[];
  fixedCategories?: readonly string[];
  fixedValues?: Readonly<Record<string, string>>;
  searchColumns?: readonly string[];
  order?: string;
  orderBy?: readonly (readonly [string, boolean])[];
  serverPaginate?: boolean;
  readOnly?: boolean;
  noCreate?: boolean;
  knowledgeReview?: boolean;
  masks?: Readonly<Record<string, MaskKind>>;
  meta?: boolean;
  listOnlyColumns?: readonly string[];
  viewCountEditable?: boolean;
  shiftSortOrder?: boolean;
  sortScope?: WritableColumn<T>;
  uploads?: Readonly<Record<string, UploadField>>;
  allowCreate: boolean;
  allowUpdate: boolean;
  allowDelete: boolean;
  // 없는 컬럼 이름을 적으면 tsc 가 막는다.
  columns: readonly WritableColumn<T>[];
  writable: readonly WritableColumn<T>[];
}

export type SectionKey = keyof typeof SECTIONS;

/** 화면의 PAGE_SIZE 와 같아야 한다(드리프트 테스트). */
export const SECTION_PAGE_SIZE = 10;
/** 화면의 EXPORT_CHUNK 와 같아야 한다(드리프트 테스트). */
export const SECTION_EXPORT_CHUNK = SUPABASE_PAGE_ROWS;

/** 클라이언트가 보내도 서버가 받지 않는 컬럼(DB 가 채운다). */
export const PROTECTED_COLUMNS = ["id", "created_at", "updated_at"] as const;

function section<T extends keyof Tables | keyof Views>(
  input: SectionInput<T>,
): SectionEntry {
  return {
    ...input,
    serverPaginate: input.serverPaginate ?? false,
    readOnly: input.readOnly ?? false,
    noCreate: input.noCreate ?? false,
    knowledgeReview: input.knowledgeReview ?? false,
    meta: input.meta ?? false,
    listOnlyColumns: input.listOnlyColumns ?? [],
    viewCountEditable: input.viewCountEditable ?? false,
    shiftSortOrder: input.shiftSortOrder ?? false,
    uploads: input.uploads ?? {},
  };
}

const MB = 1024 * 1024;
// 공지, 입시 글 첨부 파일 필드의 허용 확장자(브라우저 config 의 accept).
const DOCUMENT_EXTENSIONS = [
  "pdf",
  "hwp",
  "hwpx",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "zip",
  "png",
  "jpg",
  "jpeg",
];

// 관리자 RLS 정책이 FOR ALL 이거나 등록, 수정, 삭제를 모두 열어 둔 테이블.
const OPS_ALL = { allowCreate: true, allowUpdate: true, allowDelete: true };
// 관리자 쓰기 정책이 없는 뷰.
const OPS_NONE = { allowCreate: false, allowUpdate: false, allowDelete: false };

export const SECTIONS = {
  specialHighschool: section({
    table: "special_highschool_cases",
    ...OPS_ALL,
    searchColumns: ["school_name", "student_name"],
    serverPaginate: true,
    listColumns: [
      "id",
      "school_type",
      "school_name",
      "year",
      "student_name",
      "result_label",
      "middle_school",
      "sort_order",
      "is_active",
    ],
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "is_active",
      "middle_school",
      "result_label",
      "school_name",
      "school_type",
      "sort_order",
      "student_name",
      "year",
    ],
    writable: [
      "is_active",
      "middle_school",
      "result_label",
      "school_name",
      "school_type",
      "sort_order",
      "student_name",
      "year",
    ],
  }),
  specialHighschoolRates: section({
    table: "special_highschool_acceptance_rates",
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: ["is_active", "rate", "sort_order", "year"],
    writable: ["is_active", "rate", "sort_order", "year"],
  }),
  acceptanceRates: section({
    table: "admission_acceptance_rates",
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: ["is_active", "rate", "sort_order", "year"],
    writable: ["is_active", "rate", "sort_order", "year"],
  }),
  admissionCaseLogos: section({
    table: "admission_case_logos",
    uploads: {
      logo_url: {
        kind: "image",
        folder: "admission/university-logos",
        maxBytes: MB,
      },
    },
    ...OPS_ALL,
    searchColumns: ["name"],
    serverPaginate: true,
    listColumns: [
      "id",
      "logo_url",
      "name",
      "display_height_rem",
      "opacity",
      "row_no",
      "sort_order",
      "is_active",
    ],
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "display_height_rem",
      "is_active",
      "logo_url",
      "name",
      "opacity",
      "row_no",
      "sort_order",
    ],
    writable: [
      "display_height_rem",
      "is_active",
      "logo_url",
      "name",
      "opacity",
      "row_no",
      "sort_order",
    ],
  }),
  admissionGuidelines: section({
    table: "admission_university_resources",
    ...OPS_ALL,
    order: "university_name",
    meta: true,
    columns: [
      "admission_year",
      "campus",
      "detail_status",
      "exam_schedule",
      "exam_schedule_html",
      "exam_schedule_json",
      "is_active",
      "jungsi_guideline_url",
      "matched_hwp_name",
      "matched_text_name",
      "memo",
      "minimum_requirements",
      "minimum_requirements_html",
      "minimum_requirements_json",
      "official_source_url",
      "previous_year_changes",
      "previous_year_changes_html",
      "previous_year_changes_json",
      "recruitment_quota",
      "recruitment_quota_json",
      "recruitment_result_html",
      "region",
      "school_record_method",
      "school_record_method_html",
      "school_record_method_json",
      "selection_method",
      "selection_method_html",
      "selection_method_json",
      "source_name",
      "source_version",
      "university_key",
      "university_name",
    ],
    writable: [
      "admission_year",
      "detail_status",
      "exam_schedule",
      "exam_schedule_html",
      "exam_schedule_json",
      "is_active",
      "jungsi_guideline_url",
      "matched_hwp_name",
      "memo",
      "minimum_requirements",
      "minimum_requirements_html",
      "minimum_requirements_json",
      "official_source_url",
      "previous_year_changes",
      "previous_year_changes_html",
      "previous_year_changes_json",
      "recruitment_quota",
      "recruitment_quota_json",
      "recruitment_result_html",
      "region",
      "school_record_method",
      "school_record_method_html",
      "school_record_method_json",
      "selection_method",
      "selection_method_html",
      "selection_method_json",
      "university_key",
      "university_name",
    ],
  }),
  admissionUniversities: section({
    table: "admission_universities",
    ...OPS_ALL,
    searchColumns: ["region", "name"],
    serverPaginate: true,
    listColumns: [
      "id",
      "region",
      "name",
      "special_group",
      "sort_order",
      "is_active",
    ],
    order: "sort_order",
    shiftSortOrder: true,
    columns: ["is_active", "name", "region", "sort_order", "special_group"],
    writable: ["is_active", "name", "region", "sort_order", "special_group"],
  }),
  admissionResults: section({
    table: "admission_results",
    ...OPS_ALL,
    searchColumns: ["university_name", "department_name", "admission_track"],
    order: "result_year",
    orderBy: [
      ["result_year", false],
      ["id", false],
    ],
    serverPaginate: true,
    listColumns: [
      "id",
      "result_year",
      "university_name",
      "department_name",
      "main_track",
      "screening_category",
      "admission_track",
      "grade_70",
      "is_active",
    ],
    columns: [
      "admission_track",
      "competition_rate",
      "converted_score",
      "department_key",
      "department_name",
      "grade_50",
      "grade_70",
      "grade_85",
      "grade_90",
      "grade_avg",
      "grade_avg10",
      "grade_first_avg",
      "grade_min",
      "grade_min10",
      "is_active",
      "main_track",
      "note",
      "percentile",
      "quota",
      "result_year",
      "screening_category",
      "source_row",
      "source_sheet",
      "subject_reflection",
      "university_key",
      "university_name",
      "variant_seq",
      "waitlist_rank",
    ],
    writable: [
      "admission_track",
      "competition_rate",
      "converted_score",
      "department_key",
      "department_name",
      "grade_50",
      "grade_70",
      "grade_85",
      "grade_90",
      "grade_avg",
      "grade_avg10",
      "grade_first_avg",
      "grade_min",
      "grade_min10",
      "is_active",
      "main_track",
      "note",
      "percentile",
      "quota",
      "result_year",
      "screening_category",
      "source_row",
      "source_sheet",
      "subject_reflection",
      "university_key",
      "university_name",
      "variant_seq",
      "waitlist_rank",
    ],
  }),
  trendingDepartments: section({
    table: "trending_departments",
    uploads: {
      logo_url: {
        kind: "image",
        folder: "admission/trending-departments",
        maxBytes: MB,
      },
    },
    ...OPS_ALL,
    searchColumns: ["university_name", "department_name"],
    serverPaginate: true,
    listColumns: [
      "id",
      "logo_url",
      "university_name",
      "department_name",
      "sort_order",
      "is_active",
    ],
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "department_key",
      "department_name",
      "is_active",
      "logo_url",
      "sort_order",
      "university_key",
      "university_name",
    ],
    writable: [
      "department_key",
      "department_name",
      "is_active",
      "logo_url",
      "sort_order",
      "university_key",
      "university_name",
    ],
  }),
  admissionSusiJungsi: section({
    table: "admission_posts",
    uploads: {
      content: { kind: "image", folder: "admission-body", maxBytes: 3 * MB },
      image_urls: { kind: "image", folder: "admin" },
      attachments: {
        kind: "file",
        folder: "notice-files",
        accept: DOCUMENT_EXTENSIONS,
      },
    },
    ...OPS_ALL,
    searchColumns: ["title"],
    serverPaginate: true,
    listColumns: [
      "id",
      "category",
      "title",
      "content",
      "is_pinned",
      "show_on_home",
      "image_urls",
      "attachments",
      "is_active",
      "created_at",
    ],
    fixedCategories: ["susi", "jungsi"],
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "attachments",
      "category",
      "content",
      "content_json",
      "file_name",
      "file_url",
      "image_url",
      "image_urls",
      "is_active",
      "is_pinned",
      "show_on_home",
      "sort_order",
      "title",
    ],
    writable: [
      "attachments",
      "category",
      "content",
      "content_json",
      "file_name",
      "file_url",
      "image_url",
      "image_urls",
      "is_active",
      "is_pinned",
      "show_on_home",
      "sort_order",
      "title",
    ],
  }),
  notices: section({
    table: "notices",
    uploads: {
      image_urls: { kind: "image", folder: "admin" },
      attachments: {
        kind: "file",
        folder: "notice-files",
        accept: DOCUMENT_EXTENSIONS,
      },
    },
    ...OPS_ALL,
    searchColumns: ["title"],
    serverPaginate: true,
    listColumns: [
      "id",
      "title",
      "category",
      "is_pinned",
      "image_urls",
      "attachments",
      "is_active",
      "created_at",
      "view_count",
    ],
    order: "sort_order",
    orderBy: [
      ["is_pinned", false],
      ["sort_order", true],
      ["created_at", false],
    ],
    viewCountEditable: true,
    shiftSortOrder: true,
    columns: [
      "attachments",
      "category",
      "content",
      "file_name",
      "file_url",
      "image_url",
      "image_urls",
      "is_active",
      "is_pinned",
      "sort_order",
      "title",
      "view_count",
    ],
    writable: [
      "attachments",
      "category",
      "content",
      "file_name",
      "file_url",
      "image_url",
      "image_urls",
      "is_active",
      "is_pinned",
      "sort_order",
      "title",
      "view_count",
    ],
  }),
  companyNews: section({
    table: "company_news",
    uploads: {
      image_urls: { kind: "image", folder: "admin" },
      attachments: {
        kind: "file",
        folder: "notice-files",
        accept: DOCUMENT_EXTENSIONS,
      },
    },
    ...OPS_ALL,
    searchColumns: ["title"],
    serverPaginate: true,
    listColumns: [
      "id",
      "title",
      "category",
      "is_pinned",
      "image_urls",
      "attachments",
      "is_active",
      "created_at",
      "view_count",
    ],
    order: "sort_order",
    orderBy: [
      ["is_pinned", false],
      ["sort_order", true],
      ["created_at", false],
    ],
    viewCountEditable: true,
    shiftSortOrder: true,
    columns: [
      "attachments",
      "category",
      "content",
      "file_name",
      "file_url",
      "image_url",
      "image_urls",
      "is_active",
      "is_pinned",
      "sort_order",
      "title",
      "view_count",
    ],
    writable: [
      "attachments",
      "category",
      "content",
      "file_name",
      "file_url",
      "image_url",
      "image_urls",
      "is_active",
      "is_pinned",
      "sort_order",
      "title",
      "view_count",
    ],
  }),
  galleries: section({
    table: "galleries",
    uploads: {
      content: { kind: "image", folder: "column-body", maxBytes: 3 * MB },
      image_urls: { kind: "image", folder: "admin" },
      banner_image_url: { kind: "image", folder: "admin" },
    },
    ...OPS_ALL,
    searchColumns: ["title"],
    serverPaginate: true,
    listColumns: [
      "id",
      "title",
      "image_urls",
      "content",
      "category",
      "is_featured",
      "is_active",
      "created_at",
      "view_count",
    ],
    order: "created_at",
    viewCountEditable: true,
    columns: [
      "banner_image_url",
      "category",
      "content",
      "content_json",
      "image_url",
      "image_urls",
      "is_active",
      "is_featured",
      "link_url",
      "published_at",
      "sort_order",
      "title",
      "video_duration_seconds",
      "view_count",
    ],
    writable: [
      "banner_image_url",
      "category",
      "content",
      "content_json",
      "image_url",
      "image_urls",
      "is_active",
      "is_featured",
      "link_url",
      "title",
      "video_duration_seconds",
      "view_count",
    ],
  }),
  columnCategories: section({
    table: "column_categories",
    ...OPS_ALL,
    searchColumns: ["label"],
    serverPaginate: true,
    listColumns: ["id", "label", "sort_order", "is_active"],
    order: "sort_order",
    shiftSortOrder: true,
    columns: ["is_active", "label", "sort_order"],
    writable: ["is_active", "label", "sort_order"],
  }),
  faqs: section({
    table: "faqs",
    uploads: {
      answer: { kind: "image", folder: "faq-body", maxBytes: 3 * MB },
    },
    ...OPS_ALL,
    searchColumns: ["question"],
    serverPaginate: true,
    listColumns: ["id", "category", "question", "answer", "is_active"],
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "answer",
      "category",
      "content_json",
      "is_active",
      "question",
      "sort_order",
    ],
    writable: [
      "answer",
      "category",
      "content_json",
      "is_active",
      "question",
      "sort_order",
    ],
  }),
  mentorApplyFaqs: section({
    table: "mentor_apply_faqs",
    ...OPS_ALL,
    searchColumns: ["question"],
    serverPaginate: true,
    listColumns: [
      "id",
      "sort_order",
      "question",
      "answer",
      "is_active",
      "is_notice",
    ],
    order: "sort_order",
    shiftSortOrder: true,
    columns: ["answer", "is_active", "is_notice", "question", "sort_order"],
    writable: ["answer", "is_active", "is_notice", "question", "sort_order"],
  }),
  mentorApplyCopy: section({
    table: "mentor_apply_copy",
    ...OPS_ALL,
    searchColumns: ["label", "copy_value", "copy_key"],
    serverPaginate: true,
    listColumns: ["id", "label", "copy_value", "copy_key"],
    order: "sort_order",
    noCreate: true,
    columns: ["copy_key", "copy_value", "label", "sort_order"],
    writable: ["copy_key", "copy_value", "label"],
  }),
  learningDiagnosisV2SurveyCopy: section({
    table: "learning_diagnosis_v2_survey_copy",
    ...OPS_ALL,
    searchColumns: ["label", "copy_value", "copy_key"],
    serverPaginate: true,
    listColumns: ["id", "label", "copy_value", "copy_key"],
    order: "sort_order",
    noCreate: true,
    columns: ["copy_key", "copy_value", "label", "sort_order"],
    writable: ["copy_key", "copy_value", "label"],
  }),
  goalUniversityCuts: section({
    table: "goal_university_cuts",
    ...OPS_ALL,
    searchColumns: ["university_name", "department_name"],
    orderBy: [
      ["university_name", true],
      ["department_name", true],
      ["cut_type", true],
      ["id", true],
    ],
    serverPaginate: true,
    listColumns: [
      "id",
      "cut_type",
      "university_name",
      "department_name",
      "avg_cut",
      "source",
      "source_year",
      "is_active",
      "updated_at",
    ],
    columns: [
      "avg_cut",
      "cut_type",
      "department_key",
      "department_name",
      "is_active",
      "note",
      "source",
      "source_year",
      "university_key",
      "university_name",
    ],
    writable: [
      "avg_cut",
      "cut_type",
      "department_key",
      "department_name",
      "is_active",
      "note",
      "source",
      "source_year",
      "university_key",
      "university_name",
    ],
  }),
  popups: section({
    table: "popups",
    uploads: {
      image_url: { kind: "image", folder: "admin" },
      mobile_image_url: { kind: "image", folder: "admin" },
    },
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "content",
      "end_date",
      "image_url",
      "is_active",
      "mobile_image_url",
      "open_new_window",
      "sort_order",
      "start_date",
      "title",
      "url",
    ],
    writable: [
      "end_date",
      "image_url",
      "is_active",
      "mobile_image_url",
      "open_new_window",
      "sort_order",
      "start_date",
      "title",
      "url",
    ],
  }),
  banners: section({
    table: "banners",
    uploads: {
      image_url: { kind: "image", folder: "landing/hero", maxBytes: 2 * MB },
    },
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "button_link",
      "button_text",
      "display_seconds",
      "end_date",
      "highlight",
      "image_url",
      "is_active",
      "sort_order",
      "start_date",
      "subtitle",
      "tenant_id",
      "title",
    ],
    writable: [
      "button_link",
      "button_text",
      "display_seconds",
      "end_date",
      "highlight",
      "image_url",
      "is_active",
      "sort_order",
      "start_date",
      "subtitle",
      "tenant_id",
      "title",
    ],
  }),
  sideBanners: section({
    table: "home_side_banners",
    uploads: {
      image_url: { kind: "image", folder: "landing/hero", maxBytes: 2 * MB },
      mobile_image_url: {
        kind: "image",
        folder: "landing/hero",
        maxBytes: 2 * MB,
      },
    },
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "display_seconds",
      "end_date",
      "image_url",
      "is_active",
      "link_url",
      "mobile_image_url",
      "open_new_window",
      "sort_order",
      "start_date",
      "subtitle",
      "tenant_id",
      "title",
    ],
    writable: [
      "display_seconds",
      "end_date",
      "image_url",
      "is_active",
      "link_url",
      "mobile_image_url",
      "open_new_window",
      "sort_order",
      "start_date",
      "subtitle",
      "tenant_id",
      "title",
    ],
  }),
  footerImages: section({
    table: "footer_operator_images",
    uploads: {
      image_url: { kind: "image", folder: "landing/footer", maxBytes: 2 * MB },
    },
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: ["image_url", "is_active", "sort_order", "tenant_id", "title"],
    writable: ["image_url", "is_active", "sort_order", "tenant_id", "title"],
  }),
  universityAcceptances: section({
    table: "university_acceptances",
    uploads: {
      emblem_url: { kind: "image", folder: "landing/acceptance", maxBytes: MB },
    },
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "count",
      "emblem_url",
      "is_active",
      "name",
      "sort_order",
      "subtitle",
      "track",
    ],
    writable: [
      "count",
      "emblem_url",
      "is_active",
      "name",
      "sort_order",
      "subtitle",
      "track",
    ],
  }),
  programCategories: section({
    table: "program_categories",
    uploads: {
      icon_image_url: {
        kind: "image",
        folder: "landing/services",
        maxBytes: MB,
      },
    },
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "description",
      "icon",
      "icon_image_url",
      "is_active",
      "is_premium",
      "link",
      "name",
      "sort_order",
    ],
    writable: [
      "description",
      "icon",
      "icon_image_url",
      "is_active",
      "is_premium",
      "link",
      "name",
      "sort_order",
    ],
  }),
  mentorStrategies: section({
    table: "home_mentor_strategies",
    uploads: {
      photo_url: {
        kind: "image",
        folder: "landing/mentors/photos",
        maxBytes: MB,
      },
    },
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "badge",
      "card_width",
      "consent_confirmed",
      "description",
      "is_active",
      "link_url",
      "mentor_name",
      "open_new_window",
      "photo_layout",
      "photo_url",
      "sort_order",
      "title",
      "title_lines",
    ],
    writable: [
      "badge",
      "card_width",
      "consent_confirmed",
      "is_active",
      "mentor_name",
      "photo_layout",
      "photo_url",
      "sort_order",
      "title",
      "title_lines",
    ],
  }),
  pageContents: section({
    table: "page_contents",
    uploads: {
      image_url: { kind: "image", folder: "admin" },
      image_urls: { kind: "image", folder: "admin" },
    },
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    sortScope: "menu_group",
    columns: [
      "body",
      "button_link",
      "button_text",
      "image_url",
      "image_urls",
      "is_active",
      "menu_group",
      "menu_group_order",
      "menu_label",
      "slug",
      "sort_order",
      "subtitle",
      "title",
    ],
    writable: [
      "body",
      "button_link",
      "button_text",
      "image_url",
      "image_urls",
      "is_active",
      "menu_group",
      "menu_group_order",
      "menu_label",
      "slug",
      "sort_order",
      "subtitle",
      "title",
    ],
  }),
  premiumConsults: section({
    table: "premium_consult_requests",
    ...OPS_ALL,
    order: "created_at",
    noCreate: true,
    masks: { phone: "phone", email: "email" },
    columns: [
      "admin_note",
      "email",
      "message",
      "name",
      "phone",
      "service",
      "status",
    ],
    writable: [
      "admin_note",
      "email",
      "message",
      "name",
      "phone",
      "service",
      "status",
    ],
  }),
  refundRequests: section({
    table: "refund_requests",
    // 목록은 학생이 결제한 주문인지(student_paid)를 더한 뷰에서 읽는다. 줄 버튼(반려)의 판정에 쓴다(REV-02#5).
    listTable: "admin_refund_request_entries",
    // 행에 환불 계좌가 있다. 빈 객체라 목록은 가리지 않고, 내보내기에만 download 권한과 감사 기록을 건다.
    masks: {},
    // 환불 계좌, 토스 취소 응답, 지연 보상은 계좌번호가 들어 있어 싣지 않는다(REV-01-2#8).
    readColumns: [
      "id",
      "order_id",
      "order_name",
      "amount",
      "refund_method",
      "reason",
      "created_at",
      "completed_at",
      "status",
      "approval_status",
      "requested_by",
      "student_profile_id",
      "within_withdrawal",
      "account_parent_named",
      "student_paid",
      "student_name",
      "tenant_name",
      "paid_amount",
      "processed_by_name",
    ],
    listOnlyColumns: [
      "student_paid",
      "student_name",
      "tenant_name",
      "paid_amount",
      "processed_by_name",
    ],
    // 일반 수정은 없다. 관리자 메모는 전용 API(PATCH /api/admin/refund-requests/:id/memo)만 쓴다(REV-02-1#2.2).
    allowCreate: false,
    allowUpdate: false,
    allowDelete: false,
    noCreate: true,
    readOnly: true,
    columns: [],
    writable: [],
  }),
  refundLedger: section({
    table: "admin_refund_ledger",
    ...OPS_NONE,
    masks: {},
    order: "processed_at",
    readOnly: true,
    noCreate: true,
    columns: [],
    writable: [],
  }),
  winningSuhaengTopicDb: section({
    table: "winning_assessment_knowledge_items",
    ...OPS_ALL,
    fixedValues: { knowledge_type: "topic_pattern" },
    order: "created_at",
    knowledgeReview: true,
    columns: [
      "career_field",
      "content",
      "embedded_at",
      "embedding",
      "embedding_error",
      "embedding_model",
      "embedding_status",
      "grade",
      "is_active",
      "keywords",
      "knowledge_type",
      "last_reviewed_at",
      "memo",
      "rag_use",
      "search_text",
      "source",
      "source_link",
      "subject",
      "title",
    ],
    writable: [
      "career_field",
      "content",
      "grade",
      "is_active",
      "knowledge_type",
      "memo",
      "source",
      "source_link",
      "subject",
      "title",
    ],
  }),
  winningSuhaengResourceDb: section({
    table: "winning_assessment_knowledge_items",
    ...OPS_ALL,
    fixedValues: { knowledge_type: "verified_resource" },
    order: "created_at",
    knowledgeReview: true,
    columns: [
      "career_field",
      "content",
      "embedded_at",
      "embedding",
      "embedding_error",
      "embedding_model",
      "embedding_status",
      "grade",
      "is_active",
      "keywords",
      "knowledge_type",
      "last_reviewed_at",
      "memo",
      "rag_use",
      "search_text",
      "source",
      "source_link",
      "subject",
      "title",
    ],
    writable: [
      "career_field",
      "content",
      "grade",
      "is_active",
      "knowledge_type",
      "memo",
      "source",
      "source_link",
      "subject",
      "title",
    ],
  }),
  winningBaseData: section({
    table: "winning_base_data",
    ...OPS_ALL,
    order: "sort_order",
    shiftSortOrder: true,
    columns: [
      "content",
      "data_type",
      "is_active",
      "memo",
      "sort_order",
      "source",
      "title",
    ],
    writable: [
      "content",
      "data_type",
      "is_active",
      "memo",
      "sort_order",
      "source",
      "title",
    ],
  }),
  winningDbInputs: section({
    table: "winning_db_inputs",
    ...OPS_ALL,
    order: "created_at",
    columns: ["input_type", "memo", "parsed_data", "raw_data", "title"],
    writable: ["input_type", "memo", "parsed_data", "raw_data", "title"],
  }),
} satisfies Record<string, SectionEntry>;

/** 등록된 키만 돌려준다. constructor 같은 프로토타입 키는 거른다. */
export function getSection(key: string): SectionEntry | undefined {
  return Object.hasOwn(SECTIONS, key) ? SECTIONS[key as SectionKey] : undefined;
}
