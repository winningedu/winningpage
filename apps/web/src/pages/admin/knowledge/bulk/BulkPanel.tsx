// 위닝 수행 주제 DB, 위닝 수행 자료 DB 목록 상단의 엑셀 일괄 등록 패널.
// 흐름: 내려받기 / 올리기, 파싱 미리보기 모달, 중복 검사(정확 일치는 기본 제외,
// 근사 일치는 경고), 반영(api/admin/knowledge-bulk) 뒤 임베딩 backfill 을 embedded 가
// 0 이 될 때까지 반복한다. 단계 전이는 flow.ts, 판단은 plan.ts, 파싱은 xlsx.ts.
// 이 파일은 버튼 두 개와 미리보기 Dialog 껍데기만 든다. 서버 호출 순서는 run.ts.

import { useMutation } from "@tanstack/react-query";
import { bulkKnowledgeTypeSchema } from "@winning/shared/knowledge/contract.js";
import { Download } from "lucide-react";
import { useReducer, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { DialogContentBox } from "@/components/DialogContentBox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  postEmbedBackfill,
  postKnowledgeBulk,
  postKnowledgeDedupe,
} from "@/pages/admin/knowledge/api";
import ApplyProgress from "@/pages/admin/knowledge/bulk/ApplyProgress";
import { dedupeSummary } from "@/pages/admin/knowledge/bulk/DedupeResult";
import {
  bulkReducer,
  INITIAL_BULK_STATE,
  isBulkBusy,
} from "@/pages/admin/knowledge/bulk/flow";
import PreviewTable from "@/pages/admin/knowledge/bulk/PreviewTable";
import { defaultSelection } from "@/pages/admin/knowledge/bulk/plan";
import { runApply, runDedupe } from "@/pages/admin/knowledge/bulk/run";
import {
  exportKnowledgeRowsToXlsx,
  type KnowledgeBulkField,
  parseKnowledgeRowsFromXlsx,
} from "@/pages/admin/knowledge/bulk/xlsx";
import { downloadXlsx } from "@/pages/admin/knowledge/bulk/xlsxDownload";

interface PanelConfig {
  title: string;
  fields: KnowledgeBulkField[];
  fixedValues: Record<string, unknown>;
  defaults: Record<string, unknown>;
}

interface PanelProps {
  config: PanelConfig;
  // 내려받기와 올리기 비교에 쓰는 섹션 전체 행. 목록이 가진 행과 따로 읽는다.
  readRows: () => Promise<Record<string, unknown>[]>;
  rowCount?: number | undefined;
  onReload: () => void;
}

