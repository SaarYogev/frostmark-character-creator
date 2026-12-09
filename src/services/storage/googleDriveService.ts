import { CharacterState } from '../../types/Character';
import { SavedCharacterMeta } from './types';
import { extractCharacterMeta } from './localStorageService';
import { uint8ArrayToBase64, base64ToUint8Array } from './pdfStorageService';

const DRIVE_FILE_PREFIX = 'frostmark_char_';
const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();

const TOKEN_STORAGE_KEY = 'frostmark_gdrive_token';
const EXPIRES_AT_STORAGE_KEY = 'frostmark_gdrive_token_expires_at';
const WAS_CONNECTED_STORAGE_KEY = 'frostmark_gdrive_was_connected';
const LOGIN_HINT_STORAGE_KEY = 'frostmark_gdrive_login_hint';

const DEFAULT_EXPIRES_IN_SECONDS = 3600;
const TOKEN_REFRESH_BUFFER_MS = 5 * 60 * 1000;
const SILENT_REFRESH_TIMEOUT_MS = 10_000;
const GIS_SCRIPT_LOAD_TIMEOUT_MS = 8_000;
const SESSION_EXPIRED_MESSAGE = 'Google Drive session expired. Please sign in again.';

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenError {
  type: string;
  message?: string;
}

let memoryToken: string | null = null;
let memoryExpiresAt: number | null = null;
let memoryWasConnected = false;
let memoryLoginHint: string | null = null;

let tokenClient: any = null;
let globalOnTokenReceived: ((token: string) => void) | undefined;
let initAuthPromise: Promise<void> | null = null;
let inflightTokenPromise: Promise<string> | null = null;
let inflightTokenMode: 'silent' | 'interactive' | null = null;
let authEpoch = 0;
let supersedeSilentReject: ((err: Error) => void) | null = null;
let refreshTimer: ReturnType<typeof setTimeout> | null = null;
let lifecycleListenersRegistered = false;

type AuthChangeDetail = { crossTab?: boolean };
const authChangeListeners = new Set<(detail?: AuthChangeDetail) => void>();

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

function notifyAuthChange(detail?: AuthChangeDetail): void {
  authChangeListeners.forEach((listener) => {
    try {
      listener(detail);
    } catch {
      // Listener errors should not break token persistence
    }
  });
}

export function subscribeGoogleAuthChange(listener: (detail?: AuthChangeDetail) => void): () => void {
  authChangeListeners.add(listener);
  return () => {
    authChangeListeners.delete(listener);
  };
}

function getClientId(): string {
  const windowClientId =
    typeof window !== 'undefined' ? String((window as any).__FROSTMARK_GOOGLE_CLIENT_ID__ || '').trim() : '';
  return GOOGLE_CLIENT_ID || windowClientId;
}

function isGisReady(): boolean {
  return typeof window !== 'undefined' && Boolean((window as any).google?.accounts?.oauth2);
}

