// 목표관리 온보딩(7단계 위저드) 폼 옵션·카피 정본 — docs/figma-goal/part-01.md~part-04.md
// 카피 기준. 과거 src/data/goalOnboardingMock.ts 에서 이관(2026-08-20, FF 응집도 —
// 사용처 옆 배치).

// UNIVERSITY_OPTIONS(대학 11곳 고정 목업)는 삭제됐다 — UniversitySelect.tsx가
// apps/web/src/lib/goal/universitySearch.ts로 goal_university_cuts를 직접 검색한다
// (mock 삭제 후속 UoW, 2026-08-20).

// QA 행290・291 재설계 — 내신・모의고사 입력을 "현재 학년 4회차 고정"에서 고1~고3 전
// 시퀀스로 확장한다(qa3-held-high-design.md §2・§3). 키는 계산 모듈
// (packages/core/goal/calc/primitives.ts getRemainingNaesin/getRemainingMogo)의 순번 표가 쓰는
// `${gradeLabel}_${examLabel}` 조합과 정확히 일치해야 한다 — 그 표를 재구현하지 않고
// apps/api/_routes/goal/intake.ts가 그대로 재사용하기 위해서다(계산 모듈은 동결 대상).
export interface FlowEntry {
  key: string;
  grade: "g1" | "g2" | "g3";
  gradeLabel: "고1" | "고2" | "고3";
  examLabel: string;
}
