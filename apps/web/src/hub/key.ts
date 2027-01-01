/**
 * A new hub's key, made in the owner's browser: `<clinic ID>.<secret>`. Only the secret's SHA-256
 * is sent, so the cloud never holds the key.
 */
export async function newHubKey(clinicId: string): Promise<{ key: string; keyHash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const keyHash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { key: `${clinicId}.${secret}`, keyHash };
}
