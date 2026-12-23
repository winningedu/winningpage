// 제출 뒤 본문 "전체 복사" 공용 동작. 자기평가, 심화탐구, 수행평가가 같은 문구와 동작을 쓴다.

export interface CopyToast {
  success: (message: string) => unknown;
  error: (message: string) => unknown;
}

const COPIED = "복사했어요";
const COPY_FAILED = "복사하지 못했어요. 직접 선택해서 복사해 주세요.";

/** 글을 클립보드에 넣고 토스트로 알린다. 성공 여부를 돌려준다. */
export async function copyTextWithToast(
  text: string,
  toast: CopyToast,
): Promise<boolean> {
  if (text.trim() === "") {
    toast.error(COPY_FAILED);
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast.success(COPIED);
    return true;
  } catch {
    toast.error(COPY_FAILED);
    return false;
  }
}

// Clipboard API 는 secure context(HTTPS/localhost) 에서만 쓸 수 있다. 로컬
// http dev 서버와 구형 webview 등에서는 document.execCommand('copy') 폴백으로
// 넘어간다. 둘 다 실패해도 예외를 던지지 않고 false 만 돌려준다, 버튼이
// 사라지거나 화면이 깨지는 대신, 호출부가 복사 성공 피드백만 건너뛴다.
export async function copyToClipboard(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 폴백으로 이어간다.
    }
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/** 화면 요소의 보이는 글. jsdom 처럼 innerText 가 없는 환경에서는 textContent 로 읽는다. */
export function elementPlainText(el: HTMLElement | null): string {
  if (!el) return "";
  return el.innerText ?? el.textContent ?? "";
}
