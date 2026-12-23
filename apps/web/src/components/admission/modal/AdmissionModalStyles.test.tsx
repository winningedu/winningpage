import { render } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import AdmissionModalStyles from "@/components/admission/modal/AdmissionModalStyles";

// jsdom 은 CSS 를 계산하지 않으므로 규칙 문자열이 있는지만 본다. 긴 대학명과 제목이
// 시트 폭을 넘지 않는지는 브라우저에서 확인한다.
describe("AdmissionModalStyles 줄바꿈", () => {
  test("시트 제목과 머리의 대학명이 끊을 곳 없는 긴 글에도 줄바꿈된다", () => {
    const { container } = render(<AdmissionModalStyles />);
    const css = container.querySelector("style")?.textContent ?? "";
    expect(css).toMatch(
      /\.admission-modal-sheet-title \{[^}]*overflow-wrap: anywhere;/,
    );
    expect(css).toContain(
      ".admission-modal-sheet-head p { overflow-wrap: anywhere; }",
    );
  });
});
