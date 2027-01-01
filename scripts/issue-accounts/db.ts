import { CliError } from "./errors.js";

/** DB 오류 문구에는 이름과 번호가 섞일 수 있어 코드만 남긴다. */
export async function query<T>(
  request: PromiseLike<{ data: unknown; error: unknown }>,
): Promise<T> {
  const { data, error } = await request;
  if (error) {
    const { code } = error as { code?: string };
    throw new CliError(`DB_ERROR ${code || "UNKNOWN"}`);
  }
  return data as T;
}