function getTokenExpiresAt(): number | null {
  const storage = getStorage();
  if (storage) {
    const raw = storage.getItem(EXPIRES_AT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return memoryExpiresAt;
}

function getLoginHint(): string | null {
  const storage = getStorage();
  if (storage) {
    return storage.getItem(LOGIN_HINT_STORAGE_KEY);
  }
  return memoryLoginHint;
}

function setLoginHint(email: string | null): void {
  memoryLoginHint = email;
  const storage = getStorage();
  if (!storage) return;
  if (email) {
    storage.setItem(LOGIN_HINT_STORAGE_KEY, email);
  } else {
    storage.removeItem(LOGIN_HINT_STORAGE_KEY);
  }
}

function cancelScheduledRefresh(): void {
  if (refreshTimer !== null) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

function scheduleBackgroundRefresh(expiresAt: number): void {
  cancelScheduledRefresh();
  if (typeof window === 'undefined') return;

  const delay = Math.max(0, expiresAt - Date.now() - TOKEN_REFRESH_BUFFER_MS);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    if (hasPreviousGoogleSession() && isGisReady()) {
      refreshGoogleSessionSilently().catch(() => {
        // Silent timer failure will be handled on the next API call or visibility check
      });
    }
  }, delay);
  if (typeof (refreshTimer as any)?.unref === 'function') {
    (refreshTimer as any).unref();
  }
}

function setupLifecycleListeners(): void {
  if (lifecycleListenersRegistered || typeof window === 'undefined') return;
  lifecycleListenersRegistered = true;

  const handleResume = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (hasPreviousGoogleSession() && isTokenExpiringSoon() && isGisReady()) {
      refreshGoogleSessionSilently().catch(() => {
        // Silent resume failure will surface on explicit Drive action
      });
    }
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleResume);
  }
  window.addEventListener('focus', handleResume);
  window.addEventListener('storage', (event: StorageEvent) => {
    if (
      event.key === null ||
      event.key === TOKEN_STORAGE_KEY ||
      event.key === EXPIRES_AT_STORAGE_KEY ||
      event.key === WAS_CONNECTED_STORAGE_KEY
    ) {
      const expiresAt = getTokenExpiresAt();
      if (getStoredAccessToken() && expiresAt !== null && expiresAt > Date.now()) {
        scheduleBackgroundRefresh(expiresAt);
      } else if (!getStoredAccessToken()) {
        cancelScheduledRefresh();
      }
      notifyAuthChange({ crossTab: true });
    }
  });
}

export function getStoredAccessToken(): string | null {
  /* Always read localStorage first so updates from other tabs are never shadowed by stale module memory */
  const storage = getStorage();
  if (storage) {
    const token = storage.getItem(TOKEN_STORAGE_KEY);
    memoryToken = token;
    return token;
  }
  return memoryToken;
}

export function setAccessToken(token: string | null, expiresInSeconds?: number): void {
  authEpoch += 1;
  memoryToken = token;
  const storage = getStorage();

  if (token) {
    const ttlSeconds =
      typeof expiresInSeconds === 'number' && Number.isFinite(expiresInSeconds) && expiresInSeconds > 0
        ? expiresInSeconds
        : DEFAULT_EXPIRES_IN_SECONDS;
    const expiresAt = Date.now() + ttlSeconds * 1000;
    memoryExpiresAt = expiresAt;
    memoryWasConnected = true;

    if (storage) {
      // Write metadata before token so cross-tab storage listeners observe consistent expiration state
      storage.setItem(EXPIRES_AT_STORAGE_KEY, String(expiresAt));
      storage.setItem(WAS_CONNECTED_STORAGE_KEY, 'true');
      storage.setItem(TOKEN_STORAGE_KEY, token);
    }

    scheduleBackgroundRefresh(expiresAt);
  } else {
    memoryExpiresAt = null;
    cancelScheduledRefresh();

    if (storage) {
      storage.removeItem(TOKEN_STORAGE_KEY);
      storage.removeItem(EXPIRES_AT_STORAGE_KEY);
    }
  }

  notifyAuthChange();
}

function clearExpiredToken(): void {
  /* Preserve wasConnected and login_hint so silent restore or 1-click reconnect keeps the user's account */
  setAccessToken(null);
}

export function hasPreviousGoogleSession(): boolean {
  const storage = getStorage();
  if (storage) {
    return storage.getItem(WAS_CONNECTED_STORAGE_KEY) === 'true' || Boolean(storage.getItem(TOKEN_STORAGE_KEY));
  }
  return memoryWasConnected || Boolean(memoryToken);
}

export function isGoogleSignedIn(): boolean {
  const token = getStoredAccessToken();
  if (!token) return false;
  const expiresAt = getTokenExpiresAt();
  if (expiresAt !== null && Date.now() >= expiresAt) {
    return false;
  }
  return true;
}

