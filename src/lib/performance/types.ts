// 리포트류 화면(§5.11 주제 상세 모달 / §5.13 설계 리포트 / §5.16 평가 리포트)이 공유하는
// "섹션 라벨 + 본문" 렌더러 — docs/수행평가-상세-명세.md §10.2 P9가 `SectionedReportView`
// 신설을 명시한 그 컴포넌트다. §8.5 단정 「섹션 라벨 렌더는 신규 `SectionedReportView`가
// 담당한다」 — 이 컴포넌트가 **섹션 껍데기(라벨 + 위계 + 접근성)를 단독으로 소유**한다.
//
// ── 본문 형태 2종 (P10에서 두 번째가 추가됐다)
//   ① `text` — 평문 단락 1개(1rem w500 `ink-sub`). §5.11 「본문 구조 (단정)」이 전제하는
//      2요소 구조다. 하위 키-값도 목록도 없다.
//   ② `blocks` — §8.5 블록 배열(`keyValue`/`plainList`/`group`/…). §5.13 설계 리포트처럼
//      섹션 내부가 `키: 값` + 중첩 목록인 구조다(§5.13 「본문 내부 하위 구조」).
//   한 섹션은 둘 중 **하나**만 갖는다. 둘 다 있으면 `blocks`가 이긴다(더 구체적인 계약).
//
// **역할 경계 — 이 컴포넌트 ↔ 블록 뷰(`renderBlock` + `blocks/*`)**
//   · 섹션 **바깥**(라벨 `<h3>`, `aria-labelledby`, 섹션 간 gap 2.5rem, 라벨↔본문 gap
//     0.5rem, 빈 섹션 제거)은 전부 이 컴포넌트 책임이다.
//   · 섹션 **안**의 마크업(키-값 행, 목록, group 중첩)은 전부 블록 뷰 책임이고 이 컴포넌트는
//     `renderBlock`에 그대로 넘긴다 — §5.13 하위 구조를 여기서 다시 해석하지 않는다.
//   · 블록의 **모양(색·굵기·보더·간격)** 은 둘 다의 책임이 아니다. 블록 뷰는 admission-*
//     클래스 이름만 내고, 수행평가 룩은 `PerformanceReportSurface`가 그 클래스에 CSS를
//     입힌다(§6.2 「`AdmissionSurface`는 재사용 불가 — 스타일 신설 필요」). 즉 `blocks`를
//     쓰는 호출부는 **반드시 `PerformanceReportSurface`로 감싸야 한다** — 감싸지 않으면
//     대입 모집요강 룩(흰 카드 + `#d7d7d7` 보더 + 13.5px w800)이 새거나, 그쪽 CSS가
//     로드되지 않은 라우트에서는 무스타일 평문이 된다.
//
// **빈 섹션 처리**: `text`가 없는 섹션은 통째로 렌더하지 않는다(`PerformanceSidebar`가 빈
// 프로필 값의 줄을 통째로 빼는 관례와 동일 — 없는 자리에 플레이스홀더 문구를 지어내지 않는다).
// 섹션이 전부 비면 이 컴포넌트는 `null`을 반환한다 — 호출부가 별도 빈 상태 문구를 원하면
// 그건 호출부(모달) 몫이다(스텁을 여기서 만들지 않는다). 호출부가 렌더 전에 "빈 상태인가"를
// 미리 알아야 하는 경우(예: 확정 버튼 비활성화) `getVisibleSections`를 그대로 재사용한다 —
// 필터 로직을 두 곳에서 따로 구현하면 갈라질 위험이 있다.
//
// **필터 조건**: `label`이 `typeof === 'string'`이고 trim 후 비어있지 않아야 하며, 본문이
// `text`(비어있지 않은 문자열) **또는** `blocks`(비어있지 않은 배열) 중 하나로 실재해야 한다.
// 현재는 서버 계약(`buildDetail`·`buildSections`가 항상 문자열·라벨을 채움)상 문자열이 아닌
// 값이나 빈 라벨이 오지 않지만, 이 컴포넌트는 P11에서도 재사용될 전제라 계약을 코드로
// 못박는다 — `String(x || '')`는 객체를 `'[object Object]'`로 통과시키는 함정이 있고, `label`이
// 없으면 `<h3>`이 빈 채로 렌더되어 `aria-labelledby`가 가리키는 접근 이름이 공백이 된다.
//
// **접근성**: 라벨을 `<h3>`으로, 본문을 그 라벨을 가리키는 `<p>`로 두고 `<section
// aria-labelledby>`로 묶는다 — 라벨을 `<p>`로만 두면 스크린리더가 라벨과 본문을 구분하지
// 못한다. 호출부(다이얼로그)의 제목이 `<h2>`이므로 `<h3>`는 그 아래 위계와 자연스럽게
// 이어진다. `id`는 `useId()` 기반이라 같은 페이지에 여러 인스턴스가 떠도 충돌하지 않는다.
export interface ReportSection {
  id?: string;
  label: string;
  text?: string;
  // `renderBlock`(admission 도메인, 이 배치 밖)의 실제 파라미터 타입은 `Block`(판별 유니언)
  // 이지만, 이 컴포넌트를 호출하는 여러 리포트 모달(§5.13/§5.16, 일부는 이 배치 밖)이
  // 서버 봉투를 느슨한 객체 배열로만 타입해 넘긴다 — 여기서 `Block[]`로 좁히면 그 호출부들과
  // 구조적으로 어긋난다. 느슨한 타입을 유지하고 `renderBlock` 호출부에서만 캐스팅한다.
  blocks?: Record<string, unknown>[];
}

export interface Topic {
  id: string;
  title: string;
  subtitle?: string;
  tags?: string[];
  detail?: Array<{ id?: string; label: string; text: string }>;
}

export interface EvaluationReport {
  score: number | null;
  summary: string;
  sections: ReportSection[];
  /** 리포트 저장 시각 ISO(서버 응답). 표지 저장일 칸에 쓴다. */
  updatedAt?: string | null;
}

/**
 * 수행평가 호출 결과(/api/performance/*, ky 클라이언트). HTTP 실패는 던지지 않고 서버의 code, 문구, 확장 멤버로 돌려준다.
 * 서버는 problem(RFC 9457)으로 답하고, 예전 { error: { code, message } } 의 형제 키(tenantReason, max 등)는 확장 멤버다.
 * 서버에 닿지 못한 실패(네트워크, 타임아웃)와 계약 불일치(SchemaValidationError)는 그대로 던진다. 호출부가 NETWORK 로 감싼다.
 */
export type PerformanceResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      status: number;
      code: string;
      /** 서버가 준 문구. problem 이 아닌 본문(504 빈 본문 등)이면 null 이라 호출부가 폴백 문구를 쓴다. */
      message: string | null;
      // 확장 멤버는 코드마다 달라 호출부가 필요한 키만 읽는다(예전 data 와 같은 취급).
      // biome-ignore lint/suspicious/noExplicitAny: 코드별 확장 멤버
      extra: Record<string, any>;
    };
