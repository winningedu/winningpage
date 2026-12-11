import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ActionButton,
  Field,
  TextInput,
} from "@/pages/admin/shared/formFields";
import { useCanEditSection } from "@/pages/admin/shared/sectionEditAccess";
import {
  errorMessage,
  type PricingResponse,
  putPricing,
  telemetryKeys,
} from "@/pages/admin/telemetry/api";
import { formatDate, NO_DATA } from "@/pages/admin/telemetry/format";
import {
  emptyPricingRow,
  fromPricing,
  MODEL_PLACEHOLDERS,
  type PricingRow,
  toPricingBody,
} from "@/pages/admin/telemetry/pricingForm";

// 첫 행만 눈에 보이는 라벨을 달고, 나머지 행은 화면 낭독용 이름만 둔다.
function rowLabel(index: number, text: string) {
  return index === 0 ? text : <span className="sr-only">{text}</span>;
}

export default function PricingTab({ initial }: { initial: PricingResponse }) {
  const canEdit = useCanEditSection();
  const [rows, setRows] = useState<PricingRow[]>(() =>
    initial.pricing && Object.keys(initial.pricing).length > 0
      ? fromPricing(initial.pricing)
      : [emptyPricingRow()],
  );
  const [updatedAt, setUpdatedAt] = useState(initial.updatedAt);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: putPricing,
    onSuccess: (data) => {
      setRows(fromPricing(data.pricing));
      setUpdatedAt(new Date().toISOString());
      setSaved(true);
      queryClient.invalidateQueries({ queryKey: telemetryKeys.pricing() });
    },
    onError: (e) => {
      setError(errorMessage(e));
      setSaved(false);
    },
  });
  const busy = mutation.isPending;

  function patch(index: number, change: Partial<PricingRow>) {
    setSaved(false);
    setRows((prev) =>
      prev.map((r, i) => (i === index ? { ...r, ...change } : r)),
    );
  }

  function save() {
    if (busy) return;
    const body = toPricingBody(rows);
    if (!body.ok) {
      setError(body.message);
      setSaved(false);
      return;
    }
    setError("");
    mutation.mutate(body.pricing);
  }

  return (
    <div className="bg-white p-6 shadow-sm">
      <div className="mb-4 text-sm text-muted-foreground">
        모델별 단가(USD per 1M 토큰). 마지막 저장{" "}
        {formatDate(updatedAt) || NO_DATA}
      </div>
      <div className="space-y-2">
        {rows.map((row, index) => (
          // 행은 순서가 곧 정체성이고 중간 삽입이 없어 index 키를 쓴다.
          // biome-ignore lint/suspicious/noArrayIndexKey: 행 정체성이 순서뿐이다
          <div key={index} className="flex items-end gap-3">
            <div className="w-[16rem]">
              <Field label={rowLabel(index, "모델명")}>
                <TextInput
                  value={row.model}
                  readOnly={!canEdit}
                  onChange={(model) => patch(index, { model })}
                  placeholder={MODEL_PLACEHOLDERS[index] ?? ""}
                />
              </Field>
            </div>
            <div className="w-[10rem]">
              <Field label={rowLabel(index, "입력")}>
                <TextInput
                  value={row.input}
                  readOnly={!canEdit}
                  onChange={(input) => patch(index, { input })}
                />
              </Field>
            </div>
            <div className="w-[10rem]">
              <Field label={rowLabel(index, "캐시 입력")}>
                <TextInput
                  value={row.cachedInput}
                  readOnly={!canEdit}
                  onChange={(cachedInput) => patch(index, { cachedInput })}
                />
              </Field>
            </div>
            <div className="w-[10rem]">
              <Field label={rowLabel(index, "출력")}>
                <TextInput
                  value={row.output}
                  readOnly={!canEdit}
                  onChange={(output) => patch(index, { output })}
                />
              </Field>
            </div>
            {canEdit && (
              <ActionButton
                variant="light"
                aria-label={`삭제 ${index + 1}번째 행`}
                onClick={() => {
                  setSaved(false);
                  setRows((prev) => prev.filter((_, i) => i !== index));
                }}
              >
                삭제
              </ActionButton>
            )}
          </div>
        ))}
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"
        >
          {error}
        </div>
      )}
      {saved && (
        <div
          role="status"
          className="mt-4 border border-green-300 bg-green-50 px-3 py-2 text-sm font-medium text-green-700"
        >
          단가를 저장했습니다.
        </div>
      )}

      {canEdit && (
        <div className="mt-4 flex gap-2">
          <ActionButton
            variant="light"
            onClick={() => setRows((prev) => [...prev, emptyPricingRow()])}
          >
            행 추가
          </ActionButton>
          <ActionButton onClick={save} disabled={busy}>
            {busy ? "저장 중..." : "저장"}
          </ActionButton>
        </div>
      )}
    </div>
  );
}
