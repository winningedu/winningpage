// 글쓰기와 수정 입력의 sessionStorage 임시 저장(결정 21 글 쓰는 중 로그인 만료).
// 제출이 401 이면 화면이 저장하고 로그인으로 보낸다. 돌아오면 같은 회원일 때만 되살리고(공용 PC 대비, 검토 13 N10),
// 다른 회원이면 지운다. 등록이나 수정에 성공하면 지운다.

import type { QnaFormValues } from "@/pages/qna/types";

interface StoredDraft {
  userId: string;
  values: QnaFormValues;
}

const key = (screen: string) => `qna-draft:${screen}`;

export function saveDraft(
  screen: string,
  userId: string,
  values: QnaFormValues,
): void {
  const stored: StoredDraft = { userId, values };
  sessionStorage.setItem(key(screen), JSON.stringify(stored));
}

export function readDraft(
  screen: string,
  userId: string,
): QnaFormValues | null {
  const raw = sessionStorage.getItem(key(screen));
  if (raw === null) return null;
  try {
    const stored = JSON.parse(raw) as StoredDraft;
    if (stored.userId === userId) return stored.values;
  } catch {
    // 깨진 값은 아래에서 지운다.
  }
  clearDraft(screen);
  return null;
}

export function clearDraft(screen: string): void {
  sessionStorage.removeItem(key(screen));
}
