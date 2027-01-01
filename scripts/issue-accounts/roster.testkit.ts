// 시험에서 쓰는 지어낸 명단. 머리글은 실제 양식처럼 줄바꿈과 괄호가 섞여 있다.

import * as XLSX from "xlsx";

export const HEADERS = [
  "No",
  "이름",
  "학생전화",
  "학교",
  "생년월일",
  "S/A 구분",
  "학부모 성함",
  "학부모전화",
  "학부모2 성함",
  "학부모2 전화",
  "학년\n(2027.3 기준)",
  "학생 이메일",
  "담당멘토",
  "그룹",
];

export const DATE_HEADERS = ["이용 시작일\n(YYYY-MM-DD)", "이용 종료일"];

export type Cells = Record<string, string | number>;

/** 이름 칸은 머리글의 앞부분으로 적는다. */
export function rosterFile(rows: Cells[], headers: string[] = HEADERS): Buffer {
  const keys = headers.map((h) => h.replace(/\s/g, ""));
  const cells = rows.map((row) =>
    keys.map((key) => {
      const name = Object.keys(row).find((n) => key.startsWith(n));
      return name === undefined ? "" : row[name];
    }),
  );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    book,
    XLSX.utils.aoa_to_sheet([headers, ...cells]),
    "회원명단",
  );
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
