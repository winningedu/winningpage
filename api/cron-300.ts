// 크론 진입 함수. maxDuration 은 300초다. 본문은 apps/api/_routes/cron/app-300.ts 에 있다.
// 어느 경로가 이 함수로 오는지는 vercel.json rewrites 가 정한다(apps/api/_routes/app.test.ts).

import { cron300 } from "@winning/api/_routes/cron/app-300.js";

export const config = { runtime: "nodejs", maxDuration: 300 };

export default { fetch: cron300.fetch };
