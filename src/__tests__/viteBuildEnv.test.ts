// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { loadEnv, resolveConfig } from 'vite';
import { validateGoogleClientId, requireGoogleClientIdPlugin } from '../utils/viteEnv';

const REPO_ROOT = path.resolve(__dirname, '../..');

describe('Vite Google Client ID validation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('validateGoogleClientId', () => {
    it.each([
      { label: 'missing', env: {} },
      { label: 'undefined', env: { VITE_GOOGLE_CLIENT_ID: undefined } },
      { label: 'empty string', env: { VITE_GOOGLE_CLIENT_ID: '' } },
      { label: 'whitespace-only', env: { VITE_GOOGLE_CLIENT_ID: '   \t\n ' } },
    ])('throws a clear error mentioning VITE_GOOGLE_CLIENT_ID when $label', ({ env }) => {
      expect(() => validateGoogleClientId(env)).toThrow(/VITE_GOOGLE_CLIENT_ID/);
    });

    it('returns the trimmed Client ID when non-empty', () => {
      expect(
        validateGoogleClientId({
          VITE_GOOGLE_CLIENT_ID: '  153116856060-example.apps.googleusercontent.com  ',
        })
      ).toBe('153116856060-example.apps.googleusercontent.com');
    });
  });

  describe('requireGoogleClientIdPlugin', () => {
    it('applies to both serve and build and validates config.env in configResolved', () => {
      const plugin = requireGoogleClientIdPlugin();
      expect(plugin.apply).toBeUndefined();
      expect(typeof plugin.configResolved).toBe('function');

      if (typeof plugin.configResolved !== 'function') {
        throw new Error('Expected configResolved to be a function');
      }

      const configResolved = plugin.configResolved;
      expect(() =>
        configResolved({ env: { VITE_GOOGLE_CLIENT_ID: '' } } as Parameters<typeof configResolved>[0])
      ).toThrow(/VITE_GOOGLE_CLIENT_ID/);
      expect(() =>
        configResolved({
          env: { VITE_GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com' },
        } as Parameters<typeof configResolved>[0])
      ).not.toThrow();
    });

    it.each(['build', 'serve'] as const)(
      'fails fast during vite %s config resolution when VITE_GOOGLE_CLIENT_ID is empty and succeeds when configured',
      async (command) => {
        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
        await expect(resolveConfig({ root: REPO_ROOT }, command)).rejects.toThrow(/VITE_GOOGLE_CLIENT_ID/);

        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client-id.apps.googleusercontent.com');
        const resolved = await resolveConfig({ root: REPO_ROOT }, command);
        expect(resolved.preview.port).toBe(5173);
        expect(resolved.plugins.some((p) => p.name === 'require-google-client-id')).toBe(true);
      }
    );
  });

  describe('repository .env.development and .gitignore contract', () => {
    it('provides VITE_GOOGLE_CLIENT_ID in .env.development for local dev while keeping .env files gitignored', () => {
      const devEnvPath = path.join(REPO_ROOT, '.env.development');
      expect(fs.existsSync(devEnvPath)).toBe(true);

      const loadedDevEnv = loadEnv('development', REPO_ROOT, 'VITE_');
      expect(validateGoogleClientId(loadedDevEnv)).not.toBe('');

      const gitignorePath = path.join(REPO_ROOT, '.gitignore');
      const ignoreRules = fs
        .readFileSync(gitignorePath, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#'));

      expect(ignoreRules).toContain('.env');
      expect(ignoreRules).toContain('.env.local');
      expect(ignoreRules).toContain('.env.*.local');
    });
  });
});
