// 검색어를 완성형 한글 범위 정규식으로 바꾼다. 원본 열에 그대로 imatch 로 쓴다.
// PostgreSQL 17 과 PostgREST 로 확인한 문자열이라 결과를 바꾸면 다시 확인해야 한다.

interface KeywordColumns {
  text: readonly [string, ...string[]];
  phone?: string;
}

const CHO = [..."ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ"];
const JONG = ["", ..."ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"];
const SPLIT: Record<string, string> = {
  ㄳ: "ㄱㅅ",
  ㄵ: "ㄴㅈ",
  ㄶ: "ㄴㅎ",
  ㄺ: "ㄹㄱ",
  ㄻ: "ㄹㅁ",
  ㄼ: "ㄹㅂ",
  ㄽ: "ㄹㅅ",
  ㄾ: "ㄹㅌ",
  ㄿ: "ㄹㅍ",
  ㅀ: "ㄹㅎ",
  ㅄ: "ㅂㅅ",
};
// ㅗ ㅜ ㅡ 는 겹모음으로 이어질 수 있다.
const GROW: Record<number, number> = { 8: 4, 13: 4, 18: 2 };
const GAP = "[^ㄱ-ㅎ가-힣\\s]*";

const at = (l: number, v: number, t: number) =>
  String.fromCharCode(0xac00 + (l * 21 + v) * 28 + t);
const escapeRegex = (s: string) => s.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
const jamosOf = (c: string) => [...(SPLIT[c] ?? c)];
const initial = (c: string) => {
  const l = CHO.indexOf(c);
  return `[${c}${at(l, 0, 0)}-${at(l, 20, 27)}]`;
};

function syllablePattern(ch: string, last: boolean): string {
  const n = ch.charCodeAt(0) - 0xac00;
  const t = n % 28;
  const v = Math.floor(n / 28) % 21;
  const l = Math.floor(n / 588);
  if (!t) {
    if (!last) return ch;
    return `[${at(l, v, 0)}-${at(l, v + (GROW[v] ?? 1) - 1, 27)}]`;
  }
  const jamo = JONG[t] as string;
  const two = SPLIT[jamo];
  const open = at(l, v, 0);
  // 마지막 글자의 받침은 겹받침으로 자랄 수 있다.
  const grown = last
    ? JONG.flatMap((f, k) =>
        k && (f === jamo || SPLIT[f]?.[0] === jamo) ? [at(l, v, k)] : [],
      ).join("")
    : ch;
  const alts = [`[${grown}]`];
  if (two) {
    const [first, second] = [two.charAt(0), two.charAt(1)];
    alts.push(at(l, v, JONG.indexOf(first)) + initial(second));
    alts.push(open + initial(first) + initial(second));
  } else alts.push(open + initial(jamo));
  return `(${alts.join("|")})`;
}

export function koreanPattern(keyword: string): string {
  const q = keyword.trim().normalize("NFC");
  if (/^[ㄱ-ㅎ\s]+$/.test(q))
    return [...q]
      .flatMap(jamosOf)
      .map((c) => (/\s/.test(c) ? c : initial(c)))
      .join(GAP);
  const chars = [...q];
  return chars
    .map((ch, i) => {
      if (/[ㄱ-ㅎ]/.test(ch)) return jamosOf(ch).map(initial).join("");
      if (!/[가-힣]/.test(ch)) return escapeRegex(ch);
      return syllablePattern(ch, i === chars.length - 1);
    })
    .join("");
}

// 게이트웨이는 요청 URL 이 약 25,300자부터 400 이다(2026-12-24 dev 실측). 헤더와 다른 조건의 몫을 남긴다.
const OR_MAX_ENCODED_LENGTH = 20_000;

const quote = (value: string) => `"${value.replace(/[\\"]/g, "\\$&")}"`;

// 뒤 4자리 앞에 숫자가 3개 이상 있어야 한다. 7자리 미만은 maskPhone 이 전부 가리므로 검색으로도 알 수 없어야 한다.
const phoneTail = (digits: string) =>
  `^([^0-9]*[0-9]){3,}[^0-9]*${[...digits].join("[^0-9]*")}[^0-9]*$`;

/** PostgREST `.or()` 에 넘길 문자열. 검색어가 비면 null 이고 조건을 걸지 않는다. */
export function keywordOr(
  keyword: string,
  { text, phone }: KeywordColumns,
): string | null {
  const q = keyword.trim();
  if (!q) return null;
  const build = (value: string) => {
    const pattern = quote(koreanPattern(value));
    const conditions = text.map((column) => `${column}.imatch.${pattern}`);
    if (phone && /^[0-9]{4}$/.test(value))
      conditions.push(`${phone}.match.${quote(phoneTail(value))}`);
    return conditions.join(",");
  };
  const chars = [...q.normalize("NFC")];
  let conditions = build(q);
  while (encodeURIComponent(conditions).length > OR_MAX_ENCODED_LENGTH) {
    chars.pop();
    conditions = build(chars.join(""));
  }
  return conditions;
}
