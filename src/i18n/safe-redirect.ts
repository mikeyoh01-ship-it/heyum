export function sanitizeReturnTo(
  input: string | null | undefined,
  fallback = '/',
): string {
  if (!input) return fallback;
  const trimmed = input.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;
  if (/[\r\n]/.test(trimmed)) return fallback;

  try {
    const parsed = new URL(trimmed, 'http://heyum.internal');
    if (parsed.origin !== 'http://heyum.internal') {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
