import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import {
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  errorText,
  postSweep,
  type SweepResponse,
} from "@/pages/admin/knowledge/evals/api";
import ErrorBox from "@/pages/admin/knowledge/evals/ErrorBox";
import {
  isSameParams,
  type KnowledgeType,
  type SweepDraft,
  sortSweepItems,
  toSweepGrid,
} from "@/pages/admin/knowledge/evals/form";
import {
  formatMetric,
  formatParams,
  RECALL_KS,
} from "@/pages/admin/knowledge/evals/format";
import { Td, Th } from "@/pages/admin/knowledge/evals/TableCells";
import type { EvalParams } from "@/pages/admin/knowledge/evals/types";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";
import {
  ActionButton,
  Field,
  TextInput,
} from "@/pages/admin/shared/formFields";

const EMPTY_SWEEP_DRAFT: SweepDraft = {
  rrfK: "",
  weights: "",
  matchThreshold: "",
};

export default function SweepSection({
  knowledgeType,
  productionParams,
  onSaved,
}: {
  knowledgeType: KnowledgeType;
  productionParams: EvalParams;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<SweepDraft>(EMPTY_SWEEP_DRAFT);
  const [result, setResult] = useState<SweepResponse | null>(null);
  const [message, setMessage] = useState("");

  const sweep = useMutation({
    mutationFn: postSweep,
    onSuccess: (data) => {
      setResult(data);
      onSaved();
    },
    onError: (e) => setMessage(errorText(e)),
  });
  const busy = sweep.isPending;

  function run() {
    if (busy) return;
    const parsed = toSweepGrid(draft);
    if (!parsed.ok) {
      setMessage(parsed.message);
      return;
    }
    setMessage("");
    sweep.mutate({ knowledgeType, grid: parsed.grid });
  }

  const items = result ? sortSweepItems(result.items) : [];

  return (
    <div className="bg-white p-6 shadow-sm">
      <h2 className="text-xl font-semibold">조합 비교</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        하이브리드 모드로 목록의 모든 조합을 돌립니다. 조합은 24개까지이고 빈
        칸은 운영값 하나로 채웁니다.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="w-[12rem]">
          <Field label="RRF k 목록">
            <TextInput
              value={draft.rrfK}
              onChange={(rrfK) => setDraft((prev) => ({ ...prev, rrfK }))}
              placeholder={`예 20, ${productionParams.rrfK}`}
            />
          </Field>
        </div>
        <div className="w-[16rem]">
          <Field label="가중치 쌍(단어:의미) 목록">
            <TextInput
              value={draft.weights}
              onChange={(weights) => setDraft((prev) => ({ ...prev, weights }))}
              placeholder={`예 ${productionParams.fullTextWeight}:${productionParams.semanticWeight}, 0.5:1.5`}
            />
          </Field>
        </div>
        <div className="w-[12rem]">
          <Field label="threshold 목록">
            <TextInput
              value={draft.matchThreshold}
              onChange={(matchThreshold) =>
                setDraft((prev) => ({ ...prev, matchThreshold }))
              }
              placeholder={`예 0.45, ${productionParams.matchThreshold}`}
            />
          </Field>
        </div>
        <ActionButton onClick={run} disabled={busy}>
          {busy ? "비교 중" : "조합 비교 실행"}
        </ActionButton>
      </div>
      {message && (
        <div className="mt-4">
          <ErrorBox message={message} />
        </div>
      )}
      {result && (
        <div className="mt-4">
          <div className="mb-2 text-sm text-muted-foreground">
            질의 {result.queryCount}건 / 굵은 행이 운영값 조합입니다.
          </div>
          <AdminTableFrame label="조합 비교">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <Th>RRF k</Th>
                <Th>단어 가중치</Th>
                <Th>의미 가중치</Th>
                <Th>threshold</Th>
                {RECALL_KS.map((k) => (
                  <Th key={k}>recall@{k}</Th>
                ))}
                <Th>MRR</Th>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((item) => {
                const isProduction = isSameParams(
                  item.params,
                  productionParams,
                );
                return (
                  <TableRow
                    key={formatParams(item.params)}
                    className={`${isProduction ? "bg-amber-50 font-semibold" : ""} ${item.status === "skipped" ? "text-muted-foreground" : ""}`}
                  >
                    <Td>{item.params.rrfK}</Td>
                    <Td>{item.params.fullTextWeight}</Td>
                    <Td>{item.params.semanticWeight}</Td>
                    <Td>{item.params.matchThreshold}</Td>
                    {item.status === "done" ? (
                      <>
                        {RECALL_KS.map((k) => (
                          <Td key={k}>
                            {formatMetric(item.metrics.recall[k])}
                          </Td>
                        ))}
                        <Td>{formatMetric(item.metrics.mrr)}</Td>
                      </>
                    ) : (
                      <TableCell colSpan={RECALL_KS.length + 1}>
                        시간 예산을 넘겨 건너뛰었습니다.
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </AdminTableFrame>
        </div>
      )}
    </div>
  );
}
