// 프리미엄 도메인의 여러 파일이 함께 쓰는 타입.

/** 감사 로그에 남길 작업자. */
export interface Actor {
  userId: string;
  ip: string | null;
}
