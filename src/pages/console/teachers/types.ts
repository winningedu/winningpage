// 선생님 관리 화면 여러 파일이 함께 쓰는 타입.

export interface ClassInput {
  grade: string;
  groupId: string;
  name: string;
}

export interface IssuedRow {
  name: string;
  phoneLast4: string;
  /** 학년, 반이 없는 교사는 빈 값. */
  grade: string;
  className: string;
  loginId: string;
  tempPassword: string;
}

export interface TeacherFileRow {
  name: string;
  phone: string;
  grade: string;
  group: string;
  className: string;
}
