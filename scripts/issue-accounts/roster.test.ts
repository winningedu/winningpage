import { describe, expect, test } from "vitest";
import { readRoster } from "./roster.js";
import { DATE_HEADERS, HEADERS, rosterFile } from "./roster.testkit.js";

const base = {
  No: 1,
  이름: "가학생",
  학생전화: "010-0000-1001",
  학부모성함: "가부모",
  학부모전화: "010-0000-2001",
  학년: "고1",
  그룹: "알파",
};
const period = { start: "2027-01-04", end: "2027-12-31" };

describe("readRoster", () => {
  test("줄바꿈과 괄호가 섞인 머리글을 앞부분으로 찾는다", () => {
    const [row] = readRoster(
      rosterFile([{ ...base, 담당멘토: "나멘토" }]),
      period,
    );

    expect(row).toMatchObject({
      no: "1",
      student: { name: "가학생", phone: "010-0000-1001" },
      parent: { name: "가부모", phone: "010-0000-2001" },
      grade: "고1",
      group: "알파",
      mentor: "나멘토",
      startDate: "2027-01-04",
      endDate: "2027-12-31",
      problems: [],
    });
  });

  test("필요한 머리글이 없으면 그 이름을 알리고 멈춘다", () => {
    const headers = HEADERS.filter((h) => h !== "그룹");

    expect(() => readRoster(rosterFile([base], headers), period)).toThrow(
      "HEADER_MISSING 그룹",
    );
  });

  test("날짜는 엑셀 날짜 수와 글자를 달력 날짜 그대로 읽는다", () => {
    const [row] = readRoster(
      rosterFile(
        [
          {
            ...base,
            생년월일: 40000,
            이용시작일: "2027. 1. 4.",
            이용종료일: 46752,
          },
        ],
        [...HEADERS, ...DATE_HEADERS],
      ),
      {},
    );

    expect(row?.student.birthDate).toBe("2009-07-06");
    expect(row?.startDate).toBe("2027-01-04");
    expect(row?.endDate).toBe("2027-12-31");
  });

  test("날짜 머리글이 있으면 빈 칸을 명령 값으로 채우지 않는다", () => {
    const [row] = readRoster(
      rosterFile([base], [...HEADERS, ...DATE_HEADERS]),
      period,
    );

    expect(row?.problems).toEqual([
      { column: "이용 시작일", code: "MISSING" },
      { column: "이용 종료일", code: "MISSING" },
    ]);
  });

  test("시작일과 종료일이 어디에도 없으면 빈 필수 값이다", () => {
    const [row] = readRoster(rosterFile([base]), {});

    expect(row?.problems.map((p) => p.column)).toEqual([
      "이용 시작일",
      "이용 종료일",
    ]);
  });

  test("없는 날짜, 뒤집힌 기간, 모르는 학년, 빈 값은 문제로 남긴다", () => {
    const rows = readRoster(
      rosterFile([
        { ...base, 생년월일: "2009-02-30", 학년: "대1" },
        { ...base, No: 2, 이름: "", 학년: "", 그룹: "" },
      ]),
      { start: "2027-02-01", end: "2027-01-01" },
    );

    expect(rows[0]?.problems).toEqual([
      { column: "생년월일", code: "BAD_FORMAT" },
      { column: "학년", code: "BAD_FORMAT" },
      { column: "이용 종료일", code: "BAD_FORMAT" },
    ]);
    expect(rows[1]?.problems.slice(0, 3)).toEqual([
      { column: "이름", code: "MISSING" },
      { column: "학년", code: "MISSING" },
      { column: "그룹", code: "MISSING" },
    ]);
  });

  test("앞의 0 이 빠진 휴대폰 번호를 되살린다", () => {
    const [row] = readRoster(
      rosterFile([
        { ...base, 학생전화: 1000001001, 학부모전화: "10-0000-2001" },
      ]),
      period,
    );

    expect(row?.student.phone).toBe("01000001001");
    expect(row?.parent?.phone).toBe("01000002001");
  });

  test("학부모 성함이 비면 학생 이름에 학부모를 붙이고, 번호와 성함이 다 비면 학부모가 없다", () => {
    const rows = readRoster(
      rosterFile([
        { ...base, 학부모성함: "" },
        { ...base, No: 2, 학부모성함: "", 학부모전화: "" },
      ]),
      period,
    );

    expect(rows[0]?.parent?.name).toBe("가학생 학부모");
    expect(rows[1]?.parent).toBeNull();
  });

  const shared = { ...base, 학부모성함: "" };
  const parentNames = (rows: Parameters<typeof rosterFile>[0]) =>
    readRoster(rosterFile(rows), period).map((r) => [
      r.parent?.name,
      r.parentNameFilled,
    ]);

  test("번호가 같고 성함이 모두 비면 No 가 가장 앞선 자녀 이름의 한 학부모다", () => {
    expect(
      parentNames([
        { ...shared, No: 10, 이름: "나학생" },
        { ...shared, No: 9, 학부모전화: "01000002001" },
      ]),
    ).toEqual([
      ["가학생 학부모", true],
      ["가학생 학부모", true],
    ]);
  });

  test("번호가 같은 줄 가운데 적힌 성함이 하나면 빈 줄에 그 성함을 쓴다", () => {
    expect(parentNames([shared, { ...base, No: 2, 이름: "나학생" }])).toEqual([
      ["가부모", true],
      ["가부모", false],
    ]);
  });

  test("번호 하나에 적힌 성함이 둘이면 고치지 않는다", () => {
    expect(
      parentNames([
        base,
        { ...base, No: 2, 학부모성함: "다부모" },
        { ...shared, No: 3, 이름: "다학생" },
      ]),
    ).toEqual([
      ["가부모", false],
      ["다부모", false],
      ["다학생 학부모", true],
    ]);
  });

  test("두 번째 학부모는 읽지 않고 있다는 것만 남긴다", () => {
    const [row] = readRoster(
      rosterFile([
        { ...base, 학부모2성함: "다부모", 학부모2전화: "010-0000-3001" },
      ]),
      period,
    );

    expect(row?.hasSecondParent).toBe(true);
    expect(JSON.stringify(row)).not.toContain("다부모");
  });

  test("학부모2를 쓰라고 하면 학부모2 전화가 있는 줄만 학부모2가 학부모다", () => {
    const rows = readRoster(
      rosterFile([
        { ...base, 학부모2성함: "다부모", 학부모2전화: "010-0000-3001" },
        { ...base, No: 2 },
        { ...base, No: 3, 학부모2성함: "번호없음" },
        { ...base, No: 4, 학부모2성함: "다부모", 학부모2전화: "010-0000-3001" },
      ]),
      period,
      { secondParent: true },
    );

    const first = readRoster(rosterFile([base]), period)[0]?.parent;
    expect(rows.map((r) => r.parent)).toEqual([
      { name: "다부모", phone: "010-0000-3001" },
      first,
      first,
      { name: "다부모", phone: "010-0000-3001" },
    ]);
    expect(rows.map((r) => r.usesSecondParent)).toEqual([
      true,
      false,
      false,
      true,
    ]);
  });

  test("No 가 비었거나 겹치면 시트의 행 번호만 알리고 멈춘다", () => {
    expect(() =>
      readRoster(rosterFile([base, { ...base, No: "가학생" }]), period),
    ).toThrow("BAD_NO 행 3");
    expect(() => readRoster(rosterFile([base, base]), period)).toThrow(
      "DUPLICATE_NO 행 3",
    );
  });
});
