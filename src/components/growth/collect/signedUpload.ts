import ky from "ky";

/**
 * 서버가 발급한 서명 업로드 URL(Storage createSignedUploadUrl)로 파일 바이트를 직접 올린다.
 * 바이트는 서버리스를 거치지 않는다(Vercel 본문 4.5MB 한도). 토큰이 URL 에 들어 있어 사용자 세션은 필요 없다.
 * 요청 모양은 Storage 가 받는 multipart 다(이름 없는 파트가 파일). 파일 파트의 MIME 은 File.type 그대로 가서
 * 버킷 MIME 제한에 맞는다. 실패는 던지지 않고 { error } 로 돌려준다.
 */
export async function uploadToSignedUrl(
  signedUrl: string,
  file: File,
): Promise<{ error: unknown }> {
  const body = new FormData();
  body.append("cacheControl", "3600");
  body.append("", file);
  try {
    await ky.put(signedUrl, {
      body,
      headers: {
        apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
        "x-upsert": "false",
      },
      retry: 0,
      timeout: false,
    });
    return { error: null };
  } catch (error) {
    return { error };
  }
}
