// 학적 영역 앱(학생 본인의 학년, 반, 번호와 소속코드 이동). 루트 앱(apps/api/_routes/app.ts)이 .route("/api/enrollment", enrollment) 으로 붙인다.
// vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { userFactory } from "#api/_lib/hono/factory.js";
import { enrollmentJoinTenant } from "#api/_routes/enrollment/join-tenant.js";
import { enrollmentJoinTenantLookup } from "#api/_routes/enrollment/join-tenant-lookup.js";
import { enrollmentMe } from "#api/_routes/enrollment/me.js";
import { enrollmentRequestChange } from "#api/_routes/enrollment/request-change.js";
import { enrollmentSelfAssign } from "#api/_routes/enrollment/self-assign.js";

export const enrollment = userFactory
  .createApp()
  .route("/join-tenant", enrollmentJoinTenant)
  .route("/join-tenant-lookup", enrollmentJoinTenantLookup)
  .route("/me", enrollmentMe)
  .route("/request-change", enrollmentRequestChange)
  .route("/self-assign", enrollmentSelfAssign);
