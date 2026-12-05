import { describe, expect, it } from 'vitest';
import {
  detectAndValidateFileSignature,
  MAX_SINGLE_FILE_BYTES,
} from '@/server/file/magic-bytes';

describe('File magic-byte & extension validation (T06)', () => {
  it('accepts valid PDF, PNG, JPEG, DOCX, XLSX, HWPX signatures', () => {
    const pdf = detectAndValidateFileSignature({
      filename: 'tax-report.pdf',
      declaredMime: 'application/pdf',
      buffer: Buffer.from('%PDF-1.7\nhello'),
    });
    expect(pdf.ok).toBe(true);

    const png = detectAndValidateFileSignature({
      filename: 'receipt.png',
      declaredMime: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
    });
    expect(png.ok).toBe(true);

    const jpg = detectAndValidateFileSignature({
      filename: 'photo.jpg',
      declaredMime: 'image/jpeg',
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
    });
    expect(jpg.ok).toBe(true);

    const zipSig = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    for (const [filename, declaredMime] of [
      ['book.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
      ['memo.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['form.hwpx', 'application/hwp+zip'],
    ] as const) {
      const res = detectAndValidateFileSignature({ filename, declaredMime, buffer: zipSig });
      expect(res.ok).toBe(true);
    }
  });

  it('rejects disallowed extensions (.exe, .html, .svg)', () => {
    for (const filename of ['malware.exe', 'xss.html', 'vector.svg']) {
      const res = detectAndValidateFileSignature({
        filename,
        declaredMime: 'application/octet-stream',
        buffer: Buffer.from('%PDF-1.7\n'),
      });
      expect(res.ok).toBe(false);
    }
  });

  it('rejects spoofed extension (.pdf with PNG or MZ/EXE magic bytes)', () => {
    const spoofPng = detectAndValidateFileSignature({
      filename: 'fake.pdf',
      declaredMime: 'application/pdf',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    });
    expect(spoofPng.ok).toBe(false);

    const spoofExe = detectAndValidateFileSignature({
      filename: 'fake.pdf',
      declaredMime: 'application/pdf',
      buffer: Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
    });
    expect(spoofExe.ok).toBe(false);
  });

  it('rejects empty files and files exceeding 10MB', () => {
    const empty = detectAndValidateFileSignature({
      filename: 'empty.pdf',
      declaredMime: 'application/pdf',
      buffer: Buffer.alloc(0),
    });
    expect(empty.ok).toBe(false);

    const huge = Buffer.alloc(MAX_SINGLE_FILE_BYTES + 1);
    huge.write('%PDF-1.7\n', 0, 'ascii');
    const tooBig = detectAndValidateFileSignature({
      filename: 'huge.pdf',
      declaredMime: 'application/pdf',
      buffer: huge,
    });
    expect(tooBig.ok).toBe(false);
  });
});
