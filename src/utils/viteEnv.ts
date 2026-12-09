import type { Plugin } from 'vite';

/** Rejects missing/whitespace Client IDs early so Vite never emits or serves a broken Drive config. */
export function validateGoogleClientId(env: Record<string, string | undefined>): string {
  const clientId = env.VITE_GOOGLE_CLIENT_ID?.trim() ?? '';
  if (!clientId) {
    throw new Error(
      'Missing required VITE_GOOGLE_CLIENT_ID. Set VITE_GOOGLE_CLIENT_ID in .env (or .env.development for local dev) or the build environment.'
    );
  }
  return clientId;
}

/** Enforces non-empty VITE_GOOGLE_CLIENT_ID in both `vite` dev server and `vite build`. */
export function requireGoogleClientIdPlugin(): Plugin {
  return {
    name: 'require-google-client-id',
    configResolved(config) {
      validateGoogleClientId(config.env);
    },
  };
}
