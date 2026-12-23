// @vitest-environment jsdom
// 목차의 현재 위치 고르기와 제목 거르기. jsdom 은 배치가 없어 위치는 숫자로 넘기고, 제목은 만든 DOM 으로 본다.

import { describe, expect, it } from "vitest";
import {
  pickActiveIndex,
  scanHeadings,
} from "@/pages/console/coaching/useReportContents";

describe("pickActiveIndex", () => {
  const base = { scrollerTop: 100, scrollerBottom: 700, line: 96 };

  it("맨 위에서 열면 첫 항목이 현재 위치다", () => {
    expect(
      pickActiveIndex({
        ...base,
        tops: [160, 400, 900, 1500],
        atBottom: false,
      }),
    ).toBe(0);
  });

  it("첫 제목이 줄 아래에 있어도 첫 항목이 현재 위치다", () => {
    expect(
      pickActiveIndex({ ...base, tops: [500, 900], atBottom: false }),
    ).toBe(0);
  });

  it("줄을 지난 제목 가운데 마지막이 현재 위치다", () => {
    expect(
      pickActiveIndex({
        ...base,
        tops: [-300, 40, 190, 600],
        atBottom: false,
      }),
    ).toBe(2);
  });

  it("위치가 차례대로가 아니어도 줄을 지난 항목 가운데 번호가 가장 큰 것이 현재 위치다", () => {
    expect(
      pickActiveIndex({
        ...base,
        tops: [-300, 500, 40, 900, 80],
        atBottom: false,
      }),
    ).toBe(4);
  });

  it("끝까지 내렸으면 보이는 마지막 제목이 이긴다", () => {
    expect(
      pickActiveIndex({
        ...base,
        tops: [-300, 40, 400, 650, 900],
        atBottom: true,
      }),
    ).toBe(3);
  });
});

describe("scanHeadings", () => {
  const texts = (html: string) => {
    const body = document.createElement("div");
    body.innerHTML = html;
    return scanHeadings(body).map((h) => h.text);
  };

  it("본문 안 h2 와 h3 만 차례대로 올리고 h1 과 h4 는 뺀다", () => {
    expect(
      texts("<h1>리포트 제목</h1><h2>가</h2><h3>나</h3><h4>다</h4><h2>라</h2>"),
    ).toEqual(["가", "나", "라"]);
  });

  it("표지와 문서가 직접 적은 목차 안의 제목은 뺀다", () => {
    expect(
      texts(
        `<section aria-label="자기평가 리포트 표지"><h2>표지 제목</h2></section>
         <nav aria-label="목차"><h2>차례 머리</h2></nav>
         <h2>본문 가</h2><h2>본문 나</h2>`,
      ),
    ).toEqual(["본문 가", "본문 나"]);
  });

  it("글자가 같은 제목은 처음 것만 남긴다", () => {
    expect(
      texts("<h2>같은 제목</h2><h2>다른 제목</h2><h2>같은 제목</h2>"),
    ).toEqual(["같은 제목", "다른 제목"]);
  });

  it("목차라는 제목과 서른 글자가 넘는 문장은 뺀다", () => {
    expect(
      texts(
        `<h2>목차</h2><h2>${"가".repeat(31)}</h2><h2>${"나".repeat(30)}</h2><h3>보임</h3>`,
      ),
    ).toEqual(["나".repeat(30), "보임"]);
  });

  it("숨긴 제목은 뺀다", () => {
    expect(
      texts(
        '<h2 hidden>숨김</h2><div aria-hidden="true"><h2>가림</h2></div><h2>보임</h2>',
      ),
    ).toEqual(["보임"]);
  });
});

describe("scanHeadings 문서가 직접 적은 목차", () => {
  const page = (name: string) =>
    `<section><p class="text-sm text-ink-sub"><span>01</span><span>${name}</span></p><h2>${name}을 이렇게 읽을 수 있는 긴 문장 제목입니다 정말로</h2><h3>우선순위1</h3></section>`;
  const toc = (names: string[]) =>
    `<nav aria-label="목차"><h2>목차</h2><ol>${names
      .map((n, i) => `<li><span>0${i + 1}</span><span>${n}</span></li>`)
      .join("")}</ol></nav>`;
  const scan = (html: string) => {
    const body = document.createElement("div");
    body.innerHTML = html;
    return { body, found: scanHeadings(body) };
  };

  it("목차 항목 이름으로 목차를 만들고 목표는 목차 밖에서 이름이 같은 첫 잎 요소다", () => {
    const { body, found } = scan(
      `${toc(["진단 요약", "목표 진단"])}${page("진단 요약")}${page("목표 진단")}`,
    );
    expect(found.map((h) => h.text)).toEqual(["진단 요약", "목표 진단"]);
    const headers = body.querySelectorAll("p.text-sm span:last-child");
    expect(found.map((h) => h.el)).toEqual([headers[0], headers[1]]);
    expect(body.querySelector("nav")?.contains(found[0]?.el ?? null)).toBe(
      false,
    );
  });

  it("앞 항목의 목표보다 앞에 있는 같은 이름(요약 쪽 카드 제목)은 목표로 잡지 않는다", () => {
    const decoy = '<div class="font-heading">목표 진단</div>';
    const { body, found } = scan(
      `${toc(["진단 요약", "성적 진단", "목표 진단"])}<section><p><span>진단 요약</span></p>${decoy}</section>${page("성적 진단")}${page("목표 진단")}`,
    );
    expect(found.map((h) => h.text)).toEqual([
      "진단 요약",
      "성적 진단",
      "목표 진단",
    ]);
    const header = body.querySelectorAll("p.text-sm span:last-child")[1];
    expect(found[2]?.el).toBe(header);
    expect(found[2]?.el.className).not.toContain("font-heading");
  });

  it("목표를 찾지 못한 항목은 건너뛴다", () => {
    const { found } = scan(
      `${toc(["진단 요약", "없는 쪽", "목표 진단"])}${page("진단 요약")}${page("목표 진단")}`,
    );
    expect(found.map((h) => h.text)).toEqual(["진단 요약", "목표 진단"]);
  });

  it("목차 항목에 같은 이름이 겹치면 처음 것만 남긴다", () => {
    const { found } = scan(
      `${toc(["진단 요약", "진단 요약"])}${page("진단 요약")}`,
    );
    expect(found.map((h) => h.text)).toEqual(["진단 요약"]);
  });

  it("목차 블록이 없으면 제목을 훑는 기존 방식 그대로다", () => {
    const { found } = scan("<h2>가</h2><h3>나</h3>");
    expect(found.map((h) => h.text)).toEqual(["가", "나"]);
  });
});
