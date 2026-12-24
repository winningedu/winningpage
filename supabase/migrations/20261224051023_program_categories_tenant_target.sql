-- 핵심 서비스 카드의 노출 대상. 새 유일 제한을 먼저 만들고 옛 제한을 지워 중복 방지가 비지 않게 한다.
ALTER TABLE "public"."program_categories" ADD COLUMN "tenant_id" "uuid";

ALTER TABLE "public"."program_categories"
  ADD CONSTRAINT "program_categories_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id");

COMMENT ON COLUMN "public"."program_categories"."tenant_id"
  IS '노출 대상 기관. NULL 이면 공통(모두에게 노출).';

CREATE UNIQUE INDEX "program_categories_tenant_name_unique_idx"
  ON "public"."program_categories" USING "btree" ("tenant_id", "lower"(TRIM(BOTH FROM "name")))
  NULLS NOT DISTINCT
  WHERE (("name" IS NOT NULL) AND (TRIM(BOTH FROM "name") <> ''::"text"));

DROP INDEX "public"."program_categories_name_unique_idx";
