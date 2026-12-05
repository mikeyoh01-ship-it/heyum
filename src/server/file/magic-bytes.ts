import path from 'node:path';

export const MAX_SINGLE_FILE_BYTES = 10 * 1024 * 1024;

interface AllowedSpec {
  canonicalMime: string;
  acceptedMimes: string[];
  matchesMagic: (buf: Buffer) => boolean;
}

function isPdf(buf: Buffer): boolean {
  return buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
}

function isPng(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  );
}

function isJpeg(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

function isZipContainer(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return false;
  return (
    (buf[2] === 0x03 && buf[3] === 0x04) ||
    (buf[2] === 0x05 && buf[3] === 0x06) ||
    (buf[2] === 0x07 && buf[3] === 0x08)
  );
}

const ALLOWED_EXTS: Record<string, AllowedSpec> = {
  '.pdf': {
    canonicalMime: 'application/pdf',
    acceptedMimes: ['application/pdf', 'application/octet-stream', ''],
    matchesMagic: isPdf,
  },
  '.png': {
    canonicalMime: 'image/png',
    acceptedMimes: ['image/png', 'application/octet-stream', ''],
    matchesMagic: isPng,
  },
  '.jpg': {
    canonicalMime: 'image/jpeg',
    acceptedMimes: ['image/jpeg', 'image/jpg', 'application/octet-stream', ''],
    matchesMagic: isJpeg,
  },
  '.jpeg': {
    canonicalMime: 'image/jpeg',
    acceptedMimes: ['image/jpeg', 'image/jpg', 'application/octet-stream', ''],
    matchesMagic: isJpeg,
  },
  '.xlsx': {
    canonicalMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    acceptedMimes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip',
      'application/octet-stream',
      '',
    ],
    matchesMagic: isZipContainer,
  },
  '.docx': {
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    acceptedMimes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'application/octet-stream',
      '',
    ],
    matchesMagic: isZipContainer,
  },
  '.hwpx': {
    canonicalMime: 'application/hwp+zip',
    acceptedMimes: [
      'application/hwp+zip',
      'application/vnd.hancom.hwpx',
      'application/zip',
      'application/octet-stream',
      '',
    ],
    matchesMagic: isZipContainer,
  },
};

export function sanitizeFilename(raw: string): string {
  const base = path.basename(raw).replace(/[\r\n\0"\\\/<>:|?*]/g, '_').trim();
  return (base || 'attachment').slice(0, 200);
}

export function detectAndValidateFileSignature(params: {
  filename: string;
  declaredMime: string;
  buffer: Buffer;
}):
  | { ok: true; canonicalMime: string; ext: string; safeName: string }
  | { ok: false; code: string; message: string } {
  if (!params.buffer || params.buffer.length === 0) {
    return { ok: false, code: 'FILE_EMPTY', message: '빈 파일은 업로드할 수 없습니다.' };
  }
  if (params.buffer.length > MAX_SINGLE_FILE_BYTES) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: '파일 크기는 10MB를 초과할 수 없습니다.',
    };
  }

  const safeName = sanitizeFilename(params.filename);
  const ext = path.extname(safeName).toLowerCase();
  const spec = ALLOWED_EXTS[ext];
  if (!spec) {
    return {
      ok: false,
      code: 'FILE_TYPE_NOT_ALLOWED',
      message: '허용되지 않는 파일 형식입니다. (PDF, JPG, PNG, XLSX, DOCX, HWPX만 가능)',
    };
  }

  const mime = (params.declaredMime || '').split(';')[0]!.trim().toLowerCase();
  if (!spec.acceptedMimes.includes(mime)) {
    return {
      ok: false,
      code: 'FILE_MIME_MISMATCH',
      message: '파일 확장자와 MIME 형식이 일치하지 않습니다.',
    };
  }

  if (!spec.matchesMagic(params.buffer)) {
    return {
      ok: false,
      code: 'FILE_SIGNATURE_MISMATCH',
      message: '파일 내용(시그니처)이 확장자와 일치하지 않습니다.',
    };
  }

  return {
    ok: true,
    canonicalMime: spec.canonicalMime,
    ext,
    safeName,
  };
}
