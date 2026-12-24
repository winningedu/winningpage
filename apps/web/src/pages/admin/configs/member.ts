import { MENTOR_APPLICATION_STATUS_OPTIONS } from "@/pages/admin/shared/formFields";
import type { FieldOption } from "@/pages/admin/types";

interface MemberColumn {
  key: string;
  label: string;
  type?: "date" | "money" | "maskedPhone";
  options?: FieldOption[];
}

interface MemberField {
  key: string;
  label: string;
  type:
    | "text"
    | "date"
    | "number"
    | "select"
    | "radioBoolean"
    | "checkbox"
    | "textarea";
  required?: boolean;
  options?: FieldOption[];
  placeholder?: string;
}

interface MemberCrudConfig {
  title: string;
  table: string;
  searchPlaceholder: string;
  order: string;
  excel?: boolean;
  noCreate?: boolean;
  columns: MemberColumn[];
  fields: MemberField[];
  defaults: Record<string, unknown>;
}

// mentorApplications: custom:true 컴포넌트(MentorApplicationsAdmin)가 목록만 AdminTable로
// 재사용하고 상세/폼은 자체 렌더한다 — fields/defaults가 없는 게 정상 형태다.
interface MemberCustomConfig {
  title: string;
  table: string;
  searchPlaceholder: string;
  order: string;
  readOnly: true;
  custom: true;
  customComponentKey: string;
  columns: MemberColumn[];
}

type MemberConfig = MemberCrudConfig | MemberCustomConfig;

