export function getDataBaseUrl(): string {
  const configured = import.meta.env.VITE_DATA_BASE_URL as string | undefined;
  if (configured && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  return import.meta.env.DEV ? 'http://localhost:8000' : './data';
}

export function getAssetUrl(relativePath: string): string {
  const base = getDataBaseUrl();
  const raw = String(relativePath ?? '').trim();
  if (
    !raw ||
    raw.includes('\0') ||
    raw.includes('\\') ||
    raw.startsWith('//') ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)
  ) {
    throw new Error(`Unsafe asset relative path: ${relativePath}`);
  }
  const cleanRel = raw.replace(/^\/+/, '');
  const pathPart = cleanRel.split('?')[0].split('#')[0];
  if (pathPart.split('/').some((seg) => seg === '..')) {
    throw new Error(`Unsafe asset relative path: ${relativePath}`);
  }
  return `${base}/${cleanRel}`;
}
