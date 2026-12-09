import React from 'react';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DEFAULT_CHARACTER } from '../types/Character';

type TokenResponse = {
  access_token?: string;
  expires_in?: number;
  error?: string;
};

type TokenClientConfig = {
  client_id: string;
  scope: string;
  callback: (resp: TokenResponse) => void;
  error_callback?: (err: { type: string }) => void;
};

interface MockTokenClient {
  callback: (resp: TokenResponse) => void;
  error_callback?: (err: { type: string }) => void;
  requestAccessToken: ReturnType<typeof vi.fn>;
}

function createMemoryStorage() {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
}

function setupGoogleOAuthMock(
  onRequestAccessToken: (opts: Record<string, unknown>, client: MockTokenClient) => void
) {
  const requestAccessToken = vi.fn();
  const initTokenClient = vi.fn((config: TokenClientConfig) => {
    const client: MockTokenClient = {
      callback: config.callback,
      error_callback: config.error_callback,
      requestAccessToken: vi.fn((opts: Record<string, unknown> = {}) => {
        requestAccessToken(opts);
        onRequestAccessToken(opts, client);
      }),
    };
    return client;
  });

  (window as any).__FROSTMARK_GOOGLE_CLIENT_ID__ = 'test-client-id';
  (window as any).google = {
    accounts: {
      oauth2: {
        initTokenClient,
      },
    },
  };

  return { initTokenClient, requestAccessToken };
}

