// 교착(40P01)으로 끝난 트랜잭션은 통째로 되돌려져 같은 호출을 한 번 더 해도 된다. 탈퇴와 프리미엄 지정 해제가 서로 잠금을 엇갈려 잡을 수 있다.

export async function retryOnDeadlock<
  T extends { error: { code?: string } | null },
>(call: () => PromiseLike<T>): Promise<T> {
  const first = await call();
  return first.error?.code === "40P01" ? call() : first;
}
