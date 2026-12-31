// Supabase admin 클라이언트의 작은 가짜. 표는 메모리에 두고 rpc 와 Auth 는 테스트가 답을 정한다.

import type { SupabaseClient } from "@supabase/supabase-js";
import { vi } from "vitest";

export type Row = Record<string, unknown>;

type Filter = (row: Row) => boolean;

function matchesLike(value: unknown, pattern: string): boolean {
  const source = pattern
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return (
    typeof value === "string" && new RegExp(`^${source}$`, "i").test(value)
  );
}

export function fakeAdmin(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = seed;
  const writes: string[] = [];
  /** "표.동작" 마다 돌려줄 오류. */
  const errors: Record<string, unknown> = {};

  const rpc = vi.fn(
    async (
      _name: string,
      _args: Row,
    ): Promise<{ data: unknown; error: unknown }> => ({
      data: null,
      error: null,
    }),
  );
  const createUser = vi.fn(
    async (
      _input: Row,
    ): Promise<{ data: { user: { id: string } | null }; error: unknown }> => ({
      data: { user: { id: `auth-${createUser.mock.calls.length}` } },
      error: null,
    }),
  );
  const updateUserById = vi.fn(
    async (_id: string, _input: Row): Promise<{ error: unknown }> => ({
      error: null,
    }),
  );
  const deleteUser = vi.fn(
    async (_id: string): Promise<{ error: unknown }> => ({ error: null }),
  );

  function from(name: string) {
    const filters: Filter[] = [];
    let action = "select";
    let values: Row = {};
    const rows = () => {
      tables[name] ??= [];
      return tables[name];
    };
    const run = () => {
      const error = errors[`${name}.${action}`];
      if (error) return { data: null, error };
      if (action === "insert") {
        writes.push(`${name}.insert`);
        rows().push({ ...values });
        return { data: null, error: null };
      }
      const found = rows().filter((row) => filters.every((f) => f(row)));
      if (action === "update") {
        writes.push(`${name}.update`);
        for (const row of found) Object.assign(row, values);
      }
      return { data: found.map((row) => ({ ...row })), error: null };
    };
    const where = (filter: Filter) => {
      filters.push(filter);
      return chain;
    };
    const chain = {
      select: () => chain,
      insert: (next: Row) => {
        action = "insert";
        values = next;
        return chain;
      },
      update: (next: Row) => {
        action = "update";
        values = next;
        return chain;
      },
      eq: (column: string, value: unknown) =>
        where((row) => row[column] === value),
      is: (column: string, value: null) =>
        where((row) => (row[column] ?? null) === value),
      in: (column: string, list: unknown[]) =>
        where((row) => list.includes(row[column])),
      or: (expression: string) =>
        where((row) =>
          expression.split(",").some((part) => {
            const [column, operator, pattern] = part.split(".");
            if (operator !== "ilike" || !column || !pattern) {
              throw new Error(`unsupported or filter: ${part}`);
            }
            return matchesLike(row[column], pattern);
          }),
        ),
      maybeSingle: async () => {
        const { data, error } = run();
        return { data: data?.[0] ?? null, error };
      },
      // biome-ignore lint/suspicious/noThenProperty: supabase 쿼리 빌더처럼 await 할 수 있어야 한다.
      then: (resolve: (value: ReturnType<typeof run>) => unknown) =>
        Promise.resolve(run()).then(resolve),
    };
    return chain;
  }

  const client = {
    from,
    rpc,
    auth: { admin: { createUser, updateUserById, deleteUser } },
  } as unknown as SupabaseClient;

  return {
    client,
    tables,
    writes,
    errors,
    rpc,
    createUser,
    updateUserById,
    deleteUser,
  };
}
