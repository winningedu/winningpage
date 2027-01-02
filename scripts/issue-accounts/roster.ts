// 명단 엑셀 읽기. 날짜는 달력 날짜 그대로이고 시간대 변환이 없다.

import { designationGradeSchema } from "@winning/shared/premium/designation.js";
import * as XLSX from "xlsx";
import { CliError } from "./errors.js";

interface Problem {
  column: string;
  code: "MISSING" | "BAD_FORMAT";
}

export interface RosterRow {
  /** 명단의 No. 화면에는 이 번호만 찍는다. */
  no: string;
  student: {
    name: string;
    phone: string | null;
    schoolName: string | null;
    birthDate: string | null;
  };
  parent: { name: string; phone: string | null } | null;
  /** 명단의 학부모 성함이 비어 있어 채운 줄. */
  parentNameFilled: boolean;
  grade: string | null;
  group: string;
  mentor: string;
  startDate: string | null;
  endDate: string | null;
  hasSecondParent: boolean;
  /** 학부모2가 이 학생의 학부모다. 전화가 없으면 첫 학부모를 쓴다. */
  usesSecondParent: boolean;
  badServiceType: boolean;
  /** 확인 플래그로 넘길 수 없고 명단을 고쳐야 하는 값. */
  problems: Problem[];
  /** 빈 칸이 있는 열. 알려 주기만 한다. */
  blanks: string[];
}

/** 명령의 --start, --end. 명단에 그 머리글이 없을 때만 쓴다. */
export interface Period {
  start?: string | undefined;
  end?: string | undefined;
}

const SHEET = "회원명단";

const COLUMNS = {
  no: "No",
  name: "이름",
  phone: "학생전화",
  school: "학교",
  birth: "생년월일",
  serviceType: "S/A 구분",
  parentName: "학부모 성함",
  parentPhone: "학부모전화",
  secondName: "학부모2 성함",
  secondPhone: "학부모2 전화",
  grade: "학년",
  mentor: "담당멘토",
  group: "그룹",
  start: "이용 시작일",
  end: "이용 종료일",
} as const;

type Column = keyof typeof COLUMNS;

const REQUIRED: Column[] = [
  "no",
  "name",
  "phone",
  "parentName",
  "parentPhone",
  "grade",
  "group",
];

const BLANK_REPORT: Column[] = [
  "name",
  "phone",
  "parentPhone",
  "grade",
  "group",
  "start",
  "end",
];

const compact = (value: unknown) => String(value ?? "").replace(/\s/g, "");

