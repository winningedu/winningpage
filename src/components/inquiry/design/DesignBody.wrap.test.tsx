import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import DesignBody from "@/components/inquiry/design/DesignBody";
import { makeDesign } from "@/components/inquiry/design/designFixture";
import type { TopicView } from "@/lib/inquiry/types";

const LONG =
  "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

describe("DesignBody 긴 AI 문구", () => {
  it("검증 가능성 문구가 break-words 안에 있다", () => {
    render(
      <DesignBody
        design={makeDesign({ verifiability: LONG })}
        topic={{ id: "t" } as TopicView}
      />,
    );

    expect(screen.getByText(LONG).closest(".break-words")).not.toBeNull();
  });

  it("체크리스트 문구 칸이 줄어들 수 있다", () => {
    const base = makeDesign();
    const first = base.checklist[0];
    if (!first) throw new Error("fixture checklist is empty");
    render(
      <DesignBody
        design={{ ...base, checklist: [{ ...first, text: LONG }] }}
        topic={{ id: "t" } as TopicView}
      />,
    );

    expect(screen.getByText(LONG).parentElement).toHaveClass("min-w-0");
  });
});
