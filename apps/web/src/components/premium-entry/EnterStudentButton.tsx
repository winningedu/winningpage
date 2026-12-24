// 학생종합현황표의 서비스 줄에서 그 학생 계정으로 들어간다.

import { Button } from "@/components/ui/button";
import { startStudentEntry } from "@/lib/premium-entry/actions";

type Props = Parameters<typeof startStudentEntry>[0];

export default function EnterStudentButton({ studentId, service }: Props) {
  return (
    <Button
      type="button"
      size="sm"
      onClick={() => void startStudentEntry({ studentId, service })}
    >
      학생 계정으로 들어가기
    </Button>
  );
}
