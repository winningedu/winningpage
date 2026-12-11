import { createVersionChecker } from "@/lib/version/versionChecker";

// 로컬 빌드와 테스트에는 배포 id 가 없다. 그때는 감지하지 않는다.
const runningId = import.meta.env.VITE_VERCEL_DEPLOYMENT_ID;

export const versionChecker = runningId
  ? createVersionChecker(runningId)
  : null;
