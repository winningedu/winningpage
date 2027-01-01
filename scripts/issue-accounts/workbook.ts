// 발급 엑셀. 모든 칸은 글자이고 파일은 주인만 읽는다. 만든 실행만 같은 파일을 다시 쓴다.

import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import * as XLSX from "xlsx";
import { CliError } from "./errors.js";

export interface IssueLine {
  no: string;
  role: "학생" | "학부모" | "";
  name: string;
  loginId: string;
  tempPassword: string;
  expiresOn: string;
  note: string;
}

const HEADER: [keyof IssueLine, string][] = [
  ["no", "No"],
  ["role", "구분"],
  ["name", "이름"],
  ["loginId", "아이디"],
  ["tempPassword", "임시 비밀번호"],
  ["expiresOn", "만료일"],
  ["note", "안내"],
];

/** git 작업 폴더 밖이어야 한다. 없으면 만든다. */
export function outputFolder(path: string): string {
  const target = resolve(path);
  let existing = target;
  while (!existsSync(existing)) existing = dirname(existing);
  for (let dir = realpathSync(existing); ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) throw new CliError("OUT_IN_GIT_TREE");
    if (dir === dirname(dir)) break;
  }
  mkdirSync(target, { recursive: true, mode: 0o700 });
  return target;
}

function toBuffer(lines: IssueLine[]): Buffer {
  const rows = [
    HEADER.map(([, title]) => title),
    ...lines.map((line) => HEADER.map(([key]) => line[key])),
  ];
  // 값이 = + - @ 로 시작해도 수식이 아니라 글자 칸이다.
  const sheet = XLSX.utils.aoa_to_sheet(
    rows.map((row) => row.map((v) => ({ t: "s", v, z: "@" }))),
  );
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, "발급 계정");
  return XLSX.write(book, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

const writeNew = (path: string, data: Buffer) =>
  writeFileSync(path, data, { flag: "wx", mode: 0o600 });

/** 파일을 만들기 전에 시작 기록이 이름을 적을 수 있게 따로 정한다. */
export function issueFileName(): string {
  const time = new Date().toISOString().replace(/[-:.]/g, "");
  return `issued-${time}-${randomBytes(3).toString("hex")}.xlsx`;
}

export function createIssueFile(
  folder: string,
  lines: IssueLine[],
  name = issueFileName(),
) {
  const path = join(folder, name);
  writeNew(path, toBuffer(lines));
  return {
    path,
    /** 쓰다가 멈춰도 앞 내용이 남도록 새 파일을 쓰고 이름을 바꾼다. */
    write(next: IssueLine[]) {
      const temp = `${path}.tmp`;
      writeFileSync(temp, toBuffer(next), { mode: 0o600 });
      renameSync(temp, path);
    },
  };
}
