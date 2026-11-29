import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  getAuth,
  GoogleAuthProvider,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { auth as primaryAuth } from '../lib/firebase';
import {
  buildAdministrativeDocumentDocxBlob,
  ExportAdminDocumentParams,
} from '../utils/documentExportUtils';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/documents',
] as const;

export interface GoogleWorkspaceAccount {
  email: string;
  displayName: string;
  photoURL?: string;
}

export interface GoogleWorkspaceStatus {
  connected: boolean;
  account: GoogleWorkspaceAccount | null;
}

export interface GoogleDocResult {
  docId: string;
  docUrl: string;
  docName: string;
}

const WORKSPACE_APP_NAME = 'SiakadGoogleWorkspace';
let workspaceAuthPromise: Promise<Auth> | null = null;
let isSigningIn = false;

// Strictly in-memory OAuth token cache (NEVER persisted to localStorage/sessionStorage)
let cachedAccessToken: string | null = null;
let cachedAccount: GoogleWorkspaceAccount | null = null;

type StatusListener = (status: GoogleWorkspaceStatus) => void;
const listeners = new Set<StatusListener>();

function emitStatus(): void {
  const snapshot = getGoogleWorkspaceStatus();
  listeners.forEach((fn) => fn(snapshot));
}

function clearMemorySession(): void {
  cachedAccessToken = null;
  cachedAccount = null;
  emitStatus();
}

// Clear Google Workspace token whenever the primary SIAKAD user signs out
onAuthStateChanged(primaryAuth, (primaryUser) => {
  if (!primaryUser && (cachedAccessToken || cachedAccount)) {
    clearMemorySession();
  }
});

async function getWorkspaceAuth(): Promise<Auth> {
  if (!workspaceAuthPromise) {
    workspaceAuthPromise = (async () => {
      const wsApp = getApps().some((a) => a.name === WORKSPACE_APP_NAME)
        ? getApp(WORKSPACE_APP_NAME)
        : initializeApp(firebaseConfig, WORKSPACE_APP_NAME);
      const wsAuth = getAuth(wsApp);
      await setPersistence(wsAuth, inMemoryPersistence);
      onAuthStateChanged(wsAuth, (user) => {
        if (!user && !isSigningIn) {
          clearMemorySession();
        }
      });
      return wsAuth;
    })();
  }
  return workspaceAuthPromise;
}

export function getGoogleWorkspaceStatus(): GoogleWorkspaceStatus {
  return {
    connected: Boolean(cachedAccessToken && cachedAccount),
    account: cachedAccount,
  };
}

export function subscribeGoogleWorkspaceAuth(listener: StatusListener): () => void {
  listeners.add(listener);
  listener(getGoogleWorkspaceStatus());
  return () => {
    listeners.delete(listener);
  };
}

export async function connectGoogleWorkspaceAccount(): Promise<GoogleWorkspaceAccount> {
  const wsAuth = await getWorkspaceAuth();
  const provider = new GoogleAuthProvider();
  WORKSPACE_SCOPES.forEach((scope) => provider.addScope(scope));
  provider.setCustomParameters({
    prompt: 'select_account',
  });

  try {
    isSigningIn = true;
    const result = await signInWithPopup(wsAuth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Token akses Google Docs tidak ditemukan. Silakan coba masuk kembali.');
    }

    cachedAccessToken = credential.accessToken;
    cachedAccount = {
      email: result.user.email || 'Akun Google Terhubung',
      displayName: result.user.displayName || result.user.email || 'Pengguna Google',
      photoURL: result.user.photoURL || undefined,
    };
    emitStatus();
    return cachedAccount;
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'auth/popup-closed-by-user') {
      throw new Error('Jendela login Google ditutup sebelum selesai.');
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Popup login Google diblokir peramban. Izinkan popup untuk situs ini lalu coba lagi.'
      );
    }
    throw err instanceof Error ? err : new Error('Gagal menghubungkan akun Google Docs.');
  } finally {
    isSigningIn = false;
  }
}

export async function disconnectGoogleWorkspaceAccount(): Promise<void> {
  try {
    const wsAuth = await getWorkspaceAuth();
    await wsAuth.signOut();
  } catch {
    // Ignore sign-out errors
  } finally {
    clearMemorySession();
  }
}

function requireAccessToken(): string {
  if (!cachedAccessToken) {
    throw new Error('Silakan hubungkan akun Google terlebih dahulu untuk mengedit di Google Docs.');
  }
  return cachedAccessToken;
}

async function handleGoogleApiError(res: Response, fallbackMessage: string): Promise<never> {
  if (res.status === 401) {
    clearMemorySession();
    throw new Error(
      'Sesi Google Docs telah berakhir. Silakan klik "Sign in with Google" untuk menghubungkan ulang.'
    );
  }
  let detail = '';
  try {
    const json = (await res.json()) as { error?: { message?: string } };
    detail = json?.error?.message || '';
  } catch {
    // ignore json parse failure
  }
  throw new Error(detail ? `${fallbackMessage} (${detail})` : fallbackMessage);
}

/**
 * Menerapkan ukuran kertas resmi A4 (210mm x 297mm) dan margin tata naskah dinas
 * (kiri 2.5cm, atas/kanan/bawah 2.0cm) via Google Docs API agar format selalu rapi.
 */