function isTokenExpiringSoon(): boolean {
  const token = getStoredAccessToken();
  if (!token) return true;
  const expiresAt = getTokenExpiresAt();
  if (expiresAt === null) return false;
  return Date.now() >= expiresAt - TOKEN_REFRESH_BUFFER_MS;
}

async function fetchAndStoreLoginHint(token: string): Promise<void> {
  if (getLoginHint()) return;
  try {
    const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return;
    const data = await res.json();
    const email = data?.user?.emailAddress;
    if (typeof email === 'string' && email.trim()) {
      setLoginHint(email.trim());
    }
  } catch {
    // Login hint is an optimization; failures must not block auth
  }
}

function waitForScriptLoad(script: HTMLScriptElement, onLoaded: () => void): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (failed: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      if (failed) {
        initAuthPromise = null;
      } else {
        onLoaded();
      }
      resolve();
    };

    const timeoutId = setTimeout(() => finish(true), GIS_SCRIPT_LOAD_TIMEOUT_MS);
    script.addEventListener('load', () => finish(false), { once: true });
    script.addEventListener('error', () => finish(true), { once: true });
  });
}

export function initGoogleAuth(onTokenReceived?: (token: string) => void): Promise<void> {
  if (onTokenReceived) {
    globalOnTokenReceived = onTokenReceived;
  }
  setupLifecycleListeners();

  if (typeof window === 'undefined') return Promise.resolve();

  if (isGisReady()) {
    setupTokenClient(globalOnTokenReceived);
    return Promise.resolve();
  }

  if (initAuthPromise) return initAuthPromise;

  const onLoaded = () => {
    if (isGisReady()) {
      setupTokenClient(globalOnTokenReceived);
    }
  };

  const existingScript = document.querySelector<HTMLScriptElement>(
    'script[src="https://accounts.google.com/gsi/client"]'
  );
  if (existingScript) {
    initAuthPromise = waitForScriptLoad(existingScript, onLoaded);
    return initAuthPromise;
  }

  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.defer = true;
  initAuthPromise = waitForScriptLoad(script, onLoaded);
  document.head.appendChild(script);

  return initAuthPromise;
}

function setupTokenClient(onTokenReceived?: (token: string) => void): void {
  const clientId = getClientId();
  if (!clientId || !isGisReady()) return;

  tokenClient = (window as any).google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: 'https://www.googleapis.com/auth/drive.appdata',
    callback: (resp: GoogleTokenResponse) => {
      if (resp.access_token) {
        setAccessToken(resp.access_token, resp.expires_in);
        fetchAndStoreLoginHint(resp.access_token).catch(() => {});
        if (onTokenReceived) onTokenReceived(resp.access_token);
      }
    },
  });
}

