// 학교생활기록부 원문은 받지 않는다. 화면과 서버가 파일 이름을 같은 규칙으로 거른다.

const NAME_WORDS = ["생활기록부", "생기부", "학생부"];

export const STUDENT_RECORD_NAME_MESSAGE =
  "파일 이름에 생활기록부가 들어 있어 올릴 수 없어요. 직접 쓴 자료라면 이름을 바꿔 올려 주세요.";

export function hasStudentRecordName(fileName: string): boolean {
  // macOS 는 한글 파일 이름을 자모로 나눠(NFD) 보낸다.
  const flat = fileName.normalize("NFC").replace(/\s+/g, "");
  return NAME_WORDS.some((word) => flat.includes(word));
}