export const memberConfigs: Record<string, MemberConfig> = {
  // 계약 종료 회원 삭제와 삭제 로그(스쿨멘토, 5번 본사 관리 화면). 메뉴는 tenants 권한을 같이 쓰고(canAccessSection 별칭)
  // 위닝에서는 메뉴가 보여도 서버(member-purge 라우트의 사이트 검사)가 거절한다. 화면은 custom 컴포넌트가 그린다.
  memberPurge: {
    title: "계약 종료 회원 삭제",
    table: "tenants",
    searchPlaceholder: "",
    order: "name",
    readOnly: true,
    custom: true,
    customComponentKey: "memberPurge",
    columns: [],
  },
  memberPurgeLogs: {
    title: "삭제 로그",
    table: "admin_access_logs",
    searchPlaceholder: "",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "memberPurgeLogs",
    columns: [],
  },

  // 위닝에듀 프리미엄 회원 지정. 데이터는 /api/admin/premium-designations 가 주고
  // apps/web/src/pages/admin/premium-designations 가 전부 그린다.
  premiumDesignations: {
    title: "프리미엄 회원 지정",
    table: "premium_designations",
    searchPlaceholder: "",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "premiumDesignations",
    columns: [],
  },

  // 성장설계 회차 운영(growthReports): 회차 목록, 상세, 실패 회차 복구, 이용권 부여.
  // 데이터는 /api/admin/growth-* 가 합성해 내려주므로 제네릭 CRUD 가 아니라
  // custom 컴포넌트(apps/web/src/pages/admin/growth/GrowthReportsAdmin.tsx)가 전부 그린다.
  growthReports: {
    title: "성장설계 회차",
    table: "growth_reports",
    searchPlaceholder: "이름 또는 이메일 검색",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "growthReports",
    columns: [
      { key: "studentName", label: "학생" },
      { key: "status", label: "상태" },
    ],
  },

  // 자기평가서 세션 운영(selfevalSessions): 세션 목록, 상세, 실패 세션 복구, 이용권 부여.
  // 데이터는 /api/admin/selfeval-* 가 합성해 내려주므로 제네릭 CRUD 가 아니라
  // custom 컴포넌트(apps/web/src/pages/admin/selfeval/SelfevalSessionsAdmin.tsx)가 전부 그린다.
  selfevalSessions: {
    title: "자기평가서 세션",
    table: "selfeval_sessions",
    searchPlaceholder: "이름, 이메일 또는 과목 검색",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "selfevalSessions",
    columns: [
      { key: "studentName", label: "학생" },
      { key: "status", label: "상태" },
    ],
  },

  // AI 호출 계기판(aiTelemetry): 모델 호출 요약, 호출 목록, 자료 인용, 단가 설정.
  // 데이터는 /api/admin/ai-telemetry 가 합성해 내려주므로 제네릭 CRUD 가 아니라
  // custom 컴포넌트(apps/web/src/pages/admin/telemetry/TelemetryAdmin.tsx)가 전부 그린다.
  aiTelemetry: {
    title: "AI 호출 계기판",
    table: "ai_model_calls",
    searchPlaceholder: "",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "aiTelemetry",
    columns: [
      { key: "service", label: "서비스" },
      { key: "model", label: "모델" },
    ],
  },

  // 지식 검색 품질 평가(knowledgeEvals): 기준 문제집, 평가 실행과 조합 비교, 실행 이력.
  // 문제집은 custom 컴포넌트가 클라이언트 Supabase 로 직접 읽고 쓰고, 실행은
  // /api/admin/knowledge-eval 이 한다(apps/web/src/pages/admin/knowledge/evals/EvalsAdmin.tsx).
  knowledgeEvals: {
    title: "지식 검색 품질 평가",
    table: "knowledge_golden_queries",
    searchPlaceholder: "",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "knowledgeEvals",
    columns: [
      { key: "grade", label: "학년" },
      { key: "subject", label: "과목" },
    ],
  },

  // 기관 관리(2026-09-22) — profiles/products/coupons.org_code(자유
  // 입력 text)를 대체하는 마스터 테이블 화면. tenants 테이블엔 insert 정책이
  // 없다(신설은 fn_create_tenant RPC 전용, WC067 최고 관리자 게이트) — 목록·
  // 등록 폼 모두 custom 컴포넌트가 직접 다룬다(apps/web/src/pages/admin/tenants/TenantsAdmin.tsx).
  // columns 는 목록에서만 쓰인다(members 와 같은 관례).
  tenants: {
    title: "기관 관리",
    table: "tenants",
    searchPlaceholder: "기관명 검색",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "tenants",
    columns: [
      { key: "name", label: "이름" },
      { key: "region", label: "지역" },
      { key: "org_type", label: "기관 유형" },
      { key: "code", label: "소속코드" },
      // 정산·영업 우선순위 등 내부 판단 재료라 회원에게는 어떤 경로로도
      // 노출되지 않는다(tenants.tier 코멘트, 20260922002929) — 노출 여부가
      // 불확실해 일단 어드민 화면에만 라벨로 구분해 보여준다(판단 근거는
      // TenantsAdmin.tsx 주석 참고).
      { key: "tier", label: "등급(내부용)" },
      { key: "created_at", label: "생성일", type: "date" },
    ],
  },

  // 회원 목록 + 고객 상세 — QA 182 의 「고객조회상담」 메인메뉴를 별도로 만들지
  // 않고 이 화면에 통합한다(사용자 확정 2026-08-22). 상세는 탭 6개(고객상세정보/
  // 이용서비스/결제내역/상담/알림톡·문자/서비스이용내역)이고, profiles 한 테이블이
  // 아니라 parent_child_links·program_access·orders 를 함께 읽으며 개인정보 마스킹
  // 토글이 필요해 제네릭 AdminForm 으로는 표현할 수 없다. mentorApplications 와 같은
  // 방식으로 목록만 AdminTable 을 재사용한다(apps/web/src/pages/admin/members/MembersAdmin.tsx).
  //
  // ⚠️ 이 전환으로 **제네릭 편집 폼이 사라진다.** 이전에는 이 탭에서 회원 정보를
  //    자유 편집할 수 있었는데, 와이어프레임의 고객 상세는 조회 화면이라 편집
  //    수단을 두지 않았다. 회원 정보 수정이 실제로 필요하면 어떤 필드를 누가 고칠
  //    수 있는지부터 정하고 다시 붙인다(권한 체계와 함께 가는 게 맞다).
  //
  // columns 는 목록에서만 쓰인다 — 와이어프레임 목록의
  // "번호 | 회원명 | 가입 유형 | 이메일 | 전화번호 | 가입일 | 더보기" 순서를 따른다.
  // 전화번호에 maskedPhone 을 쓰는 이유는 목록이 한 화면에 수십 명을 늘어놓기
  // 때문이다 — 상세에서만 마스킹 해제 버튼으로 원본을 본다.
  members: {
    title: "회원 목록",
    table: "profiles",
    searchPlaceholder: "회원명, 아이디, 연락처 뒤 4자리 검색",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "members",
    columns: [
      { key: "name", label: "회원명" },
      { key: "member_type", label: "가입 유형" },
      { key: "email", label: "이메일" },
      { key: "phone", label: "전화번호", type: "maskedPhone" },
      // 학부모 핸드폰 — 학생 계정의 연락·복구 채널로 승격된 값(2026-09-03). 값이
      // 없는 회원이 대부분이라 formatValue가 "-"로 채운다(전화번호 컬럼과 같은
      // maskedPhone 마스킹 규칙을 따른다).
      { key: "guardian_phone", label: "학부모 핸드폰", type: "maskedPhone" },
      // 회원구분 — dev 에서 QA 186 으로 추가된 관리자 전용 컬럼(20260822000011).
      // 회원은 못 보고 관리자만 본다. 값은 고정 목록이 아니라 자유 텍스트다
      // (일반회원 / OO학교 / OO기관 / OO캠퍼스 / OO기업 / 기타).
      //
      // ⚠️ 이 config 가 custom 으로 바뀌면서 제네릭 편집 폼이 사라졌다. 그래서
      //    회원구분 **편집**은 MembersAdmin 상세의 「고객 상세 정보」 탭이 맡는다
      //    (apps/web/src/pages/admin/members/MembersAdmin.tsx) — 목록에서 값만 보이고 고칠
      //    데가 없으면 QA 186 요구가 반쪽이 된다.
      { key: "member_category", label: "회원구분" },
      // QA G4 — 생년월일/소속코드/학교명/지역/이용서비스 5열 추가(2026-08-27).
      // service_labels 는 profiles 테이블 컬럼이 아니라 MembersAdmin.loadRows()가
      // program_access 를 별도로 묶어 각 행에 얹어주는 파생 필드다(active 상태만,
      // 콤마 조인). 값이 없으면 formatValue가 "-"로 채운다.
      { key: "birth_date", label: "생년월일", type: "date" },
      // 2026-09-22 — org_code(자유 입력 text) → tenant_name(tenants FK 조인,
      // MembersAdmin.loadRows()가 program_access 와 같은 방식으로 얹는 파생
      // 필드다) 로 교체.
      { key: "tenant_name", label: "소속" },
      { key: "school_name", label: "학교명" },
      { key: "region", label: "지역" },
      { key: "service_labels", label: "이용서비스" },
      { key: "created_at", label: "가입일", type: "date" },
    ],
  },

  // 멘토(콜멘토) 지원서 조회 — 30여 개 필드 + 동의 5종 + 비공개 버킷 증빙 파일이라
  // columns/fields 기반 제네릭 AdminTable/AdminForm에 그대로 얹기 어렵다(특히 파일 열람은
  // createSignedUrl이 필요해 제네릭 image/file 필드의 getPublicUrl 관용구를 쓸 수 없다).
  // custom: true + customComponentKey로 premiumBookPages와 동일한 패턴을 따르되, 목록만은
  // AdminTable을 재사용한다(파일 하단 MentorApplicationsAdmin 참고). columns는 그 목록에서만
  // 쓰인다 — 상세/상태변경은 컴포넌트 내부 bespoke 렌더링.
  mentorApplications: {
    title: "멘토 신청 내역",
    table: "mentor_applications",
    searchPlaceholder: "이름, 대학교, 학과, 휴대폰 뒤 4자리 검색",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "mentorApplications",
    columns: [
      { key: "created_at", label: "제출일", type: "date" },
      { key: "name", label: "이름" },
      { key: "university", label: "대학교" },
      { key: "major", label: "학과·학부" },
      { key: "phone", label: "휴대폰", type: "maskedPhone" },
      {
        key: "status",
        label: "상태",
        options: MENTOR_APPLICATION_STATUS_OPTIONS,
      },
    ],
  },
  // 서비스이용횟수조정(serviceCreditAdjust): 고객별 6개 서비스 이용횟수를 수기로 추가하거나 차감한다.
  // custom 컴포넌트(apps/web/src/pages/admin/service-credit/ServiceCreditAdjustAdmin.tsx)가 전부 그린다.
  serviceCreditAdjust: {
    title: "서비스이용횟수조정",
    table: "program_access_grants",
    searchPlaceholder: "",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "serviceCreditAdjust",
    columns: [{ key: "program_key", label: "서비스" }],
  },
  // 심화탐구 세션 운영(inquirySessions): 세션 목록, 생성 상태 상세, 실패 세션 복구, 이용권 부여.
  // custom 컴포넌트(apps/web/src/pages/admin/inquiry/InquirySessionsAdmin.tsx)가 전부 그린다.
  inquirySessions: {
    title: "심화탐구 세션",
    table: "inquiry_sessions",
    searchPlaceholder: "이름 또는 이메일 검색",
    order: "created_at",
    readOnly: true,
    custom: true,
    customComponentKey: "inquirySessions",
    columns: [
      { key: "studentName", label: "학생" },
      { key: "status", label: "상태" },
    ],
  },
};
