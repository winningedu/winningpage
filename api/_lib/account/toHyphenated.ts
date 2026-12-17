/** 숫자만 남긴 번호를 3-4-4 또는 3-3-4 하이픈 표기로 바꾼다. 다른 길이는 그대로다. */
export function toHyphenated(digits: string): string {
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return digits;
}