function requestTokenFromClient(mode: 'silent' | 'interactive'): Promise<string> {
  if (inflightTokenPromise) {
    if (mode === 'silent' || inflightTokenMode === 'interactive') {
      return inflightTokenPromise;
    }
    // Interactive sign-in supersedes an in-flight silent refresh so shared callbacks cannot clobber it
    if (supersedeSilentReject) {
      supersedeSilentReject(new Error('Superseded by interactive Google sign-in.'));
      supersedeSilentReject = null;
    }
  }

  const run = async (): Promise<string> => {
    if (!isGisReady()) {
      if (mode === 'silent') {
        if (initAuthPromise) {
          await initAuthPromise;
        }
        if (!isGisReady()) {
          throw new Error(SESSION_EXPIRED_MESSAGE);
        }
      } else {
        await initGoogleAuth();
      }
    }

    const clientId = getClientId();
    if (!clientId) {
      throw new Error('Google Client ID is not configured. Please set VITE_GOOGLE_CLIENT_ID.');
    }

    if (!tokenClient && isGisReady()) {
      setupTokenClient(globalOnTokenReceived);
    }

    if (!tokenClient) {
      throw new Error('Google authentication library failed to load.');
    }

    const token = await new Promise<string>((resolve, reject) => {
      let settled = false;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        if (mode === 'silent' && supersedeSilentReject === settleReject) {
          supersedeSilentReject = null;
        }
        if (tokenClient) {
          tokenClient.error_callback = undefined;
        }
      };

      const settleResolve = (value: string) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };

      const settleReject = (err: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      };

      if (mode === 'silent') {
        supersedeSilentReject = settleReject;
        timeoutId = setTimeout(() => {
          settleReject(new Error('Silent Google token refresh timed out.'));
        }, SILENT_REFRESH_TIMEOUT_MS);
      }

      tokenClient.callback = (resp: GoogleTokenResponse) => {
        if (resp.error) {
          return settleReject(new Error(resp.error_description || resp.error));
        }
        if (resp.access_token) {
          setAccessToken(resp.access_token, resp.expires_in);
          settleResolve(resp.access_token);
          return;
        }
        settleReject(new Error('No access token returned by Google.'));
      };

      tokenClient.error_callback = (err: GoogleTokenError) => {
        settleReject(new Error(err?.message || err?.type || 'Google authentication failed.'));
      };

      const requestConfig: Record<string, string> = {
        prompt: mode === 'silent' ? 'none' : '',
      };
      const hint = getLoginHint();
      if (hint) {
        requestConfig.login_hint = hint;
      }

      try {
        tokenClient.requestAccessToken(requestConfig);
      } catch (err) {
        settleReject(err instanceof Error ? err : new Error(String(err)));
      }
    });

    await fetchAndStoreLoginHint(token);
    if (mode === 'interactive' && globalOnTokenReceived) {
      globalOnTokenReceived(token);
    }
    return token;
  };

  const promise = run().finally(() => {
    if (inflightTokenPromise === promise) {
      inflightTokenPromise = null;
      inflightTokenMode = null;
    }
  });

  inflightTokenPromise = promise;
  inflightTokenMode = mode;
  return promise;
}

export function requestGoogleSignIn(): Promise<string> {
  return requestTokenFromClient('interactive');
}

export async function refreshGoogleSessionSilently(): Promise<string> {
  if (!hasPreviousGoogleSession()) {
    throw new Error('Not authenticated with Google Drive.');
  }

  const epochAtStart = authEpoch;
  try {
    return await requestTokenFromClient('silent');
  } catch {
    // Only clear token if no newer interactive sign-in or cross-tab refresh succeeded in the meantime
    if (authEpoch === epochAtStart) {
      clearExpiredToken();
    }
    throw new Error(SESSION_EXPIRED_MESSAGE);
  }
}

export function signOutGoogle(): void {
  memoryWasConnected = false;
  const storage = getStorage();
  if (storage) {
    storage.removeItem(WAS_CONNECTED_STORAGE_KEY);
  }
  setLoginHint(null);
  setAccessToken(null);
}

async function ensureValidAccessToken(): Promise<string> {
  const token = getStoredAccessToken();
  if (token && !isTokenExpiringSoon()) {
    return token;
  }

  if (hasPreviousGoogleSession()) {
    if (isGisReady() || initAuthPromise) {
      return await refreshGoogleSessionSilently();
    }
    if (token && isGoogleSignedIn()) {
      return token;
    }
    clearExpiredToken();
    throw new Error(SESSION_EXPIRED_MESSAGE);
  }

  throw new Error('Not authenticated with Google Drive.');
}