function findColumns(header: unknown[]): Partial<Record<Column, number>> {
  const cells = header.map(compact);
  const found: Partial<Record<Column, number>> = {};
  for (const [column, title] of Object.entries(COLUMNS)) {
    const index = cells.findIndex((cell) => cell.startsWith(compact(title)));
    if (index >= 0) found[column as Column] = index;
  }
  const missing = REQUIRED.filter((column) => found[column] === undefined);
  if (missing.length > 0) {
    const titles = missing.map((column) => COLUMNS[column]).join(", ");
    throw new CliError(`HEADER_MISSING ${titles}`);
  }
  return found;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** 빈 칸은 null, 날짜로 읽지 못하면 undefined. */
export function calendarDate(
  value: unknown,
  date1904 = false,
): string | null | undefined {
  if (compact(value) === "") return null;
  let parts: number[];
  if (typeof value === "number") {
    const parsed = XLSX.SSF.parse_date_code(value, { date1904 });
    if (!parsed) return undefined;
    parts = [parsed.y, parsed.m, parsed.d];
  } else {
    const match = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?$/.exec(
      compact(value),
    );
    if (!match) return undefined;
    parts = [Number(match[1]), Number(match[2]), Number(match[3])];
  }
  const [y = 0, m = 0, d = 0] = parts;
  // 달력에 있는 날짜인지만 본다.
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    return undefined;
  }
  return `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
}

/** 숫자 칸으로 저장돼 앞의 0 이 빠진 번호를 되살린다. 그 밖은 적힌 그대로 판정에 넘긴다. */
function phoneText(value: unknown): string | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const digits = text.replace(/[\s-]/g, "");
  return /^1[016789]\d{7,8}$/.test(digits) ? `0${digits}` : text;
}

function readRow(
  cell: (column: Column) => unknown,
  has: (column: Column) => boolean,
  no: string,
  period: Period,
  date1904: boolean,
  secondParent: boolean,
): RosterRow {
  const text = (column: Column) => String(cell(column) ?? "").trim();
  const problems: Problem[] = [];
  const problem = (column: Column, code: Problem["code"]) =>
    problems.push({ column: COLUMNS[column], code });
  const date = (column: Column, value: unknown) => {
    const result = calendarDate(value, date1904);
    if (result === undefined) problem(column, "BAD_FORMAT");
    return result ?? null;
  };

  const name = text("name");
  if (!name) problem("name", "MISSING");
  const birthDate = date("birth", cell("birth"));

  const gradeText = compact(cell("grade"));
  const grade =
    designationGradeSchema.options.find((g) => compact(g) === gradeText) ??
    null;
  if (!grade) problem("grade", gradeText ? "BAD_FORMAT" : "MISSING");
  const group = text("group");
  if (!group) problem("group", "MISSING");

  const term = (column: "start" | "end") => {
    const value = has(column) ? cell(column) : period[column];
    if (compact(value) === "") {
      problem(column, "MISSING");
      return null;
    }
    return date(column, value);
  };
  const startDate = term("start");
  const endDate = term("end");
  if (startDate && endDate && endDate < startDate) {
    problem("end", "BAD_FORMAT");
  }

  const usesSecondParent = secondParent && compact(cell("secondPhone")) !== "";
  const parentName = text(usesSecondParent ? "secondName" : "parentName");
  const parentPhone = phoneText(
    cell(usesSecondParent ? "secondPhone" : "parentPhone"),
  );
  const filled = (column: Column) =>
    column === "start" || column === "end"
      ? has(column)
        ? compact(cell(column)) !== ""
        : Boolean(period[column])
      : compact(cell(column)) !== "";

  return {
    no,
    student: {
      name,
      phone: phoneText(cell("phone")),
      schoolName: text("school") || null,
      birthDate,
    },
    parent:
      parentName || parentPhone
        ? { name: parentName, phone: parentPhone }
        : null,
    parentNameFilled: false,
    grade,
    group,
    mentor: text("mentor"),
    startDate,
    endDate,
    hasSecondParent: Boolean(text("secondName") || text("secondPhone")),
    usesSecondParent,
    badServiceType:
      has("serviceType") && !["S", "A"].includes(compact(cell("serviceType"))),
    problems,
    blanks: BLANK_REPORT.filter((column) => !filled(column)).map(
      (column) => COLUMNS[column],
    ),
  };
}

/**
 * 빈 학부모 성함을 채운다. 번호가 같은 줄에 적힌 성함이 하나면 그 성함, 하나도 없으면 No 가 가장 앞선 자녀 이름에 학부모를 붙인다.
 * 적힌 성함이 둘 이상이면 자녀마다 따로 채워 판정이 번호 겹침으로 남긴다.
 */
function fillParentNames(rows: RosterRow[]) {
  const digits = (row: RosterRow) =>
    row.parent?.phone?.replace(/[^0-9]/g, "") || null;
  const ordered = [...rows].sort((a, b) => Number(a.no) - Number(b.no));
  for (const row of rows) {
    if (!row.parent || row.parent.name) continue;
    const phone = digits(row);
    const family = phone ? ordered.filter((r) => digits(r) === phone) : [row];
    const [written, second] = new Set(
      family.flatMap((r) =>
        r.parent?.name && !r.parentNameFilled ? [r.parent.name] : [],
      ),
    );
    const child = written || second ? row : (family[0] ?? row);
    row.parent.name =
      written && !second ? written : `${child.student.name} 학부모`;
    row.parentNameFilled = true;
  }
}

export function readRoster(
  file: Buffer,
  period: Period,
  { secondParent = false } = {},
): RosterRow[] {
  const book = XLSX.read(file, { type: "buffer" });
  const sheet = book.Sheets[SHEET];
  if (!sheet) throw new CliError(`SHEET_MISSING ${SHEET}`);
  const [header = [], ...lines] = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: true,
    defval: "",
    blankrows: true,
  });
  const columns = findColumns(header);
  const has = (column: Column) => columns[column] !== undefined;
  const date1904 = Boolean(book.Workbook?.WBProps?.date1904);

  const rows: RosterRow[] = [];
  const seen = new Set<string>();
  const badNo: number[] = [];
  const duplicate: number[] = [];
  lines.forEach((line, index) => {
    const cell = (column: Column) => line[columns[column] ?? -1] ?? "";
    // 번호만 미리 적힌 빈 줄은 건너뛴다.
    const used = (Object.keys(columns) as Column[]).some(
      (column) => column !== "no" && compact(cell(column)) !== "",
    );
    if (!used) return;
    const sheetRow = index + 2;
    const no = compact(cell("no"));
    // 숫자가 아닌 값은 이름이나 번호일 수 있어 그대로 찍지 않는다.
    if (!/^\d+$/.test(no)) badNo.push(sheetRow);
    else if (seen.has(no)) duplicate.push(sheetRow);
    else {
      seen.add(no);
      rows.push(readRow(cell, has, no, period, date1904, secondParent));
    }
  });
  if (badNo.length > 0) throw new CliError(`BAD_NO 행 ${badNo.join(", ")}`);
  if (duplicate.length > 0) {
    throw new CliError(`DUPLICATE_NO 행 ${duplicate.join(", ")}`);
  }
  fillParentNames(rows);
  return rows;
}
