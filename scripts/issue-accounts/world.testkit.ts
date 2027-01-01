// 지어낸 기관, 반, 선생님과 DB 함수 흉내를 얹은 가짜 Supabase.

import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fakeAdmin,
  type Row,
} from "@winning/api/_lib/issued-account/admin.testkit.js";
import * as XLSX from "xlsx";
import { type Cells, rosterFile } from "./roster.testkit.js";

const TENANT = "00000000-0000-4000-8000-000000000001";
const GROUP = "00000000-0000-4000-8000-000000000002";
const CLASS = "00000000-0000-4000-8000-000000000003";
const TEACHER = "00000000-0000-4000-8000-000000000004";

export const OPERATOR_EMAIL = "operator@uwellnow.com";

const uuid = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const seedRows = (): Record<string, Row[]> => ({
  tenants: [
    {
      id: TENANT,
      name: "시험기관",
      time_zone: "Pacific/Kiritimati",
      school_year: 2026,
      product_kind: "프리미엄",
    },
  ],
  class_groups: [
    { id: GROUP, tenant_id: TENANT, name: "알파", deleted_at: null },
  ],
  classes: [
    {
      id: CLASS,
      tenant_id: TENANT,
      group_id: GROUP,
      school_year: 2026,
      grade: null,
    },
  ],
  teacher_class_assignments: [{ class_id: CLASS, teacher_id: TEACHER }],
  teachers: [
    { id: TEACHER, name: "나멘토", status: "active", deleted_at: null },
  ],
  profiles: [],
  issued_accounts: [],
  parent_child_links: [],
  premium_designations: [],
  premium_notifications: [],
});

/** fn_issue_account, fn_premium_designate, fn_issued_account_reissue 만큼만 흉내 낸다. */
export function fakeWorld(seed = seedRows()) {
  const admin = fakeAdmin(seed);
  const tables = admin.tables as Record<string, Row[]>;
  const rows = (name: string) => {
    tables[name] ??= [];
    return tables[name];
  };
  let serial = 0;
  admin.createUser.mockImplementation(async () => ({
    data: { user: { id: uuid(++serial) } },
    error: null,
  }));
  admin.rpc.mockImplementation(async (name, args) => {
    if (name === "fn_issue_account") {
      rows("profiles").push({
        id: args.p_profile_id,
        username: args.p_login_id,
        name: args.p_name,
        member_type: args.p_member_type,
        phone: args.p_phone,
        guardian_phone: args.p_guardian_phone,
        time_zone: args.p_time_zone,
      });
      rows("issued_accounts").push({
        profile_id: args.p_profile_id,
        temp_password_hash: args.p_temp_hash,
        temp_expires_at: args.p_temp_expires_at,
      });
      return { data: null, error: null };
    }
    if (name === "fn_premium_designate") {
      const id = uuid(++serial);
      if (
        rows("premium_designations").some(
          (d) => d.student_id === args.p_student,
        )
      ) {
        return { data: null, error: { code: "WC192", message: "" } };
      }
      rows("premium_designations").push({
        id,
        student_id: args.p_student,
        class_id: args.p_class,
        start_date: args.p_start,
        end_date: args.p_end,
        contract_parent_id: args.p_contract_parent,
        released_at: null,
      });
      return { data: id, error: null };
    }
    const account = rows("profiles").find(
      (p) => p.username === args.p_login_id,
    );
    return account
      ? { data: account.id, error: null }
      : { data: null, error: { code: "P0002", message: "" } };
  });
  return { ...admin, tables, rows };
}

export const student = (no: number, extra: Cells = {}): Cells => ({
  No: no,
  이름: `학생${no}`,
  학생전화: `010-0000-1${String(no).padStart(3, "0")}`,
  학부모성함: `부모${no}`,
  학부모전화: `010-0000-2${String(no).padStart(3, "0")}`,
  "S/A": "S",
  학년: "고1",
  담당멘토: "나멘토",
  그룹: "알파",
  ...extra,
});

export function workspace(rows: Cells[]) {
  const dir = mkdtempSync(join(tmpdir(), "issue-run-"));
  const roster = join(dir, "roster.xlsx");
  writeFileSync(roster, rosterFile(rows));
  const out = join(dir, "out");
  return { dir, roster, out };
}

/** 접근 기록을 넣는 순간 out 폴더에 있던 파일 이름. */
export function watchStartRow(
  world: ReturnType<typeof fakeWorld>,
  out: string,
) {
  const seen: { files?: string[] } = {};
  const from = world.client.from.bind(world.client);
  world.client.from = ((table: string) => {
    if (table === "admin_access_logs") {
      seen.files ??= existsSync(out) ? readdirSync(out) : [];
    }
    return from(table);
  }) as typeof world.client.from;
  return seen;
}

/** out 폴더의 발급 엑셀을 만든 순서대로 읽는다. */
export function issueFiles(out: string): Record<string, string>[][] {
  return readdirSync(out)
    .sort()
    .map((name) => {
      const book = XLSX.read(readFileSync(join(out, name)), { type: "buffer" });
      const sheet = book.Sheets[book.SheetNames[0] as string] as XLSX.WorkSheet;
      return XLSX.utils.sheet_to_json<Record<string, string>>(sheet);
    });
}
