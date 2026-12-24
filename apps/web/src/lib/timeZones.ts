// 시간대 선택지: 브라우저가 아는 IANA 이름. UTC 와 현재 값이 목록에 없으면 더한다.
export function timeZoneOptions(current: string): string[] {
  const names = new Set(Intl.supportedValuesOf("timeZone"));
  names.add("UTC");
  if (current) names.add(current);
  return [...names].sort();
}
