import { getClientIpHash } from '@/server/auth/member-auth-service';
import { uploadPrivateConsultationFile } from '@/server/file/file-service';
import { DomainError } from '@/server/http/domain-error';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId, jsonOk } from '@/server/http/response';

export async function POST(request: Request) {
  const requestId = createRequestId(request);
  try {
    const formData = await request.formData();
    const entry = formData.get('file');
    if (!(entry instanceof File)) {
      throw new DomainError(400, 'FILE_REQUIRED', '업로드할 파일을 선택해 주세요.');
    }
    const arrayBuffer = await entry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const file = await uploadPrivateConsultationFile({
      request,
      filename: entry.name,
      declaredMime: entry.type,
      buffer,
      requestId,
      ipHash: getClientIpHash(request),
    });

    return jsonOk({ file }, 201, requestId);
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
