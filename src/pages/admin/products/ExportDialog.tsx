import { useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import type { AdminProduct } from "@/pages/admin/products/api";
import {
  buildExportRows,
  downloadProductsXlsx,
  EXPORT_COLUMNS,
} from "@/pages/admin/products/exportRows";

interface ExportDialogProps {
  // 지금 표에 보이는 행(고른 카테고리와 탭).
  products: readonly AdminProduct[];
  onClose: () => void;
}

// 엑셀 내려받기 항목 선택(PRD-01#7). 처음에는 모든 칸을 고른 상태다.
export default function ExportDialog({ products, onClose }: ExportDialogProps) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () => new Set(EXPORT_COLUMNS.map((column) => column.key)),
  );

  function toggle(key: string) {
    setChosen((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  function download() {
    downloadProductsXlsx(buildExportRows(products, [...chosen]));
    onClose();
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            내려받을 항목 선택
          </DialogTitle>
        </DialogHeader>

        <ul className="grid grid-cols-2 gap-3">
          {EXPORT_COLUMNS.map((column) => (
            <li key={column.key}>
              <Label className="min-h-6 cursor-pointer gap-2 py-1 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={chosen.has(column.key)}
                  onChange={() => toggle(column.key)}
                />
                {column.label}
              </Label>
            </li>
          ))}
        </ul>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            닫기
          </Button>
          <Button type="button" disabled={chosen.size === 0} onClick={download}>
            내려받기
          </Button>
        </DialogFooter>
      </DialogContentBox>
    </Dialog>
  );
}
