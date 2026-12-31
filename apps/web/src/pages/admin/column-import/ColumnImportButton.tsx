import { useState } from "react";
import { Button } from "@/components/ui/button";
import { site } from "@/config/site";
import ColumnImportDialog from "@/pages/admin/column-import/ColumnImportDialog";

interface ColumnImportButtonProps {
  /** 한 건 이상 가져온 뒤 목록을 다시 받는다. */
  onImported: () => void;
}

/** 교육칼럼의 다른 사이트 칼럼 가져오기. 원본 주소가 없는 사이트에는 그리지 않는다. */
export default function ColumnImportButton({
  onImported,
}: ColumnImportButtonProps) {
  const [open, setOpen] = useState(false);
  if (!site.columnSourceUrl) return null;
  return (
    <>
      <Button
        size="lg"
        variant="outline"
        type="button"
        onClick={() => setOpen(true)}
      >
        위닝에듀 칼럼 가져오기
      </Button>
      {open && (
        <ColumnImportDialog
          onClose={() => setOpen(false)}
          onImported={onImported}
        />
      )}
    </>
  );
}
