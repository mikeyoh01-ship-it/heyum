import { NextResponse } from 'next/server';
import { getClientIpHash } from '@/server/auth/member-auth-service';
import { downloadAuthorizedFile } from '@/server/file/file-service';
import { handleApiError } from '@/server/http/error-handler';
import { createRequestId } from '@/server/http/response';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const requestId = createRequestId(request);
  try {
    const { id } = await context.params;
    const { buffer, mime, filename } = await downloadAuthorizedFile({
      request,
      fileId: id,
      requestId,
      ipHash: getClientIpHash(request),
    });

    const encodedName = encodeURIComponent(filename);
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': mime,
        'Content-Length': String(buffer.length),
        'Content-Disposition': `attachment; filename="attachment"; filename*=UTF-8''${encodedName}`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        'X-Request-Id': requestId,
      },
    });
  } catch (err) {
    return handleApiError(err, requestId);
  }
}