async function fetchDriveWithAuth(url: string, init: RequestInit = {}): Promise<Response> {
  const makeRequest = (authToken: string) =>
    fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${authToken}`,
      },
    });

  let token = await ensureValidAccessToken();
  let res = await makeRequest(token);

  if (res.status === 401) {
    token = await refreshGoogleSessionSilently();
    res = await makeRequest(token);
    if (res.status === 401) {
      clearExpiredToken();
      throw new Error(SESSION_EXPIRED_MESSAGE);
    }
  }

  return res;
}

export async function listDriveCharacters(): Promise<SavedCharacterMeta[]> {
  const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name%20contains%20'${DRIVE_FILE_PREFIX}'%20and%20trashed%3Dfalse&fields=files(id,name,modifiedTime,appProperties)`;

  const res = await fetchDriveWithAuth(url);
  if (!res.ok) {
    throw new Error(`Failed to list Google Drive files: ${res.statusText}`);
  }

  const data = await res.json();
  const files: any[] = Array.isArray(data?.files) ? data.files : [];

  return files.map((f) => {
    const props = f.appProperties || {};
    const fallbackName = f.name?.replace(DRIVE_FILE_PREFIX, '')?.replace('.json', '') || 'Unnamed Character';
    return {
      id: f.id,
      driveFileId: f.id,
      characterName: props.characterName || fallbackName,
      race: props.race || '—',
      level: parseInt(props.level || '1', 10),
      updatedAt: f.modifiedTime || new Date().toISOString(),
      storageType: 'cloud',
    };
  });
}

export async function saveToDriveAppData(state: CharacterState, driveFileId?: string): Promise<SavedCharacterMeta> {
  const baseMeta = extractCharacterMeta(state, driveFileId || '', 'cloud');
  const fileName = `${DRIVE_FILE_PREFIX}${baseMeta.characterName.toLowerCase().replace(/[^a-z0-9]/g, '_')}.json`;

  const metadata = {
    name: fileName,
    parents: driveFileId ? undefined : ['appDataFolder'],
    appProperties: {
      characterName: baseMeta.characterName,
      race: baseMeta.race,
      level: String(baseMeta.level),
    },
  };

  let stateToSave: any = state;
  if (state.importedPdfBytes) {
    const pdfBytesArray = state.importedPdfBytes instanceof Uint8Array
      ? state.importedPdfBytes
      : new Uint8Array(state.importedPdfBytes as ArrayBuffer);
    stateToSave = {
      ...state,
      importedPdfBase64: uint8ArrayToBase64(pdfBytesArray),
    };
    delete stateToSave.importedPdfBytes;
  }

  const fileContent = JSON.stringify(stateToSave, null, 2);
  const boundary = 'frostmark_boundary_multipart';
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const multipartRequestBody =
    delimiter +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    JSON.stringify(metadata) +
    delimiter +
    'Content-Type: application/json\r\n\r\n' +
    fileContent +
    closeDelimiter;

  const method = driveFileId ? 'PATCH' : 'POST';
  const url = driveFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${driveFileId}?uploadType=multipart&fields=id,name,modifiedTime,appProperties`
    : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,modifiedTime,appProperties`;

  const res = await fetchDriveWithAuth(url, {
    method,
    headers: {
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body: multipartRequestBody,
  });

  if (!res.ok) {
    throw new Error(`Failed to save to Google Drive: ${res.statusText}`);
  }

  const result = await res.json();
  if (!result?.id) {
    throw new Error('Invalid response received from Google Drive.');
  }
  return {
    ...baseMeta,
    id: result.id,
    driveFileId: result.id,
    updatedAt: result.modifiedTime || new Date().toISOString(),
  };
}

export async function loadFromDriveAppData(driveFileId: string): Promise<CharacterState> {
  const url = `https://www.googleapis.com/drive/v3/files/${driveFileId}?alt=media`;

  const res = await fetchDriveWithAuth(url);
  if (!res.ok) {
    throw new Error(`Failed to load character from Google Drive: ${res.statusText}`);
  }

  const data = await res.json();
  if (data && data.importedPdfBase64) {
    data.importedPdfBytes = base64ToUint8Array(data.importedPdfBase64);
  }
  return data;
}

export async function deleteFromDriveAppData(driveFileId: string): Promise<void> {
  const url = `https://www.googleapis.com/drive/v3/files/${driveFileId}`;

  const res = await fetchDriveWithAuth(url, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) {
    throw new Error(`Failed to delete character from Google Drive: ${res.statusText}`);
  }
}
