// 학교생활기록부 원문은 받지 않는다. 화면과 서버가 파일 이름을 같은 규칙으로 거른다.

// "학생부" 뒤가 회장, 부문, 부스인 낱말과 전형 이름(학생부종합전형, 학생부교과전형)은 생활기록부가 아니다.
// "문서", "스캔", "스크린샷", "스샷"은 막는다.
const NAME_PATTERN =
  /생활기록부|생활세부사항기록부|생기부|학생부(?!회장|문(?!서)|스(?!캔|크|샷)|(?:종합|교과)전형)/;

export const STUDENT_RECORD_NAME_MESSAGE =
  "파일 이름에 생활기록부가 들어 있어 올릴 수 없어요. 직접 쓴 자료라면 이름을 바꿔 올려 주세요.";

export function hasStudentRecordName(fileName: string): boolean {
  // macOS 는 한글 파일 이름을 자모로 나눠(NFD) 보낸다.
  const flat = fileName.normalize("NFC").replace(/[\s\p{P}\p{Cf}]+/gu, "");
  return NAME_PATTERN.test(flat);
}
