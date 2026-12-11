import { useState } from "react";
import { formatDateTime } from "#core/time/format.js";
import {
  TableBody,
  TableCell,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { EvalRun } from "@/pages/admin/knowledge/evals/api";
import { diffMetrics } from "@/pages/admin/knowledge/evals/form";
import {
  formatMetric,
  formatParams,
  RECALL_KS,
} from "@/pages/admin/knowledge/evals/format";
import { Td, Th } from "@/pages/admin/knowledge/evals/TableCells";
import { AdminTableFrame } from "@/pages/admin/shared/AdminTableFrame";

function formatDiff(value: number | null): string {
  if (value === null) return "";
  const text = value.toFixed(3);
  return value > 0 ? `+${text}` : text;
}

function formatDate(iso: string): string {
  return formatDateTime(iso);
}

export default function HistoryTab({ runs }: { runs: EvalRun[] }) {
  const [selected, setSelected] = useState<string[]>([]);

  function toggle(id: string) {
    setSelected((prev) =>
      prev.includes(id)
        ? prev.filter((value) => value !== id)
        : [...prev, id].slice(-2),
    );
  }

  // 비교는 앞 실행(오래된 쪽)에서 뒤 실행으로 본다.
  const picked = runs
    .filter((run) => selected.includes(run.id))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const [before, after] = picked;

  return (
    <div className="space-y-6">
      {before && after && (
        <div className="bg-white p-6 shadow-sm">
          <h2 className="text-xl font-semibold">두 실행 비교</h2>
          <div className="mt-1 text-xs text-muted-foreground">
            앞 {formatDate(before.created_at)} / 뒤{" "}
            {formatDate(after.created_at)}
          </div>
          <AdminTableFrame label="두 실행 비교" className="mt-4 max-w-[40rem]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <Th>지표</Th>
                <Th>앞 실행</Th>
                <Th>뒤 실행</Th>
                <Th>차이</Th>
              </TableRow>
            </TableHeader>
            <TableBody>
              {diffMetrics(before.metrics, after.metrics).map((row) => (
                <TableRow key={row.label}>
                  <TableCell className="font-medium">{row.label}</TableCell>
                  <Td>{formatMetric(row.before)}</Td>
                  <Td>{formatMetric(row.after)}</Td>
                  <TableCell
                    className={`font-medium ${(row.diff ?? 0) > 0 ? "text-primary" : (row.diff ?? 0) < 0 ? "text-destructive" : ""}`}
                  >
                    {formatDiff(row.diff)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </AdminTableFrame>
        </div>
      )}

      <div className="bg-white p-6 shadow-sm">
        <div className="mb-4 text-sm text-muted-foreground">
          최근 실행 {runs.length}건 / 두 건을 고르면 지표 차이를 보여 줍니다.
        </div>
        <AdminTableFrame label="최근 실행">
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <Th>비교</Th>
              <Th>실행 시각</Th>
              <Th>모드</Th>
              <Th>파라미터</Th>
              <Th>질의 수</Th>
              {RECALL_KS.map((k) => (
                <Th key={k}>recall@{k}</Th>
              ))}
              <Th>MRR</Th>
              <Th>메모</Th>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell
                  colSpan={11}
                  className="py-12 text-center text-muted-foreground"
                >
                  실행 이력이 없습니다.
                </TableCell>
              </TableRow>
            ) : (
              runs.map((run) => (
                <TableRow key={run.id}>
                  <Td>
                    <input
                      type="checkbox"
                      aria-label={`${formatDate(run.created_at)} 실행 비교`}
                      className="accent-primary"
                      checked={selected.includes(run.id)}
                      onChange={() => toggle(run.id)}
                    />
                  </Td>
                  <Td>{formatDate(run.created_at)}</Td>
                  <Td>{run.mode === "hybrid" ? "하이브리드" : "벡터"}</Td>
                  <Td className="whitespace-normal">
                    {formatParams(run.params)}
                  </Td>
                  <Td>{run.query_count}</Td>
                  {RECALL_KS.map((k) => (
                    <Td key={k}>{formatMetric(run.metrics.recall[k])}</Td>
                  ))}
                  <Td>{formatMetric(run.metrics.mrr)}</Td>
                  <Td className="whitespace-normal">{run.note}</Td>
                </TableRow>
              ))
            )}
          </TableBody>
        </AdminTableFrame>
      </div>
    </div>
  );
}