function createJsonResponse(body: unknown, status = 200, statusText = 'OK') {
  return new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getAuthHeader(init?: RequestInit): string | null {
  const headers = init?.headers;
  if (!headers) return null;
  if (headers instanceof Headers) return headers.get('Authorization');
  if (Array.isArray(headers)) {
    const found = headers.find(([k]) => k.toLowerCase() === 'authorization');
    return found ? found[1] : null;
  }
  const record = headers as Record<string, string>;
  return record.Authorization || record.authorization || null;
}

describe('Google Drive session persistence, silent refresh, and HomePage recovery', () => {
  beforeEach(() => {
    vi.resetModules();
    const mockStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', mockStorage);
    Object.defineProperty(window, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true,
    });
    delete (window as any).google;
    delete (window as any).__FROSTMARK_GOOGLE_CLIENT_ID__;
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  async function loadDriveService() {
    return (await import('../services/storage/googleDriveService')) as typeof import('../services/storage/googleDriveService') & {
      setAccessToken: (token: string | null, expiresInSeconds?: number) => void;
      hasPreviousGoogleSession: () => boolean;
    };
  }

  describe('cross-tab token freshness', () => {
    it('returns the newer localStorage token instead of being shadowed by a stale in-memory token', async () => {
      const { setAccessToken, getStoredAccessToken } = await loadDriveService();

      setAccessToken('stale_tab_a_token', 3600);
      localStorage.setItem('frostmark_gdrive_token', 'fresh_tab_b_token');

      expect(getStoredAccessToken()).toBe('fresh_tab_b_token');
    });

    it('returns null and reports signed out when another tab removes the token from localStorage', async () => {
      const { setAccessToken, getStoredAccessToken, isGoogleSignedIn } = await loadDriveService();

      setAccessToken('tab_a_token', 3600);
      localStorage.removeItem('frostmark_gdrive_token');

      expect(getStoredAccessToken()).toBeNull();
      expect(isGoogleSignedIn()).toBe(false);
    });
  });

  describe('token expiration tracking', () => {
    it('marks session as signed out once expired while preserving hasPreviousGoogleSession until explicit signOutGoogle', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

      const { setAccessToken, isGoogleSignedIn, hasPreviousGoogleSession, signOutGoogle } = await loadDriveService();

      setAccessToken('short_lived_token', 60);
      expect(isGoogleSignedIn()).toBe(true);
      expect(hasPreviousGoogleSession()).toBe(true);

      vi.advanceTimersByTime(61_000);
      expect(isGoogleSignedIn()).toBe(false);
      expect(hasPreviousGoogleSession()).toBe(true);

      signOutGoogle();
      expect(isGoogleSignedIn()).toBe(false);
      expect(hasPreviousGoogleSession()).toBe(false);
    });
  });

  describe('automatic silent refresh and retry', () => {
    it('silently refreshes with prompt=none and retries listDriveCharacters once on 401', async () => {
      const { setAccessToken, initGoogleAuth, listDriveCharacters, isGoogleSignedIn } = await loadDriveService();

      setAccessToken('stale_token', 3600);
      const { requestAccessToken } = setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          client.callback({ access_token: 'refreshed_token_401', expires_in: 3600 });
        }
      });

      const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const auth = getAuthHeader(init);
        if (auth === 'Bearer refreshed_token_401') {
          return createJsonResponse({
            files: [
              {
                id: 'drive_1',
                name: 'frostmark_char_aldric.json',
                modifiedTime: '2026-01-01T12:00:00Z',
                appProperties: { characterName: 'Aldric', race: 'Human', level: '4' },
              },
            ],
          });
        }
        return createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized');
      });
      vi.stubGlobal('fetch', fetchMock);

      await initGoogleAuth();
      const characters = await listDriveCharacters();

      expect(requestAccessToken).toHaveBeenCalledTimes(1);
      expect(requestAccessToken).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'none' }));
      expect(characters).toHaveLength(1);
      expect(characters[0].characterName).toBe('Aldric');
      expect(isGoogleSignedIn()).toBe(true);
    });

    it('proactively refreshes an expired token before calling Drive when a previous session exists', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

      const { setAccessToken, initGoogleAuth, listDriveCharacters, isGoogleSignedIn, hasPreviousGoogleSession } =
        await loadDriveService();

      setAccessToken('expired_token', 60);
      vi.advanceTimersByTime(61_000);
      expect(isGoogleSignedIn()).toBe(false);
      expect(hasPreviousGoogleSession()).toBe(true);

      const { requestAccessToken } = setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          client.callback({ access_token: 'proactive_fresh_token', expires_in: 3600 });
        }
      });

      const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        expect(getAuthHeader(init)).toBe('Bearer proactive_fresh_token');
        return createJsonResponse({
          files: [
            {
              id: 'drive_2',
              name: 'frostmark_char_lyra.json',
              modifiedTime: '2026-01-01T12:00:00Z',
              appProperties: { characterName: 'Lyra', race: 'Elf', level: '5' },
            },
          ],
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      await initGoogleAuth();
      const characters = await listDriveCharacters();

      expect(requestAccessToken).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'none' }));
      expect(characters.map((c) => c.characterName)).toEqual(['Lyra']);
      expect(isGoogleSignedIn()).toBe(true);
    });

    it('silently refreshes and retries on 401 across saveToDriveAppData, loadFromDriveAppData, and deleteFromDriveAppData', async () => {
      const {
        setAccessToken,
        initGoogleAuth,
        saveToDriveAppData,
        loadFromDriveAppData,
        deleteFromDriveAppData,
      } = await loadDriveService();

      let refreshCount = 0;
      const { requestAccessToken } = setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          refreshCount += 1;
          client.callback({ access_token: `fresh_token_${refreshCount}`, expires_in: 3600 });
        }
      });

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const auth = getAuthHeader(init);
        if (auth === 'Bearer initial_stale') {
          return createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized');
        }
        if (url.includes('/upload/drive/v3/files') && auth === 'Bearer fresh_token_1') {
          return createJsonResponse({
            id: 'saved_drive_id',
            name: 'frostmark_char_hero.json',
            modifiedTime: '2026-01-01T12:00:00Z',
          });
        }
        if (auth === 'Bearer fresh_token_1' && url.includes('alt=media')) {
          return createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized');
        }
        if (url.includes('alt=media') && auth === 'Bearer fresh_token_2') {
          return createJsonResponse({ ...DEFAULT_CHARACTER, identity: { characterName: 'Loaded Hero', level: 2 } });
        }
        if (auth === 'Bearer fresh_token_2' && init?.method === 'DELETE') {
          return createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized');
        }
        if (init?.method === 'DELETE' && auth === 'Bearer fresh_token_3') {
          return new Response(null, { status: 204, statusText: 'No Content' });
        }
        return createJsonResponse({ error: 'unexpected request' }, 500, 'Server Error');
      });
      vi.stubGlobal('fetch', fetchMock);

      await initGoogleAuth();

      setAccessToken('initial_stale', 3600);
      const savedMeta = await saveToDriveAppData({
        ...DEFAULT_CHARACTER,
        identity: { characterName: 'Hero', level: 2 },
      });
      expect(savedMeta.driveFileId).toBe('saved_drive_id');

      const loadedState = await loadFromDriveAppData('saved_drive_id');
      expect(loadedState.identity?.characterName).toBe('Loaded Hero');

      await expect(deleteFromDriveAppData('saved_drive_id')).resolves.toBeUndefined();
      expect(requestAccessToken).toHaveBeenCalledTimes(3);
    });

    it('passes known login_hint during silent refresh', async () => {
      const { initGoogleAuth, requestGoogleSignIn, listDriveCharacters } = await loadDriveService();

      const { requestAccessToken } = setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          client.callback({ access_token: 'silent_token_with_hint', expires_in: 3600 });
        } else {
          client.callback({ access_token: 'interactive_token', expires_in: 3600 });
        }
      });

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const auth = getAuthHeader(init);
        if (url.includes('drive/v3/about')) {
          return createJsonResponse({ user: { emailAddress: 'hero@frostmark.test' } });
        }
        if (auth === 'Bearer interactive_token') {
          return createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized');
        }
        if (auth === 'Bearer silent_token_with_hint') {
          return createJsonResponse({ files: [] });
        }
        return createJsonResponse({ error: 'unexpected' }, 500);
      });
      vi.stubGlobal('fetch', fetchMock);

      await initGoogleAuth();
      await requestGoogleSignIn();
      await listDriveCharacters();

      expect(requestAccessToken).toHaveBeenLastCalledWith(
        expect.objectContaining({
          prompt: 'none',
          login_hint: 'hero@frostmark.test',
        })
      );
    });

    it('deduplicates concurrent Drive calls into a single silent refresh request', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

      const { setAccessToken, initGoogleAuth, listDriveCharacters, loadFromDriveAppData } = await loadDriveService();

      setAccessToken('expired_concurrent_token', 60);
      vi.advanceTimersByTime(61_000);

      const { requestAccessToken } = setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          queueMicrotask(() => {
            client.callback({ access_token: 'shared_refreshed_token', expires_in: 3600 });
          });
        }
      });

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const auth = getAuthHeader(init);
        if (auth !== 'Bearer shared_refreshed_token') {
          return createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized');
        }
        if (url.includes('alt=media')) {
          return createJsonResponse({ ...DEFAULT_CHARACTER, identity: { characterName: 'Aldric', level: 4 } });
        }
        return createJsonResponse({
          files: [
            {
              id: 'drive_1',
              name: 'frostmark_char_aldric.json',
              modifiedTime: '2026-01-01T12:00:00Z',
              appProperties: { characterName: 'Aldric', race: 'Human', level: '4' },
            },
          ],
        });
      });
      vi.stubGlobal('fetch', fetchMock);

      await initGoogleAuth();
      const [list, loaded] = await Promise.all([listDriveCharacters(), loadFromDriveAppData('drive_1')]);

      expect(requestAccessToken).toHaveBeenCalledTimes(1);
      expect(list).toHaveLength(1);
      expect(loaded.identity?.characterName).toBe('Aldric');
    });

    it('clears expired token, preserves login_hint for reconnect, and throws session-expired error on interaction_required', async () => {
      const {
        initGoogleAuth,
        requestGoogleSignIn,
        listDriveCharacters,
        isGoogleSignedIn,
        getStoredAccessToken,
      } = await loadDriveService();

      const { requestAccessToken } = setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          client.callback({ error: 'interaction_required' });
        } else {
          client.callback({ access_token: 'interactive_token', expires_in: 3600 });
        }
      });

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('drive/v3/about')) {
          return createJsonResponse({ user: { emailAddress: 'hero@frostmark.test' } });
        }
        return createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized');
      });
      vi.stubGlobal('fetch', fetchMock);

      await initGoogleAuth();
      await requestGoogleSignIn();

      await expect(listDriveCharacters()).rejects.toThrow(/session expired/i);
      expect(requestAccessToken).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'none' }));
      expect(isGoogleSignedIn()).toBe(false);
      expect(getStoredAccessToken()).toBeNull();

      await requestGoogleSignIn();
      expect(requestAccessToken).toHaveBeenLastCalledWith(
        expect.objectContaining({
          login_hint: 'hero@frostmark.test',
        })
      );
    });

    it('clears token and throws session-expired error when silent refresh triggers error_callback popup_failed_to_open', async () => {
      const { setAccessToken, initGoogleAuth, listDriveCharacters, isGoogleSignedIn, getStoredAccessToken } =
        await loadDriveService();

      setAccessToken('stale_token', 3600);
      const { requestAccessToken } = setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          client.error_callback?.({ type: 'popup_failed_to_open' });
        }
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized'))
      );

      await initGoogleAuth();
      await expect(listDriveCharacters()).rejects.toThrow(/session expired/i);
      expect(requestAccessToken).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'none' }));
      expect(isGoogleSignedIn()).toBe(false);
      expect(getStoredAccessToken()).toBeNull();
    });

    it('explicit signOutGoogle clears token, expiration, previous session, and login_hint', async () => {
      const {
        initGoogleAuth,
        requestGoogleSignIn,
        signOutGoogle,
        getStoredAccessToken,
        isGoogleSignedIn,
        hasPreviousGoogleSession,
        listDriveCharacters,
      } = await loadDriveService();

      const { requestAccessToken } = setupGoogleOAuthMock((_opts, client) => {
        client.callback({ access_token: 'interactive_token', expires_in: 3600 });
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
          const url = String(input);
          if (url.includes('drive/v3/about')) {
            return createJsonResponse({ user: { emailAddress: 'hero@frostmark.test' } });
          }
          return createJsonResponse({ files: [] });
        })
      );

      await initGoogleAuth();
      await requestGoogleSignIn();
      signOutGoogle();

      expect(getStoredAccessToken()).toBeNull();
      expect(isGoogleSignedIn()).toBe(false);
      expect(hasPreviousGoogleSession()).toBe(false);

      requestAccessToken.mockClear();
      await expect(listDriveCharacters()).rejects.toThrow(/not authenticated/i);
      expect(requestAccessToken).not.toHaveBeenCalled();

      await requestGoogleSignIn();
      const lastCallArgs = requestAccessToken.mock.calls[requestAccessToken.mock.calls.length - 1][0];
      expect(lastCallArgs.login_hint).toBeUndefined();
    });
  });

  describe('requestGoogleSignIn error handling', () => {
    it('rejects cleanly when GIS error_callback fires with popup_closed', async () => {
      const { initGoogleAuth, requestGoogleSignIn } = await loadDriveService();

      setupGoogleOAuthMock((_opts, client) => {
        client.error_callback?.({ type: 'popup_closed' });
      });

      await initGoogleAuth();
      let safetyTimer: ReturnType<typeof setTimeout> | undefined;
      const signInWithSafetyTimeout = Promise.race([
        requestGoogleSignIn(),
        new Promise<never>((_, reject) => {
          safetyTimer = setTimeout(() => reject(new Error('requestGoogleSignIn hung after error_callback')), 500);
        }),
      ]).finally(() => {
        if (safetyTimer) clearTimeout(safetyTimer);
      });
      await expect(signInWithSafetyTimeout).rejects.toThrow(/popup_closed|closed|cancelled/i);
    });

    it('keeps freshly acquired interactive token if it supersedes an in-flight silent refresh', async () => {
      const { setAccessToken, initGoogleAuth, refreshGoogleSessionSilently, requestGoogleSignIn, getStoredAccessToken, isGoogleSignedIn } =
        await loadDriveService();

      setAccessToken('stale_token', 3600);

      setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === '') {
          client.callback({ access_token: 'fresh_interactive_token', expires_in: 3600 });
        }
        // Silent request intentionally never fires callback to simulate being superseded mid-flight
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => createJsonResponse({ user: { emailAddress: 'hero@frostmark.test' } }))
      );

      await initGoogleAuth();
      const silentPromise = refreshGoogleSessionSilently().catch((err) => err);
      const interactiveToken = await requestGoogleSignIn();
      const silentResult = await silentPromise;

      expect(interactiveToken).toBe('fresh_interactive_token');
      expect(silentResult).toBeInstanceOf(Error);
      expect(isGoogleSignedIn()).toBe(true);
      expect(getStoredAccessToken()).toBe('fresh_interactive_token');
    });

    it('rejects requestGoogleSignIn when VITE_GOOGLE_CLIENT_ID is empty or whitespace and succeeds when configured', async () => {
      for (const emptyValue of ['', '   ']) {
        vi.resetModules();
        vi.stubEnv('VITE_GOOGLE_CLIENT_ID', emptyValue);
        const { initGoogleAuth, requestGoogleSignIn } = await loadDriveService();

        setupGoogleOAuthMock((_opts, client) => {
          client.callback({ access_token: 'should_not_happen', expires_in: 3600 });
        });
        delete (window as any).__FROSTMARK_GOOGLE_CLIENT_ID__;

        await initGoogleAuth();
        await expect(requestGoogleSignIn()).rejects.toThrow(
          'Google Client ID is not configured. Please set VITE_GOOGLE_CLIENT_ID.'
        );
      }

      vi.resetModules();
      vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'configured-env-client-id');
      const { initGoogleAuth, requestGoogleSignIn } = await loadDriveService();

      const { initTokenClient } = setupGoogleOAuthMock((_opts, client) => {
        client.callback({ access_token: 'env_configured_token', expires_in: 3600 });
      });
      delete (window as any).__FROSTMARK_GOOGLE_CLIENT_ID__;

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => createJsonResponse({ user: { emailAddress: 'hero@frostmark.test' } }))
      );

      await initGoogleAuth();
      const token = await requestGoogleSignIn();

      expect(token).toBe('env_configured_token');
      expect(initTokenClient).toHaveBeenCalledWith(
        expect.objectContaining({
          client_id: 'configured-env-client-id',
        })
      );
    });
  });

  describe('HomePage session restoration and UI synchronization', () => {
    it('silently restores an expired session on mount and loads cloud characters without an error banner', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

      const { setAccessToken } = await loadDriveService();
      setAccessToken('expired_home_token', 60);
      vi.advanceTimersByTime(61_000);

      setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          client.callback({ access_token: 'restored_home_token', expires_in: 3600 });
        }
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
          if (getAuthHeader(init) === 'Bearer restored_home_token') {
            return createJsonResponse({
              files: [
                {
                  id: 'cloud_1',
                  name: 'frostmark_char_aldric.json',
                  modifiedTime: '2026-01-01T12:00:00Z',
                  appProperties: { characterName: 'Aldric', race: 'Human', level: '4' },
                },
              ],
            });
          }
          return createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized');
        })
      );

      const { HomePage } = await import('../components/HomePage');
      render(<HomePage onSelectCharacter={vi.fn()} onCreateNew={vi.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Aldric')).toBeInTheDocument();
      });

      expect(screen.getByText('☁️ Google Drive Connected')).toBeInTheDocument();
      expect(screen.queryByText('Connect Cloud Backup')).not.toBeInTheDocument();
      expect(screen.queryByText(/session expired/i)).not.toBeInTheDocument();
    });

    it('updates UI out of Google Drive Connected state and shows Connect Cloud Backup when silent refresh fails', async () => {
      const { setAccessToken } = await loadDriveService();
      setAccessToken('revoked_home_token', 3600);

      setupGoogleOAuthMock((opts, client) => {
        if (opts.prompt === 'none') {
          client.callback({ error: 'interaction_required' });
        }
      });

      vi.stubGlobal(
        'fetch',
        vi.fn(async () => createJsonResponse({ error: { code: 401 } }, 401, 'Unauthorized'))
      );

      const { HomePage } = await import('../components/HomePage');
      render(<HomePage onSelectCharacter={vi.fn()} onCreateNew={vi.fn()} />);

      await waitFor(() => {
        expect(screen.getByText('Connect Cloud Backup')).toBeInTheDocument();
      });

      expect(screen.queryByText('☁️ Google Drive Connected')).not.toBeInTheDocument();
      expect(screen.getByText(/session expired/i)).toBeInTheDocument();
    });
  });
});
