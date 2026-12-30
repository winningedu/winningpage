// 학교생활기록부 원문은 받지 않는다. 화면과 서버가 파일 이름을 같은 규칙으로 거른다.

// 정식 명칭은 공백과 기호로 나눠 써도 막는다.
const FULL_NAME_PATTERN = /생활기록부|생활세부사항기록부/;

// 줄임말은 붙여 쓴 것만 막는다. 공백을 지우면 "학생 부모"가 "학생부모"가 된다.
// "학생부"에 다른 낱말이나 전형 이름이 붙어 이어지면 생활기록부가 아니다.
const SHORT_NAME_PATTERN =
  /생기부|학생부(?!회장|문(?!서)|스(?!캔|크|샷)|모(?!음)|담|교재|전형|종합(?!본)|교과|위주)/;

export const STUDENT_RECORD_NAME_MESSAGE =
  "파일 이름에 생활기록부가 들어 있어 올릴 수 없어요. 직접 쓴 자료라면 이름을 바꿔 올려 주세요.";

export function hasStudentRecordName(fileName: string): boolean {
  // macOS 는 한글 파일 이름을 자모로 나눠(NFD) 보낸다.
  const name = fileName.normalize("NFC").replace(/\p{Cf}+/gu, "");
  return (
    FULL_NAME_PATTERN.test(name.replace(/[\s\p{P}]+/gu, "")) ||
    SHORT_NAME_PATTERN.test(name)
  );
}
