import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import * as XLSX from "xlsx";
import { createIssueFile, outputFolder } from "./workbook.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "issue-out-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const line = {
  no: "1",
  role: "학생" as const,
  name: "=1+1",
  loginId: "+wp",
  tempPassword: "-Ab2@x",
  expiresOn: "2027-01-18",
  note: "@새 계정",
};

const sheetOf = (path: string) => {
  const book = XLSX.read(readFileSync(path), { type: "buffer" });
  return book.Sheets[book.SheetNames[0] as string] as XLSX.WorkSheet;
};

describe("createIssueFile", () => {
  test("한 사람 한 줄이고 수식처럼 보이는 값도 글자 칸이다", () => {
    const file = createIssueFile(root, [line]);

    const sheet = sheetOf(file.path);
    expect(XLSX.utils.sheet_to_json(sheet, { header: 1 })).toEqual([
      ["No", "구분", "이름", "아이디", "임시 비밀번호", "만료일", "안내"],
      ["1", "학생", "=1+1", "+wp", "-Ab2@x", "2027-01-18", "@새 계정"],
    ]);
    for (const [address, cell] of Object.entries(sheet)) {
      if (address.startsWith("!")) continue;
      expect(cell.t, address).toBe("s");
      expect(cell.f, address).toBeUndefined();
    }
  });

  test("주인만 읽는 파일이고 이름이 겹치지 않아 앞 파일이 남는다", () => {
    const first = createIssueFile(root, [line]);
    const before = readFileSync(first.path);
    const second = createIssueFile(root, [line]);

    expect(second.path).not.toBe(first.path);
    expect(first.path).toMatch(/issued-\d{8}T\d{9}Z-[0-9a-f]{6}\.xlsx$/);
    expect(statSync(first.path).mode & 0o777).toBe(0o600);
    expect(readFileSync(first.path)).toEqual(before);
  });

  test("같은 파일에 결과를 다시 쓴다", () => {
    const file = createIssueFile(root, [line]);

    file.write([{ ...line, note: "쓰던 계정으로 로그인" }]);

    expect(sheetOf(file.path).G2?.v).toBe("쓰던 계정으로 로그인");
    expect(statSync(file.path).mode & 0o777).toBe(0o600);
  });
});

describe("outputFolder", () => {
  test("git 작업 폴더 안은 아직 없는 하위 폴더도 거절한다", () => {
    mkdirSync(join(root, "repo", ".git"), { recursive: true });
    mkdirSync(join(root, "linked"));
    writeFileSync(join(root, "linked", ".git"), "gitdir: elsewhere");

    for (const dir of ["repo", "repo/a/b", "linked"]) {
      expect(() => outputFolder(join(root, dir))).toThrow("OUT_IN_GIT_TREE");
    }
  });

  test("git 밖의 폴더는 만들어 쓴다", () => {
    const dir = outputFolder(join(root, "out", "0104"));

    expect(statSync(dir).isDirectory()).toBe(true);
  });
});
