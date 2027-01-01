// 한 계정 다시 발급. 새 임시 비밀번호를 파일에 먼저 쓴 다음 reissueAccount 를 부른다.

import { basename } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateTempPassword } from "@winning/api/_lib/console/teacherAccounts.js";
import {
  ISSUED_ID_PATTERN,
  newTempSecret,
} from "@winning/api/_lib/issued-account/credentials.js";
import { reissueAccount } from "@winning/api/_lib/issued-account/reissue.js";
import { ymdIn } from "@winning/core/time/day.js";
import { query } from "./db.js";
import type { IssueIo } from "./issue.js";
import { checkOperator, UWELLNOW_ACTOR, writeStartRow } from "./operator.js";
import {
  createIssueFile,
  type IssueLine,
  issueFileName,
  outputFolder,
} from "./workbook.js";

interface Account {
  id: string;
  username: string;
  name: string | null;
  member_type: string | null;
  time_zone: string;
}

/** 발급 행이 있는 아이디만 찾는다. 모양이 맞는 값에는 와일드카드 글자가 없다. */
async function issuedAccount(
  admin: SupabaseClient,
  loginId: string,
): Promise<Account | null> {
  if (!ISSUED_ID_PATTERN.test(loginId.toLowerCase())) return null;
  const [account] = await query<Account[]>(
    admin
      .from("profiles")
      .select("id, username, name, member_type, time_zone")
      .or(`username.ilike.${loginId}`),
  );
  if (!account) return null;
  const rows = await query<unknown[]>(
    admin
      .from("issued_accounts")
      .select("profile_id")
      .eq("profile_id", account.id),
  );
  return rows.length > 0 ? account : null;
}

export async function reissue(
  admin: SupabaseClient,
  input: { loginId: string; operator: string; out: string },
  { print, confirmWrite }: IssueIo,
): Promise<number> {
  checkOperator(input.operator);
  const account = await issuedAccount(admin, input.loginId.trim());
  if (!account) {
    print("not_issued");
    return 1;
  }
  const folder = outputFolder(input.out);
  await confirmWrite(1);

  const tempPassword = generateTempPassword();
  const { expiresAt } = await newTempSecret(tempPassword);
  const line: IssueLine = {
    no: "",
    role: account.member_type === "parent" ? "학부모" : "학생",
    name: account.name ?? "",
    loginId: account.username,
    tempPassword,
    expiresOn: ymdIn(expiresAt, account.time_zone),
    note: "새 임시 비밀번호",
  };
  const name = issueFileName();
  await writeStartRow(admin, {
    action: "account_reissue",
    people: 1,
    reason: "임시 비밀번호 다시 만들기",
    operator: input.operator,
    run: name,
  });
  const file = createIssueFile(folder, [line], name);
  print(`발급 파일: ${basename(file.path)}`);

  const outcome = await reissueAccount(admin, UWELLNOW_ACTOR, {
    loginId: account.username,
    tempPassword,
  });
  if (outcome.status === "reissued") {
    file.write([
      { ...line, expiresOn: ymdIn(outcome.tempExpiresAt, account.time_zone) },
    ]);
    print("reissued");
    return 0;
  }
  const code = outcome.status === "failed" ? outcome.code : outcome.status;
  file.write([
    {
      ...line,
      note: "다시 발급이 끝나지 않았습니다. 같은 명령을 다시 실행해야 합니다",
    },
  ]);
  print(`failed ${code}`);
  return 1;
}
