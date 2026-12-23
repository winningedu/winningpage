import { disassemble, disassembleToGroups, getChoseong } from "es-hangul";

export function matchesKeyword(text: string, keyword: string): boolean {
  const q = keyword.trim().toLowerCase();
  const lower = text.toLowerCase();
  if (lower.includes(q)) return true;
  if (matchesSyllables(lower, q)) return true;
  // 윈도우 한글 입력기는 이어 친 "ㄱㅅ" 을 "ㄳ" 한 글자로 합치므로 풀어서 비교한다.
  return /^[ㄱ-ㅎ\s]+$/.test(q) && getChoseong(text).includes(disassemble(q));
}

/** 어느 글자 위치부터 검색어를 음절마다 온전한 글자나 초성만으로 맞춘다. */
function matchesSyllables(text: string, keyword: string): boolean {
  const syllables = disassembleToGroups(text).map((jamo) => jamo.join(""));
  const matchesFrom = (index: number, keys: string): boolean => {
    const syllable = syllables[index];
    if (syllable === undefined) return false;
    // 마지막 음절은 치는 도중일 수 있다(김태우 에서 김태운).
    return (
      syllable.startsWith(keys) ||
      (keys.startsWith(syllable) &&
        matchesFrom(index + 1, keys.slice(syllable.length))) ||
      (keys[0] === syllable[0] && matchesFrom(index + 1, keys.slice(1)))
    );
  };
  const keys = disassemble(keyword);
  return syllables.some((_, index) => matchesFrom(index, keys));
}
