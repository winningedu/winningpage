import { useMutation, useQuery } from "@tanstack/react-query";
import { formatDateTimeDotted } from "@winning/core/time/format.js";
import {
  columnImported,
  columnImportList,
} from "@winning/shared/column-import/contract.js";
import { useEffect, useRef, useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/lib/http/client";
import { confirmAdmin } from "@/pages/admin/shared/confirmAdmin";
import { problemDetail } from "@/pages/admin/shared/problemDetail";

interface ColumnImportDialogProps {
  onClose: () => void;
  onRunEnd: () => void;
}

interface ImportResult {
  done: ReadonlySet<string>;
  failed: ReadonlyMap<string, string>;
}

interface ImportRun {
  ids: string[];
  publish: boolean;
}

/** 사진이 여러 장인 칼럼은 기본 15초를 넘을 수 있다. */
const IMPORT_TIMEOUT_MS = 60_000;

const reasonOf = (error: unknown) =>
  problemDetail(error, "요청을 처리하지 못했습니다.");

/** 원본 사이트 칼럼 중 이 사이트에 없는 것을 골라 가져온다. 열려 있을 때만 그린다. */
export default function ColumnImportDialog({
  onClose,
  onRunEnd,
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
  const [position, setPosition] = useState(0);
  const [result, setResult] = useState<ImportResult>({
    done: new Set(),
    failed: new Map(),
  });
  // 뒤로 가기 등으로 창이 사라지면 남은 것을 보내지 않는다. 다시 연 창의 실행과 겹치면 같은 칼럼이 두 번 들어간다.
  const unmounted = useRef(false);
  useEffect(() => {
    unmounted.current = false;
    return () => {
      unmounted.current = true;
    };
  }, []);
  // 한 건씩 보낸다. 한 건의 실패가 나머지를 막지 않는다.
  const importing = useMutation({
    mutationFn: async ({ ids, publish }: ImportRun) => {
      const done = new Set(result.done);
      const failed = new Map<string, string>();
      for (const [index, id] of ids.entries()) {
        if (unmounted.current) break;
        setPosition(index + 1);
        try {
          await api
            .post("admin/column-import", {
              json: { id, publish },
              timeout: IMPORT_TIMEOUT_MS,
            })
            .json(columnImported);
          done.add(id);
        } catch (error) {
          failed.set(id, reasonOf(error));
        }
      }
      return { done, failed };
    },
    onSuccess: (next) => {
      setResult(next);
      setSelected(new Set(next.failed.keys()));
      // 시간 초과로 실패해도 서버에는 들어갔을 수 있어 결과와 상관없이 다시 받는다.
      onRunEnd();
    },
  });
  const running = importing.isPending;
  // 확인창은 이 창 바깥에 있어, 거기서 누르거나 Esc 를 눌러도 이 창은 닫지 않는다.
  const [confirming, setConfirming] = useState(false);
  const items = (candidates.data?.items ?? []).filter(
    (item) => !result.done.has(item.id),
  );
  const chosen = items.filter((item) => selected.has(item.id));
  const allSelected =
    items.length > 0 && items.every((item) => selected.has(item.id));

  function toggle(id: string) {
    const next = new Set(selected);
    if (!next.delete(id)) next.add(id);
    setSelected(next);
  }

  async function publishNow(ids: string[]) {
    setConfirming(true);
    const confirmed = await confirmAdmin({
      title: `선택한 ${ids.length}건을 확인 없이 바로 공개할까요?`,
      description:
        "본문에 '위닝에듀' 이름이나 링크가 남아 있어도 그대로 사이트에 보입니다. 확인하지 않고 공개한 글에서 생기는 문제는 공개한 분이 직접 책임지셔야 합니다.",
      confirmLabel: "바로 공개",
      destructive: true,
    });
    setConfirming(false);
    if (confirmed && !unmounted.current) {
      importing.mutate({ ids, publish: true });
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !running && !confirming && onClose()}
    >
      <DialogContentBox
        className="flex max-h-[85dvh] flex-col sm:max-w-lg"
        showCloseButton={!running}
      >
        <DialogHeader>
          <DialogTitle>위닝에듀 칼럼 가져오기</DialogTitle>
          <DialogDescription>
            임시저장으로 가져온 칼럼은 공개로 바꾸기 전까지 사이트에 보이지
            않습니다.
          </DialogDescription>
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
                disabled={running}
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
                      disabled={running}
                      onChange={() => toggle(item.id)}
                    />
                    <span className="min-w-0 wrap-break-word">
                      <span className="block font-medium">{item.title}</span>
                      <span className="block text-xs text-muted-foreground">
                        {item.category && `${item.category} | `}
                        {formatDateTimeDotted(item.created_at)}
                      </span>
                      {result.failed.has(item.id) && (
                        <span className="block text-xs text-destructive">
                          {result.failed.get(item.id)}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}

        {importing.data && !running && (
          <p role="status">
            {importing.variables.ids.length - importing.data.failed.size}건을{" "}
            {importing.variables.publish
              ? "바로 공개했습니다."
              : "임시저장으로 가져왔습니다. 목록에서 확인한 뒤 공개로 바꿔 주세요."}
            {importing.data.failed.size > 0 &&
              ` ${importing.data.failed.size}건은 가져오지 못했습니다.`}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {running && (
            <p aria-live="polite" className="mr-auto">
              {position} / {importing.variables.ids.length}
            </p>
          )}
          <Button
            variant="outline"
            type="button"
            disabled={running}
            onClick={onClose}
          >
            닫기
          </Button>
          <Button
            variant="outline"
            type="button"
            disabled={running || chosen.length === 0}
            onClick={() => publishNow(chosen.map((item) => item.id))}
          >
            확인 없이 바로 공개
          </Button>
          <Button
            type="button"
            disabled={running || chosen.length === 0}
            onClick={() =>
              importing.mutate({
                ids: chosen.map((item) => item.id),
                publish: false,
              })
            }
          >
            임시저장으로 가져오기
          </Button>
        </div>
      </DialogContentBox>
    </Dialog>
  );
}
