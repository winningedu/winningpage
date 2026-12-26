/**
 * QA 행303, 305. 타이머 합산과 수기 입력값을 병합하는 정책. daily-record.ts 의 GET(mergeTimerIntoRecord)과
 * POST(studyHours 검증) 둘 다 같은 정책을 써야 해서 한 곳에 모았다. 순수 계산만 한다
 * (DB 읽기/쓰기 없음, 부작용 없음).
 *
 * max를 쓰고 더하지 않는 이유: study_hours가 단일 컬럼이라 수기 입력분과 타이머
 * 측정분을 구분해 저장할 곳이 없다. 학생이 타이머로 2시간을 재고 카드에서 "대략
 * 2시간"을 다시 수기로 입력(빠른 추가 칩)하면 단순 합산은 겹치는 시간을 이중
 * 계산한다. 타이머가 항상 최소 보장값이 되고, 수기 입력은 그 위로만 늘릴 수 있다.
 *
 * 호출부 주의: daily-record.ts 의 handlePost에서 이 함수가 돌려주는 값은 calculateDailyBonusV2의
 * studyHours 인자로 그대로 흘러간다. 즉 타이머 시간이 확률 delta 계산에도 영향을
 * 준다(의도된 동작). 이 함수 자체는 그 계산을 하지 않고 시간 값만 병합한다.
 */
export function mergeStudyHoursWithTimer(
  manualHours: number,
  timerHours: number,
) {
  return Math.max(manualHours, timerHours);
}
