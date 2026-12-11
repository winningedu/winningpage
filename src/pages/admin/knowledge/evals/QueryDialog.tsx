import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { DialogContentBox } from "@/components/DialogContentBox";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  createGoldenQuery,
  failureText,
  type GoldenQuery,
  patchGoldenQuery,
  searchKnowledgeResources,
} from "@/pages/admin/knowledge/evals/api";
import {
  EMPTY_GOLDEN_DRAFT,
  type GoldenDraft,
  type KnowledgeType,
  toGoldenRow,
} from "@/pages/admin/knowledge/evals/form";
import ResourceTitle, {
  TITLES_ERROR,
} from "@/pages/admin/knowledge/evals/ResourceTitle";
import type {
  ExpectedResource,
  GoldenRowInput,
  ResourceTitles,
} from "@/pages/admin/knowledge/evals/types";
import {
  ActionButton,
  Field,
  Textarea,
  TextInput,
} from "@/pages/admin/shared/formFields";

interface QueryDialogProps {
  knowledgeType: KnowledgeType;
  target: GoldenQuery | null;
  titles: ResourceTitles;
  onClose: () => void;
  onSaved: () => void;
}

function draftFrom(target: GoldenQuery | null): GoldenDraft {
  if (!target) return EMPTY_GOLDEN_DRAFT;
  return {
    grade: target.grade,
    subject: target.subject,
    career: target.career ?? "",
    selectedTopic: target.selected_topic ?? "",
    assessmentInfo: target.assessment_info ?? "",
    note: target.note ?? "",
    expected: target.expected_resource_ids,
  };
}

export default function QueryDialog({
  knowledgeType,
  target,
  titles,
  onClose,
  onSaved,
}: QueryDialogProps) {
  const [draft, setDraft] = useState<GoldenDraft>(() => draftFrom(target));
  // 검색에서 골라 넣은 자료는 검색 결과의 제목을 그대로 쓴다.
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [term, setTerm] = useState("");
  const [message, setMessage] = useState("");

  const searchResources = useMutation({
    mutationFn: (value: string) =>
      searchKnowledgeResources(knowledgeType, value),
    onError: (e) => setMessage(failureText("자료 검색", e)),
  });
  const results = searchResources.data ?? null;

  // 수정은 유형을 바꾸지 않으므로 knowledge_type 을 빼고 보낸다(유형은 쿼리로 범위만 정한다).
  const save = useMutation({
    mutationFn: (row: GoldenRowInput) => {
      if (!target) return createGoldenQuery(row);
      const { knowledge_type: _type, ...fields } = row;
      return patchGoldenQuery(target.id, knowledgeType, fields);
    },
    onSuccess: onSaved,
    onError: (e) => setMessage(failureText("질의 저장", e)),
  });
  const busy = save.isPending;

  const set = (key: keyof Omit<GoldenDraft, "expected">) => (value: string) =>
    setDraft((prev) => ({ ...prev, [key]: value }));

  function search() {
    searchResources.mutate(term);
  }

  function addExpected(resource: ExpectedResource) {
    setPicked((prev) => ({ ...prev, [resource.id]: resource.title }));
    setDraft((prev) =>
      prev.expected.includes(resource.id)
        ? prev
        : { ...prev, expected: [...prev.expected, resource.id] },
    );
  }

  function titleSource(id: string): ResourceTitles {
    return id in picked ? { titles: picked, status: "ready" } : titles;
  }

  function removeExpected(id: string) {
    setDraft((prev) => ({
      ...prev,
      expected: prev.expected.filter((item) => item !== id),
    }));
  }

  function submit() {
    if (busy) return;
    const parsed = toGoldenRow(knowledgeType, draft);
    if (!parsed.ok) {
      setMessage(parsed.message);
      return;
    }
    setMessage("");
    save.mutate(parsed.row);
  }

  return (
    <Dialog
      open
      disablePointerDismissal
      onOpenChange={(open, eventDetails) => {
        if (open) return;
        // 저장 중에 닫으면 저장 결과를 받을 곳이 사라진다. 저장 중에는 모든 닫기를 막는다.
        if (busy) {
          eventDetails.cancel();
          return;
        }
        onClose();
      }}
    >
      <DialogContentBox className="sm:max-w-[44rem]">
        <DialogHeader>
          <DialogTitle>{target ? "질의 편집" : "질의 추가"}</DialogTitle>
          <DialogDescription>
            학생이 입력하는 값과 같은 칸입니다. 기대 자료는 이 질의에 나와야 할
            지식 항목입니다.
          </DialogDescription>
        </DialogHeader>
        <div className="flex max-h-[50vh] flex-col gap-4 overflow-y-auto">
          <div className="grid grid-cols-3 gap-3">
            <Field label="학년">
              <TextInput
                value={draft.grade}
                onChange={set("grade")}
                placeholder="고2"
              />
            </Field>
            <Field label="과목">
              <TextInput value={draft.subject} onChange={set("subject")} />
            </Field>
            <Field label="진로">
              <TextInput value={draft.career} onChange={set("career")} />
            </Field>
          </div>
          <Field label="주제">
            <TextInput
              value={draft.selectedTopic}
              onChange={set("selectedTopic")}
            />
          </Field>
          <Field label="수행평가 안내문">
            <Textarea
              value={draft.assessmentInfo}
              onChange={set("assessmentInfo")}
            />
          </Field>
          <Field label="메모">
            <TextInput value={draft.note} onChange={set("note")} />
          </Field>

          <div>
            <div className="mb-1 text-xs font-medium text-muted-foreground">
              기대 자료
            </div>
            {titles.status === "error" && (
              <p role="alert" className="mb-1 text-sm text-destructive">
                {TITLES_ERROR}
              </p>
            )}
            <ul className="mb-2 space-y-1">
              {draft.expected.map((id) => (
                <li
                  key={id}
                  className="flex items-center justify-between border border-border px-3 py-2 text-sm"
                >
                  <ResourceTitle id={id} source={titleSource(id)} />
                  <ActionButton
                    variant="light"
                    onClick={() => removeExpected(id)}
                  >
                    빼기
                  </ActionButton>
                </li>
              ))}
            </ul>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                search();
              }}
            >
              <TextInput
                value={term}
                onChange={setTerm}
                placeholder="자료 제목 검색"
              />
              <ActionButton
                type="submit"
                variant="light"
                disabled={searchResources.isPending}
              >
                검색
              </ActionButton>
            </form>
            {results && (
              <ScrollArea className="mt-2 max-h-[14rem]">
                {results.length === 0 ? (
                  <div className="py-4 text-center text-sm text-muted-foreground">
                    검색 결과가 없습니다.
                  </div>
                ) : (
                  <ul className="space-y-1">
                    {results.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between px-3 py-1 text-sm"
                      >
                        <span className="min-w-0 break-words">
                          {item.title}
                        </span>
                        <ActionButton
                          variant="light"
                          onClick={() => addExpected(item)}
                        >
                          추가
                        </ActionButton>
                      </li>
                    ))}
                  </ul>
                )}
              </ScrollArea>
            )}
          </div>
        </div>

        {message && (
          <div
            role="alert"
            className="break-words text-sm font-medium text-destructive"
          >
            {message}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <ActionButton variant="light" onClick={onClose} disabled={busy}>
            취소
          </ActionButton>
          <ActionButton onClick={submit} disabled={busy}>
            저장
          </ActionButton>
        </div>
      </DialogContentBox>
    </Dialog>
  );
}
