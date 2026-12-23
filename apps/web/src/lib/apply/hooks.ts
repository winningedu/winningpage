// 상담 신청과 멘토 지원(/api/create-consult-request, /api/mentor-apply*)의 react-query 훅. 응답은 packages/shared/apply 의 zod 스키마로 읽는다.
// 쓰기(상담 신청, 업로드 주소 발급, 지원서 제출)는 useMutation 이고, 호출한 화면이 isPending 이나 자기 상태로 버튼을 막는다.

import { useMutation, useQuery } from "@tanstack/react-query";
import {
  type createConsultRequestBody,
  createConsultRequestResponseSchema,
} from "@winning/shared/apply/create-consult-request.js";
import {
  type mentorApplyBody,
  mentorApplyResponseSchema,
} from "@winning/shared/apply/mentor-apply.js";
import { mentorApplyFaqResponseSchema } from "@winning/shared/apply/mentor-apply-faq.js";
import {
  type mentorApplyUploadUrlBody,
  mentorApplyUploadUrlResponseSchema,
} from "@winning/shared/apply/mentor-apply-upload-url.js";
import type { z } from "zod";
import { api } from "@/lib/http/client";

/** 상담 신청. 로그인 상태면 api 클라이언트가 토큰을 실어 서버가 QA 계정의 접수를 거른다. */
export function useCreateConsultRequest() {
  return useMutation({
    mutationFn: (json: z.input<typeof createConsultRequestBody>) =>
      api
        .post("create-consult-request", { json })
        .json(createConsultRequestResponseSchema),
  });
}

/** 증빙 파일을 올릴 서명 업로드 주소를 받는다. 휴대폰 인증이 끝난 번호만 받는다. */
export function useIssueProofUploadUrl() {
  return useMutation({
    mutationFn: (json: z.input<typeof mentorApplyUploadUrlBody>) =>
      api
        .post("mentor-apply-upload-url", { json })
        .json(mentorApplyUploadUrlResponseSchema),
  });
}

/** 멘토 지원서 제출. 파일은 먼저 올려 두고 경로만 싣는다. */
export function useSubmitMentorApply() {
  return useMutation({
    mutationFn: (json: z.input<typeof mentorApplyBody>) =>
      api.post("mentor-apply", { json }).json(mentorApplyResponseSchema),
  });
}

/** 멘토 지원 화면의 FAQ 문항과 섹션 카피. 로그인 없이 읽고, 실패하면 호출한 화면이 기본 문구를 쓴다. */
export function useMentorApplyFaq() {
  return useQuery({
    queryKey: ["apply", "mentor-faq"],
    queryFn: ({ signal }) =>
      api
        .get("mentor-apply/faq", { signal })
        .json(mentorApplyFaqResponseSchema),
    refetchOnWindowFocus: false,
  });
}
