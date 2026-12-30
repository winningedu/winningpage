// 모든 화면 위에서 한 번 돈다. 새로고침 때 진입을 확인하고, 끝난 까닭을 알린다.

import { useEffect } from "react";
import { useToast } from "@/context/ToastContext";
import { ApiError } from "@/lib/http/client";
import { verifyStudentEntry } from "@/lib/premium-entry/actions";
import { endStudentEntry, takeEndedNotice } from "@/lib/premium-entry/state";

export default function EntryGuard() {
  const { info } = useToast();

  useEffect(() => {
    if (takeEndedNotice())
      info(
        "학생 계정 진입이 끝났어요. 다시 들어가려면 학생 목록에서 골라 주세요.",
        { duration: 6000 },
      );
    // 401, 403 은 남은 진입을 끝낸다. 네트워크 오류와 5xx 는 그대로 둔다(다음 요청을 서버가 판단한다).
    verifyStudentEntry().catch((error: unknown) => {
      if (
        error instanceof ApiError &&
        (error.status === 401 || error.status === 403)
      )
        endStudentEntry();
    });
  }, [info]);

  return null;
}
