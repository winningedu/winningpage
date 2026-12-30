// 학생종합현황표의 서비스 줄에서 그 학생 계정으로 들어간다.

import { useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/http/client";
import { startStudentEntry } from "@/lib/premium-entry/actions";

type Props = Parameters<typeof startStudentEntry>[0];

export default function EnterStudentButton({ studentId, service }: Props) {
  const start = useMutation({ mutationFn: startStudentEntry });
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        disabled={start.isPending}
        onClick={() => start.mutate({ studentId, service })}
      >
        학생 계정으로 들어가기
      </Button>
      {start.error && (
        <p role="alert" className="text-app-caption text-destructive">
          {start.error instanceof ApiError
            ? start.error.detail
            : "학생 계정으로 들어가지 못했어요. 잠시 뒤 다시 시도해 주세요"}
        </p>
      )}
    </div>
  );
}
