export async function verifySha256Strict(
  buffer: ArrayBuffer,
  expectedHex: string | undefined,
  label: string,
): Promise<void> {
  if (!expectedHex || !/^[a-f0-9]{64}$/i.test(expectedHex)) {
    throw new Error(`Integrity check failed: missing or invalid SHA-256 digest for ${label}.`);
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(`Integrity check failed: Web Crypto SHA-256 is unavailable for ${label}.`);
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const actualHex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (actualHex.toLowerCase() !== expectedHex.toLowerCase()) {
    throw new Error(`Integrity check failed: SHA-256 mismatch for ${label}.`);
  }
}
