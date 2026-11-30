// GET /api/console/me
//
// 콘솔 셸이 처음 읽는 현재 사용자 정보(설계 5.2절). 역할, 기관, 교사, 담당 학급, 본사 대행 배너,
// 임시 비밀번호 상태를 돌려준다. 임시 비밀번호 상태의 교사도 읽어야 첫 비밀번호 화면으로 보낼 수 있다(allowMustChange).
// 권한: 로그인한 교사, 학교 관리자, 본사 대행.

import type { z } from "zod";
import type { meResponseSchema } from "../../../shared/console/me.js";
import { startEarly } from "../../../src/lib/concurrency/startEarly.js";
import { RpcError } from "../../_lib/console/teacherAccounts.js";
import { consoleAuth } from "../../_lib/hono/console.js";
import { consoleFactory } from "../../_lib/hono/factory.js";
import { methodNotAllowed } from "../../_lib/hono/problem.js";

const guard = consoleAuth({
  allowMustChange: true,
  unhandledMessage: "내 정보를 불러오지 못했습니다.",
  logLabel: "[console/me]",
  headers: { "Cache-Control": "no-store" },
});

export const me = consoleFactory
  .createApp()
  .get("/", guard, async (c) => {
    const actor = c.var.consoleActor;
    const admin = c.var.supabaseAdmin;

    // 읽기는 모두 행위자 값으로 정해져 함께 시작하고, 결과는 원래 순서대로 확인한다(앞선 오류가 응답을 정한다).
    // 그룹 이름만 학급 결과가 있어야 읽을 수 있어 학급 뒤에 시작한다.
    const hasClasses = actor.teacherId !== null && actor.classIds.length > 0;
    const tenantRead = startEarly(
      admin
        .from("tenants")
        .select("id, code, name, org_type")
        .eq("id", actor.tenantId)
        .maybeSingle(),
    );
    const teacherRead = actor.teacherId
      ? startEarly(
          admin
            .from("teachers")
            .select("id, login_id, name, role")
            .eq("id", actor.teacherId)
            .maybeSingle(),
        )
      : null;
    const assignmentRead =
      hasClasses && actor.teacherId
        ? startEarly(
            admin
              .from("teacher_class_assignments")
              .select("class_id, is_primary")
              .eq("teacher_id", actor.teacherId)
              .in("class_id", actor.classIds),
          )
        : null;
    const classRead = hasClasses
      ? startEarly(
          admin
            .from("classes")
            .select("id, grade, name, group_id")
            .in("id", actor.classIds)
            .order("grade")
            .order("name"),
        )
      : null;
    const proxyRead = actor.proxySessionId
      ? startEarly(
          admin
            .from("proxy_sessions")
            .select("id, expires_at")
            .eq("id", actor.proxySessionId)
            .maybeSingle(),
        )
      : null;

    const { data: tenant, error: tenantError } = await tenantRead;
    if (tenantError || !tenant)
      throw new RpcError("tenant read", tenantError?.code);

    let teacher: {
      id: string;
      loginId: string | null;
      name: string;
      role: string;
    } | null = null;
    if (teacherRead) {
      const { data, error } = await teacherRead;
      if (error || !data) throw new RpcError("teacher read", error?.code);
      teacher = {
        id: data.id,
        loginId: data.login_id,
        name: data.name,
        role: data.role,
      };
    }

    const classes: {
      id: string;
      grade: string | null;
      name: string;
      group: string | null;
      isPrimary: boolean;
    }[] = [];
    if (assignmentRead && classRead) {
      const { data: assignments, error: assignmentError } =
        await assignmentRead;
      if (assignmentError)
        throw new RpcError("assignment read", assignmentError.code);
      const primaryById = new Map(
        (assignments ?? []).map((a) => [a.class_id, a.is_primary]),
      );
      const { data: rows, error: classError } = await classRead;
      if (classError) throw new RpcError("classes read", classError.code);
      const groupIds = [
        ...new Set(
          (rows ?? []).flatMap((r) => (r.group_id ? [r.group_id] : [])),
        ),
      ];
      const groupNames = new Map<string, string>();
      if (groupIds.length > 0) {
        const { data: groups, error: groupError } = await admin
          .from("class_groups")
          .select("id, name")
          .in("id", groupIds);
        if (groupError) throw new RpcError("groups read", groupError.code);
        for (const g of groups ?? []) groupNames.set(g.id, g.name);
      }
      for (const row of rows ?? []) {
        classes.push({
          id: row.id,
          grade: row.grade,
          name: row.name,
          group: row.group_id ? (groupNames.get(row.group_id) ?? null) : null,
          isPrimary: primaryById.get(row.id) === true,
        });
      }
    }

    let proxySession: {
      id: string;
      tenantName: string;
      expiresAt: string;
      readOnly: boolean;
    } | null = null;
    if (proxyRead) {
      const { data, error } = await proxyRead;
      if (error || !data) throw new RpcError("proxy session read", error?.code);
      proxySession = {
        id: data.id,
        tenantName: tenant.name,
        expiresAt: data.expires_at,
        readOnly: actor.readOnly,
      };
    }

    return c.json({
      kind: actor.kind,
      tenant: {
        id: tenant.id,
        code: tenant.code,
        name: tenant.name,
        orgType: tenant.org_type,
      },
      teacher,
      classIds: actor.classIds,
      classes,
      proxySession,
      mustChangePassword: actor.mustChangePassword,
    } satisfies z.output<typeof meResponseSchema>);
  })
  .all("/", methodNotAllowed("GET"));
