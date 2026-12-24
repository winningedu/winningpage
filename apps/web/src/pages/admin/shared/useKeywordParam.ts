import { cutKeyword } from "@winning/shared/common/keyword.js";
import { useState } from "react";
import { useNavigationType, useSearchParams } from "react-router";

/**
 * 치는 입력칸의 값을 상태로 쥔다. 주소는 늦게 확정되므로 주소 값을 그대로 쓰면 한글 조합이 끊긴다.
 * 우리가 쓴 이동(REPLACE)이 아닌 이동(PUSH, POP)으로 주소 값이 바뀔 때만 상태를 주소에 맞춘다.
 */
export function useTypedKeyword(
  urlValue: string,
): [string, (next: string) => void] {
  const navigationType = useNavigationType();
  const [typed, setTyped] = useState(urlValue);
  const [seenUrlValue, setSeenUrlValue] = useState(urlValue);
  if (urlValue !== seenUrlValue) {
    setSeenUrlValue(urlValue);
    if (navigationType !== "REPLACE") setTyped(urlValue);
  }
  return [typed, setTyped];
}

// 목록 검색어를 주소의 q 에 둔다. 새로고침과 뒤로가기에서 살아야 하고, 입력마다 히스토리가 쌓이면 안 돼 replace 로 쓴다.
// 입력칸은 상태를 읽고 주소가 따라간다. 다른 곳에서 q 를 replace 로 바꾸면 입력칸이 따라가지 않으므로 setKeyword 를 쓴다.
export function useKeywordParam(): [string, (next: string) => void] {
  const [searchParams, setSearchParams] = useSearchParams();
  const [keyword, setTyped] = useTypedKeyword(searchParams.get("q") ?? "");
  function setKeyword(next: string) {
    setTyped(next);
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        // 상태를 자르면 한글 조합이 끊기므로 주소 값만 자른다.
        if (next) params.set("q", cutKeyword(next));
        else params.delete("q");
        // 표가 쪽 번호를 줄이지 않아, 남기면 결과가 있어도 빈 표가 보인다.
        params.delete("page");
        return params;
      },
      { replace: true },
    );
  }
  return [keyword, setKeyword];
}