export default function BulkPanel({
  config,
  readRows,
  rowCount,
  onReload,
}: PanelProps) {
  const knowledgeType = bulkKnowledgeTypeSchema.parse(
    config.fixedValues.knowledge_type,
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [state, dispatch] = useReducer(bulkReducer, INITIAL_BULK_STATE);
  // 서버 호출은 useMutation 으로 돌리고, 호출 중이면 단계 전이와 별개로 버튼을 막는다.
  const dedupeCall = useMutation({ mutationFn: postKnowledgeDedupe });
  const bulkCall = useMutation({ mutationFn: postKnowledgeBulk });
  const backfillCall = useMutation({
    mutationFn: () => postEmbedBackfill(knowledgeType),
  });
  const downloadCall = useMutation({
    mutationFn: async () =>
      downloadXlsx(
        exportKnowledgeRowsToXlsx(await readRows(), config.fields),
        config.title,
        new Date(),
      ),
    onError: (error) =>
      dispatch({
        type: "fileFailed",
        message: `내려받지 못했습니다: ${error.message}`,
      }),
  });
  // 고른 파일을 읽어 미리보기를 만들기까지. 그사이 다른 파일을 고르면 결과가 섞인다.
  const [reading, setReading] = useState(false);
  const busy =
    reading ||
    isBulkBusy(state) ||
    downloadCall.isPending ||
    dedupeCall.isPending ||
    bulkCall.isPending ||
    backfillCall.isPending;
  const draft = "parse" in state ? state : null;
  const dedupe = "dedupe" in state ? state.dedupe : null;
  const candidateCount = draft
    ? draft.parse.inserts.length + draft.parse.updates.length
    : 0;

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    dispatch({ type: "fileStarted" });
    setReading(true);
    await readFile(file);
    setReading(false);
  }

  async function readFile(file: File) {
    let rows: Record<string, unknown>[];
    try {
      rows = await readRows();
    } catch (error) {
      dispatch({
        type: "fileFailed",
        message: `기존 자료를 읽지 못했습니다: ${(error as Error).message}`,
      });
      return;
    }
    try {
      const workbook = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const parse = await parseKnowledgeRowsFromXlsx(workbook, {
        fields: config.fields,
        fixedValues: config.fixedValues,
        defaults: config.defaults,
        existingIds: new Set(rows.map((row) => String(row.id))),
      });
      dispatch({
        type: "fileParsed",
        parse,
        selected: defaultSelection(parse, []),
      });
    } catch (error) {
      dispatch({
        type: "fileFailed",
        message: `파일을 읽지 못했습니다: ${(error as Error).message}`,
      });
    }
  }

  function handleDedupe() {
    if (state.phase !== "parsed" && state.phase !== "checked") return;
    void runDedupe({
      knowledgeType,
      parse: state.parse,
      dispatch,
      dedupe: dedupeCall.mutateAsync,
    });
  }

  function handleApply() {
    if (state.phase !== "checked") return;
    void runApply({
      knowledgeType,
      parse: state.parse,
      selected: state.selected,
      dispatch,
      onReload,
      bulk: bulkCall.mutateAsync,
      backfill: () => backfillCall.mutateAsync(),
    });
  }

  const notice =
    state.phase === "done" || state.phase === "error" ? state.message : "";
  const error = "error" in state ? state.error : "";
  const progress = "progress" in state ? state.progress : "";

  return (
    <div className="mb-6 bg-white p-4 text-sm shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="font-semibold">엑셀 일괄 등록</div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => downloadCall.mutate()}
            disabled={busy}
          >
            <Download aria-hidden="true" />
            {rowCount === undefined
              ? "엑셀 내려받기"
              : `엑셀 내려받기 (${rowCount.toLocaleString()}행)`}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            엑셀 올리기
          </Button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx"
            onChange={handleFileChange}
            tabIndex={-1}
            className="sr-only"
            disabled={busy}
            aria-label={`${config.title} xlsx 파일 선택`}
          />
        </div>
      </div>

      {notice && (
        <p className="mt-3 border border-border bg-muted/50 px-3 py-2 text-xs font-medium text-foreground">
          {notice}
        </p>
      )}

      <Dialog
        open={draft !== null}
        disablePointerDismissal
        onOpenChange={(open, eventDetails) => {
          if (open) return;
          // 반영 중에 닫으면 결과를 보지 못한 채 반영이 끝난다. 진행 중에는 모든 닫기를 막는다.
          // eventDetails.cancel(): Base UI onOpenChange 취소 API (SensitiveActionGate 와 같은 방식)
          if (busy) {
            eventDetails.cancel();
            return;
          }
          dispatch({ type: "close" });
        }}
      >
        <DialogContentBox className="sm:max-w-[60rem]">
          <DialogHeader>
            <DialogTitle>{config.title} 엑셀 올리기 미리보기</DialogTitle>
            <DialogDescription>
              신규 {draft?.parse.inserts.length ?? 0}건, 수정{" "}
              {draft?.parse.updates.length ?? 0}건, 오류{" "}
              {draft?.parse.errors.length ?? 0}건{dedupeSummary(dedupe)}
            </DialogDescription>
          </DialogHeader>

          {draft && (
            <div className="max-h-[50vh] overflow-y-auto">
              <PreviewTable
                parse={draft.parse}
                dedupe={dedupe}
                selected={draft.selected}
                disabled={busy}
                onToggle={(rowNo) => dispatch({ type: "toggle", rowNo })}
              />
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="break-words border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <ApplyProgress
              progress={progress}
              selectedCount={draft?.selected.size ?? 0}
            />
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={handleDedupe}
                disabled={busy || candidateCount === 0}
              >
                중복 검사
              </Button>
              <Button
                type="button"
                size="lg"
                className="font-semibold"
                onClick={handleApply}
                disabled={busy || !dedupe || (draft?.selected.size ?? 0) === 0}
              >
                반영
              </Button>
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => dispatch({ type: "close" })}
                disabled={busy}
              >
                취소
              </Button>
            </div>
          </div>
        </DialogContentBox>
      </Dialog>
    </div>
  );
}
