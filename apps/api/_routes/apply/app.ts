// 지원 영역 앱(상담 신청, 멘토 지원서와 증빙 업로드 주소, 멘토 지원 FAQ). 루트 앱(apps/api/_routes/app.ts)이 .route("/api", apply) 로 붙인다.
// 경로 앞에 영역 이름이 없는 루트 라우트라 하위 앱마다 전체 경로(/api 뒤)로 잇는다. vercel.json 이 이 경로들을 /api/app 진입 함수로 보낸다(apps/api/_routes/app.test.ts 가 본다).

import { publicFactory } from "#api/_lib/hono/factory.js";
import { createConsultRequest } from "#api/_routes/apply/create-consult-request.js";
import { mentorApply } from "#api/_routes/apply/mentor-apply.js";
import { mentorApplyFaq } from "#api/_routes/apply/mentor-apply-faq.js";
import { mentorApplyUploadUrl } from "#api/_routes/apply/mentor-apply-upload-url.js";

export const apply = publicFactory
  .createApp()
  .route("/create-consult-request", createConsultRequest)
  .route("/mentor-apply", mentorApply)
  .route("/mentor-apply/faq", mentorApplyFaq)
  .route("/mentor-apply-upload-url", mentorApplyUploadUrl);
