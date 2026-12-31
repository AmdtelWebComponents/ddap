// Device-only storage settings in localStorage. R2 keys stay in this browser and never enter the vault or the build.
import { createR2Store, isR2Endpoint } from './r2-store.js';

export const STORAGE_SETTINGS_KEY = 'closeby-storage-settings';
export const R2_DEFAULT_REGION = 'auto';
export const STORAGE_CHOICES = Object.freeze([
  { id: 'r2', label: 'Cloudflare R2', recommended: true },
  { id: 'ipfs', label: 'IPFS node', recommended: false },
  { id: 'local-only', label: 'Local only', recommended: false },
]);
const BACKEND_IDS = STORAGE_CHOICES.map((choice) => choice.id);
const R2_FIELDS = ['endpoint', 'region', 'bucket', 'accessKeyId', 'secretAccessKey'];
const BUCKET_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

export function defaultStorageSettings() {
  return { backend: 'r2', r2: { endpoint: '', region: R2_DEFAULT_REGION, bucket: '', accessKeyId: '', secretAccessKey: '' } };
}

/** Reads saved settings; anything unusable falls back to the defaults. */
export function readStorageSettings(storage = globalThis.localStorage) {
  const defaults = defaultStorageSettings();
  const raw = storage?.getItem(STORAGE_SETTINGS_KEY);
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw);
    const r2 = { ...defaults.r2 };
    for (const field of R2_FIELDS) {
      if (typeof parsed?.r2?.[field] === 'string') r2[field] = parsed.r2[field];
    }
    return { backend: BACKEND_IDS.includes(parsed?.backend) ? parsed.backend : defaults.backend, r2 };
  } catch {
    return defaults;
  }
}

/** @param {{ backend: unknown, r2: unknown }} settings */
export function writeStorageSettings(settings, storage = globalThis.localStorage) {
  if (!storage) throw new Error('Local storage is not available in this browser.');
  storage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
}

/**
 * Validates form input before saving. An empty secret keeps the one already saved. R2 fields are checked only when R2 is the chosen backend.
 * @param {{ backend?: unknown, r2?: Record<string, unknown> }} input
 * @param {ReturnType<typeof defaultStorageSettings>} current
 */
export function normalizeStorageSettings(input, current = defaultStorageSettings()) {
  const backend = String(input?.backend ?? '');
  if (!BACKEND_IDS.includes(backend)) throw new Error('Choose a storage backend.');
  const field = (name) => String(input?.r2?.[name] ?? '').trim();
  const r2 = {
    endpoint: field('endpoint').replace(/\/+$/, ''),
    region: field('region') || R2_DEFAULT_REGION,
    bucket: field('bucket'),
    accessKeyId: field('accessKeyId'),
    secretAccessKey: field('secretAccessKey') || current.r2.secretAccessKey,
  };
  if (backend === 'r2') validateR2(r2);
  return { backend, r2 };
}

function validateR2(r2) {
  let url;
  try {
    url = new URL(r2.endpoint);
  } catch {
    throw new Error('Enter the R2 S3 endpoint, for example https://<account-id>.r2.cloudflarestorage.com.');
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
    throw new Error('The R2 endpoint must be https and contain only the account host.');
  }
  if (!isR2Endpoint(r2.endpoint)) throw new Error('The R2 endpoint must be a *.r2.cloudflarestorage.com address.');
  if (!BUCKET_PATTERN.test(r2.bucket)) throw new Error('Enter the bucket name: 3 to 63 lowercase letters, digits, or hyphens.');
  if (!r2.accessKeyId) throw new Error('Enter the R2 access key ID.');
  if (!r2.secretAccessKey) throw new Error('Enter the R2 secret access key.');
}

function isR2Ready(r2) {
  return Boolean(isR2Endpoint(r2.endpoint) && BUCKET_PATTERN.test(r2.bucket) && r2.accessKeyId && r2.secretAccessKey);
}

/** Summary for the settings panel. Never includes secrets. */
export function describeStorage(settings) {
  const label = STORAGE_CHOICES.find((choice) => choice.id === settings.backend)?.label ?? settings.backend;
  if (settings.backend !== 'r2') return { backend: settings.backend, label, ready: true, reason: '' };
  const ready = isR2Ready(settings.r2);
  return { backend: 'r2', label, ready, reason: ready ? '' : 'Not set up yet. Saving fails until the R2 fields are filled in.' };
}

/**
 * Service configuration for these settings. R2 gets a store only when every field is present.
 * @param {ReturnType<typeof defaultStorageSettings>} settings
 * @param {{ fetchFn?: (request: Request) => Promise<Response> }} [options]
 */
export function storageConfigFrom(settings, { fetchFn } = {}) {
  if (settings.backend !== 'r2' || !isR2Ready(settings.r2)) return { backend: settings.backend, objectStore: null };
  const { endpoint, bucket, region, accessKeyId, secretAccessKey } = settings.r2;
  return { backend: 'r2', objectStore: createR2Store({ endpoint, bucket, region, accessKeyId, secretAccessKey, fetchFn }) };
}
