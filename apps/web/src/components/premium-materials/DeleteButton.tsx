import { useState } from "react";
import { useDeleteMaterial } from "@/components/premium-materials/api";
import { errorText } from "@/components/premium-materials/errorText";
import { Button } from "@/components/ui/button";

interface Props {
  base: string;
  studentId: string;
  id: string;
}

// 콘솔과 본사의 확인창이 달라 버튼 자리에서 한 번 더 묻는다.
export default function DeleteButton({ base, studentId, id }: Props) {
  const remove = useDeleteMaterial(base, studentId);
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setConfirming(true)}
      >
        지우기
      </Button>
    );
  }
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="destructive"
        disabled={remove.isPending}
        onClick={() => remove.mutate(id)}
      >
        지우기 확인
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setConfirming(false)}
      >
        취소
      </Button>
      {remove.error ? (
        <span role="alert" className="text-destructive">
          {errorText(remove.error, "자료를 지우지 못했어요.")}
        </span>
      ) : null}
    </>
  );
}
