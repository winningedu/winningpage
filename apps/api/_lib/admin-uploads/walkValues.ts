// 저장 payload(문자열, 배열, 객체, BlockNote JSON) 안의 문자열을 모두 훑어 URL 을 찾고 바꾼다.

/** 값 안의 모든 문자열에서 pattern(g 플래그)에 맞는 것을 모은다. */
export function collectMatches(
  value: unknown,
  pattern: RegExp,
  matches: RegExpExecArray[] = [],
): RegExpExecArray[] {
  if (typeof value === "string") {
    matches.push(...value.matchAll(pattern));
  } else if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      collectMatches(item, pattern, matches);
    }
  }
  return matches;
}

/** 맞는 부분을 replace 결과로 바꾼 새 값. 입력은 건드리지 않는다. */
export function replaceMatches(
  value: unknown,
  pattern: RegExp,
  replace: (whole: string, group: string) => string,
): unknown {
  if (typeof value === "string") return value.replace(pattern, replace);
  if (Array.isArray(value)) {
    return value.map((item) => replaceMatches(item, pattern, replace));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        replaceMatches(item, pattern, replace),
      ]),
    );
  }
  return value;
}
