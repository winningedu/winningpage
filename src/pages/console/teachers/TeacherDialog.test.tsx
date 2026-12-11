// 선생님 창 공통 틀. 이름이 들어간 긴 제목이 창 밖으로 넘치지 않는다.

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import TeacherDialog from "@/pages/console/teachers/TeacherDialog";

const LONG = "k".repeat(200);

describe("TeacherDialog", () => {
  it("끊을 곳 없는 긴 제목도 줄바꿈되도록 break-words 를 단다", () => {
    render(
      <TeacherDialog title={LONG} onClose={vi.fn()}>
        <p>본문</p>
      </TeacherDialog>,
    );

    expect(screen.getByText(LONG).className).toContain("break-words");
  });
});
