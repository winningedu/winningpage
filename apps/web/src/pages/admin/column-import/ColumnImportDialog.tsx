import { useQuery } from "@tanstack/react-query";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import { columnImportList } from "@winning/shared/column-import/contract.js";
import { useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import { Dialog, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ApiError, api } from "@/lib/http/client";

interface ColumnImportDialogProps {
  onClose: () => void;
  onImported: () => void;
}

const reasonOf = (error: unknown) =>
  error instanceof ApiError ? error.detail : "요청을 처리하지 못했습니다.";

/** 원본 사이트 칼럼 중 이 사이트에 없는 것을 골라 가져온다. 열려 있을 때만 그린다. */
export default function ColumnImportDialog({
  onClose,
}: ColumnImportDialogProps) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const candidates = useQuery({
    queryKey: ["admin", "column-import"],
    queryFn: ({ signal }) =>
      api.get("admin/column-import", { signal }).json(columnImportList),
    // 열 때마다 새로 받고, 고르는 동안에는 목록을 바꾸지 않는다.
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const items = candidates.data?.items ?? [];
  const allSelected =
    items.length > 0 && items.every((item) => selected.has(item.id));

  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContentBox className="flex max-h-[85dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>위닝에듀 칼럼 가져오기</DialogTitle>
        </DialogHeader>

        {candidates.isPending && <p>칼럼을 불러오는 중입니다.</p>}
        {candidates.isError && (
          <div className="flex flex-col items-start gap-2">
            <p role="alert" className="text-destructive">
              {reasonOf(candidates.error)}
            </p>
            <Button
              variant="outline"
              type="button"
              onClick={() => candidates.refetch()}
            >
              다시 시도
            </Button>
          </div>
        )}
        {candidates.isSuccess && items.length === 0 && (
          <p>가져올 칼럼이 없습니다.</p>
        )}
        {items.length > 0 && (
          <>
            <label className="flex items-center gap-2 font-bold">
              <input
                type="checkbox"
                className="accent-primary"
                checked={allSelected}
                onChange={() =>
                  setSelected(
                    new Set(allSelected ? [] : items.map((item) => item.id)),
                  )
                }
              />
              전체 선택
            </label>
            <ul className="min-h-0 divide-y overflow-y-auto">
              {items.map((item) => (
                <li key={item.id} className="py-2">
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1 shrink-0 accent-primary"
                      checked={selected.has(item.id)}
                      onChange={() => toggle(item.id)}
                    />
                    <span className="min-w-0 wrap-break-word">
                      <span className="block font-medium">{item.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {item.category && `${item.category} | `}
                        {formatDateTimeDotted(item.created_at)}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" type="button" onClick={onClose}>
            닫기
          </Button>
          <Button type="button" disabled={selected.size === 0}>
            가져오기
          </Button>
        </div>
      </DialogContentBox>
    </Dialog>
  );
}
