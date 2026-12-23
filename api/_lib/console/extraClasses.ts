// 학생의 추가 반(student_extra_classes) 읽기. 한 학생은 학년도마다 주 학급 하나(student_enrollments)에 더해 추가 반을 여러 개 가질 수 있다.
// 기관과 학년도로 항상 거르고, 학년도가 다른 추가 반은 읽지 않는다.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Tables } from "@winning/core/db/database.types.js";
import { readQuery } from "#api/_lib/console/directory.js";
import { fetchAllRows } from "#api/_lib/console/paging.js";

export type ExtraClassLink = Pick<
  Tables<"student_extra_classes">,
  "student_id" | "class_id"
>;

/** in() 한 번에 넣는 id 수. 요청 주소가 길어지지 않게 나눠 읽는다. */
const ID_CHUNK = 200;

/** 학생 id 를 나눠 read 에 넘기고 결과를 이어 붙인다. */
export async function readByStudentChunks<Row>(
  studentIds: readonly string[],
  read: (chunk: string[]) => Promise<Row[]>,
): Promise<Row[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < studentIds.length; i += ID_CHUNK) {
    chunks.push(studentIds.slice(i, i + ID_CHUNK));
  }
  return (await Promise.all(chunks.map(read))).flat();
}

/** 학생들의 그 학년도 추가 반. 키가 (학생, 학년도, 학급)이라 id 열이 없어 두 열로 정렬한다. */
export function loadExtraClasses(
  admin: SupabaseClient,
  tenantId: string,
  schoolYear: number,
  studentIds: readonly string[],
): Promise<ExtraClassLink[]> {
  return readByStudentChunks(studentIds, (chunk) =>
    fetchAllRows<ExtraClassLink>((from, to) =>
      readQuery<ExtraClassLink>(
        admin,
        "student_extra_classes",
        "student_id, class_id",
      )
        .eq("tenant_id", tenantId)
        .eq("school_year", schoolYear)
        .in("student_id", chunk)
        .order("student_id")
        .order("class_id")
        .range(from, to),
    ),
  );
}

/** 주어진 학급 중 하나를 추가 반으로 가진 학생 id(중복 없음). */
export async function loadStudentIdsWithExtraIn(
  admin: SupabaseClient,
  tenantId: string,
  schoolYear: number,
  classIds: readonly string[],
): Promise<string[]> {
  if (classIds.length === 0) return [];
  const rows = await fetchAllRows<ExtraClassLink>((from, to) =>
    readQuery<ExtraClassLink>(
      admin,
      "student_extra_classes",
      "student_id, class_id",
    )
      .eq("tenant_id", tenantId)
      .eq("school_year", schoolYear)
      .in("class_id", [...classIds])
      .order("student_id")
      .order("class_id")
      .range(from, to),
  );
  return [...new Set(rows.map((r) => r.student_id))];
}
