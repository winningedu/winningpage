// 프리미엄 도메인의 여러 파일이 함께 쓰는 타입.

/** 감사 로그에 남길 작업자. */
export interface Actor {
  userId: string;
  ip: string | null;
}

/** 회원 계정이 없는 uwellnow 직원. 스크립트만 쓰고 DB 가 'uwellnow' 로 남긴다. */
export interface UwellnowActor {
  userId: null;
  ip: null;
}
