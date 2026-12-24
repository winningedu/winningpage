// 받은 기록을 보이는 규칙. MY서비스, 종합현황표, 자료함이 같은 것을 쓴다.

import type { ReactNode } from "react";
import { ApiError } from "@/lib/http/client";

interface RecordViewProps<T> {
  data: T | undefined;
  error: Error | null;
  failMessage: string;
  children: (data: T) => ReactNode;
}

/** 볼 수 없게 된 것. 받은 자료가 있어도 바로 감춘다. */
export function isDenied(error: unknown): error is ApiError {
  return (
    error instanceof ApiError && (error.status === 403 || error.status === 404)
  );
}

export function Denied({ error }: { error: ApiError }) {
  return (
    <h2 className="py-10 text-center text-lg font-bold">{error.detail}</h2>
  );
}

export default function RecordView<T>({
  data,
  error,
  failMessage,
  children,
}: RecordViewProps<T>) {
  if (isDenied(error)) return <Denied error={error} />;
  // 그 밖의 재조회 실패는 받은 것을 그대로 둔다.
  if (data !== undefined) return children(data);
  return error ? <p role="alert">{failMessage}</p> : <p>불러오는 중이에요</p>;
}
