import { Button } from "@/components/ui/button";
import { site } from "@/config/site";

/** 교육칼럼의 다른 사이트 칼럼 가져오기. 원본 주소가 없는 사이트에는 그리지 않는다. */
export default function ColumnImportButton() {
  if (!site.columnSourceUrl) return null;
  return (
    <Button size="lg" variant="outline" type="button">
      위닝에듀 칼럼 가져오기
    </Button>
  );
}
