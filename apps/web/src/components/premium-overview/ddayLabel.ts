/** 종료일 당일이 D-0 이고 지난 뒤에는 "종료". 지정 기록이 없으면 "-". */
export const ddayLabel = (dday: number | null): string => {
  if (dday === null) return "-";
  return dday < 0 ? "종료" : `D-${dday}`;
};