async function enforceFormalA4PageStyle(docId: string, accessToken: string): Promise<void> {
  try {
    await fetch(`https://docs.googleapis.com/v1/documents/${encodeURIComponent(docId)}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          {
            updateDocumentStyle: {
              documentStyle: {
                pageSize: {
                  width: { magnitude: 595.28, unit: 'PT' },
                  height: { magnitude: 841.89, unit: 'PT' },
                },
                marginTop: { magnitude: 56.7, unit: 'PT' },
                marginBottom: { magnitude: 56.7, unit: 'PT' },
                marginRight: { magnitude: 56.7, unit: 'PT' },
                marginLeft: { magnitude: 70.87, unit: 'PT' },
              },
              fields: 'pageSize,marginTop,marginBottom,marginRight,marginLeft',
            },
          },
        ],
      }),
    });
  } catch {
    // Non-fatal: dokumen tetap berhasil dibuat dengan margin dari .docx
  }
}

/**
 * Mengunggah dokumen surat berformat resmi (.docx dengan Kop Surat, logo, tabel, dan TTD)
 * ke Google Drive sebagai dokumen Google Docs asli yang langsung siap diedit.
 */
export async function createFormattedGoogleDocFromLetter(
  params: ExportAdminDocumentParams
): Promise<GoogleDocResult> {
  const accessToken = requireAccessToken();
  const { blob, docTitle } = await buildAdministrativeDocumentDocxBlob(params);

  const boundary = `siakad_gdocs_${Date.now().toString(36)}`;
  const metadata = {
    name: docTitle,
    mimeType: 'application/vnd.google-apps.document',
  };

  const multipartBody = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!uploadRes.ok) {
    await handleGoogleApiError(uploadRes, 'Gagal membuat dokumen di Google Docs');
  }

  const created = (await uploadRes.json()) as {
    id?: string;
    name?: string;
    webViewLink?: string;
  };
  const docId = String(created.id || '').trim();
  if (!docId) {
    throw new Error('Google Drive tidak mengembalikan ID dokumen.');
  }

  await enforceFormalA4PageStyle(docId, accessToken);

  return {
    docId,
    docName: created.name || docTitle,
    docUrl: created.webViewLink || `https://docs.google.com/document/d/${docId}/edit`,
  };
}

/**
 * Memperbarui dokumen Google Docs yang sudah tertaut dengan versi surat terbaru dari SIAKAD.
 * WAJIB dipanggil hanya setelah pengguna mengonfirmasi dialog konfirmasi secara eksplisit.
 */
export async function updateExistingGoogleDocFromLetter(
  docId: string,
  params: ExportAdminDocumentParams
): Promise<GoogleDocResult> {
  const accessToken = requireAccessToken();
  const cleanId = docId.trim();
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(cleanId)) {
    throw new Error('ID Google Docs tidak valid.');
  }

  const { blob, docTitle } = await buildAdministrativeDocumentDocxBlob(params);

  const boundary = `siakad_gdocs_patch_${Date.now().toString(36)}`;
  const metadata = {
    name: docTitle,
  };

  const multipartBody = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata),
    `\r\n--${boundary}\r\nContent-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n`,
    blob,
    `\r\n--${boundary}--`,
  ]);

  const patchRes = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(cleanId)}?uploadType=multipart&fields=id,name,webViewLink`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );

  if (!patchRes.ok) {
    await handleGoogleApiError(patchRes, 'Gagal memperbarui dokumen di Google Docs');
  }

  const updated = (await patchRes.json()) as {
    id?: string;
    name?: string;
    webViewLink?: string;
  };

  await enforceFormalA4PageStyle(cleanId, accessToken);

  return {
    docId: cleanId,
    docName: updated.name || docTitle,
    docUrl: updated.webViewLink || `https://docs.google.com/document/d/${cleanId}/edit`,
  };
}

/**
 * Membaca ulang teks paragraf dari dokumen Google Docs yang sudah diedit Admin
 * agar dapat ditinjau atau disinkronkan kembali ke Database Surat SIAKAD.
 */
export async function readGoogleDocParagraphs(
  docId: string
): Promise<{ title: string; paragraphs: string[] }> {
  const accessToken = requireAccessToken();
  const cleanId = docId.trim();
  if (!/^[a-zA-Z0-9_-]{8,128}$/.test(cleanId)) {
    throw new Error('ID Google Docs tidak valid.');
  }

  const res = await fetch(
    `https://docs.googleapis.com/v1/documents/${encodeURIComponent(cleanId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (!res.ok) {
    await handleGoogleApiError(res, 'Gagal membaca isi dokumen dari Google Docs');
  }

  const docJson = (await res.json()) as {
    title?: string;
    body?: {
      content?: Array<{
        paragraph?: {
          elements?: Array<{
            textRun?: { content?: string };
          }>;
        };
      }>;
    };
  };

  const paragraphs: string[] = [];
  for (const block of docJson.body?.content || []) {
    if (!block.paragraph?.elements) continue;
    const text = block.paragraph.elements
      .map((el) => el.textRun?.content || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) {
      paragraphs.push(text);
    }
  }

  return {
    title: docJson.title || 'Dokumen Google Docs',
    paragraphs,
  };
}
