import { useCallback, useRef, useState } from "react";
import { classifySaveFailure } from "@/components/growth/survey/surveySave";
import { diffAnswers } from "@/components/growth/survey/surveyState";
import type { SaveFailure, SaveState } from "@/components/growth/types";
import { useDebouncedAutosave } from "@/components/performance/step5/useDebouncedAutosave";
import { type SurveyAnswers, saveSurvey } from "@/lib/growth/api";

interface Options {
  /** 지금 화면의 답. 바뀌면 1.5초 디바운스 뒤 자동 저장한다. */
  answers: SurveyAnswers;
  /** 서버가 이미 가진 답. 이 값과 다른 키만 patch 로 보낸다(프리필 값은 첫 저장 때 함께 간다). */
  savedAnswers: SurveyAnswers;
  /** 진행 중 회차 id. 없으면 첫 저장이 회차를 만들고 응답의 id 를 이어서 쓴다. */
  reportId: string | undefined;
  enabled: boolean;
}

/**
 * 학생 조사 자동 저장. 저장은 한 줄로 직렬화하고, 실행 시점에 저장본과 지금 답을 비교하므로
 * 디바운스, 이동 전 저장, 언마운트 flush 가 겹쳐도 같은 patch 가 두 번 가지 않는다.
 * 409 REPORT_LOCKED 와 403 NO_ENTITLEMENT 는 failure 로 올리고 이후 저장을 멈춘다.
 */
export function useSurveyPersistence({
  answers,
  savedAnswers,
  reportId,
  enabled,
}: Options) {
  const [saveState, setSaveState] = useState<SaveState>({ phase: "idle" });
  const [failure, setFailure] = useState<SaveFailure | null>(null);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const savedRef = useRef(savedAnswers);
  const reportIdRef = useRef(reportId);
  // 잠금 또는 이용권 실패가 난 뒤에는 어떤 경로로도 더 보내지 않는다.
  const failureRef = useRef<SaveFailure | null>(null);
  // 마운트 때의 답 객체. 이 참조에서 벗어났으면 사용자가 편집한 것이다(프리필만으로는 같다).
  const initialAnswersRef = useRef(answers);
  const editedRef = useRef(false);
  if (answers !== initialAnswersRef.current) editedRef.current = true;
  const chainRef = useRef<Promise<unknown>>(Promise.resolve());

  const run = useCallback(async () => {
    if (failureRef.current !== null) return;
    const patch = diffAnswers(savedRef.current, answersRef.current);
    if (Object.keys(patch).length === 0) return;
    setSaveState({ phase: "saving" });
    const currentReportId = reportIdRef.current;
    const result = await saveSurvey(
      currentReportId === undefined
        ? { answers: patch }
        : { reportId: currentReportId, answers: patch },
    );
    if (result.kind !== "ok") {
      const kind = classifySaveFailure(result);
      if (kind === "failed") {
        setSaveState({ phase: "error" });
      } else {
        failureRef.current = kind;
        setFailure(kind);
        setSaveState({ phase: "idle" });
      }
      throw new Error(`survey-save-${kind}`);
    }
    reportIdRef.current = result.data.reportId;
    const next = { ...savedRef.current };
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete next[key];
      else next[key] = value;
    }
    savedRef.current = next;
    setSaveState({ phase: "saved", savedAt: Date.now() });
  }, []);

  /** 저장을 한 줄로 세운다. 이미 줄에 선 저장이 끝난 뒤 그 시점의 답으로 비교한다. */
  const persist = useCallback((): Promise<void> => {
    const next = chainRef.current.then(run);
    chainRef.current = next.catch(() => undefined);
    return next;
  }, [run]);

  const autosave = useDebouncedAutosave({
    value: answers,
    onSave: persist,
    enabled: enabled && failure === null,
  });

  /** 화면 이동 전 호출한다. 대기 중인 변경까지 저장하고 성공 여부를 돌려준다. */
  const saveNow = useCallback(async (): Promise<boolean> => {
    autosave.cancel();
    try {
      await persist();
      return true;
    } catch {
      return false;
    }
  }, [autosave, persist]);

  /** 화면을 떠날 때 호출한다. 편집한 적이 없으면 저장하지 않아 빈 회차를 만들지 않는다. */
  const leave = useCallback(async (): Promise<void> => {
    if (!editedRef.current) return;
    await persist();
  }, [persist]);

  return {
    saveState,
    leave,
    failure,
    persist,
    saveNow,
    retry: () => autosave.flush({ force: true }),
  };
}
