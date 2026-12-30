// 프리미엄 학생 줄에서 그 학생의 종합 화면을 여는 버튼.

import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { CONSOLE_BASE } from "@/pages/console/menu";

export default function OverviewButton({ studentId }: { studentId: string }) {
  const navigate = useNavigate();
  return (
    <Button
      type="button"
      variant="outline"
      onClick={() =>
        navigate(`${CONSOLE_BASE}/overview-sheet?studentId=${studentId}`)
      }
      className="h-9 rounded-lg border-line px-3 text-app-label font-semibold text-primary"
    >
      학생종합코칭
    </Button>
  );
}
