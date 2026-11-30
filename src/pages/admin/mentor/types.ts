import type { MentorApplication } from "../../../../shared/mentor-application/contract";

export interface MentorApplicationsAdminProps {
  config: {
    title: string;
    searchPlaceholder?: string;
    // 목록 렌더(AdminTable)와 QA 270, 228 다운로드가 함께 읽는다.
    columns: { key: string; label: string; type?: string | undefined }[];
    [key: string]: unknown;
  };
}

export type MentorApplicationRow = MentorApplication;
