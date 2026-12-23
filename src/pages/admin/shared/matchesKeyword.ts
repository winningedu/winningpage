import { disassemble, getChoseong } from "es-hangul";

export function matchesKeyword(text: string, keyword: string): boolean {
  const q = keyword.trim().toLowerCase();
  if (text.toLowerCase().includes(q)) return true;
  // 윈도우 한글 입력기는 이어 친 "ㄱㅅ" 을 "ㄳ" 한 글자로 합치므로 풀어서 비교한다.
  return /^[ㄱ-ㅎ\s]+$/.test(q) && getChoseong(text).includes(disassemble(q));
}
