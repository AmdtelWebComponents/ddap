// Raw-bytes uploads for the encrypted vault packet. Used only when the local Kubo node is missing or rejects the write.
// Pin-by-CID (PSA) services cannot create a CID from bytes, so they are not used here.
import { readPinServices } from './pin-settings.js';
import { excerpt, failureRecord, hintForFailure, PinServiceError } from './pinning-service.js';

const TIMEOUT_MS = 60000;
export const PINATA_UPLOAD_URL = 'https://uploads.pinata.cloud/v3/files';
export const PINATA_GROUP_NAME = 'closeby-vault';
const PINATA_GROUPS_URL = 'https://api.pinata.cloud/v3/groups/public';
const PINATA_UPLOAD_AUTH_HINT = 'Pinata rejected the upload token. Pinning-only keys cannot upload. Create a Pinata API key with Files write permission and paste its JWT here.';

const UNSUPPORTED_HOSTS = {
  'api.filebase.io': 'Filebase uploads use its S3 API (SigV4 with an access key and secret), which this app does not support yet. Pinning by CID still works.',
};

/** Returns the vault group's id, creating the group if needed. Null when the group cannot be read or created. */
async function pinataGroupId({ token, fetchFn }) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  try {
    const listed = await fetchFn(`${PINATA_GROUPS_URL}?name=${encodeURIComponent(PINATA_GROUP_NAME)}`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (listed.ok) {
      const json = await listed.json();
      const match = (json?.groups ?? []).find((group) => group.name === PINATA_GROUP_NAME);
      if (match?.id) return match.id;
    }
    const created = await fetchFn(PINATA_GROUPS_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: PINATA_GROUP_NAME }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!created.ok) return null;
    return (await created.json())?.data?.id ?? null;
  } catch {
    return null;
  }
}

/** Uploads the packet as a public file in the vault group and returns its CID. Docs: POST /v3/files, Bearer JWT, multipart fields file, network, cid_version, group. */
async function uploadToPinata({ token, bytes, fetchFn }) {
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'application/octet-stream' }), 'vault.enc');
  form.append('network', 'public');
  form.append('cid_version', 'v1');
  const groupId = await pinataGroupId({ token, fetchFn });
  if (groupId) form.append('group', groupId);

  let response;
  try {
    response = await fetchFn(PINATA_UPLOAD_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new PinServiceError({
      message: timedOut ? 'The upload timed out.' : 'The upload service could not be reached.',
      hint: timedOut ? 'Try again later.' : 'Check the token and your connection. Browsers also report CORS blocks this way.',
    });
  }

  if (!response.ok) {
    const body = excerpt(await response.text().catch(() => ''));
    const authFailed = response.status === 401 || response.status === 403;
    throw new PinServiceError({
      message: `The upload service returned HTTP ${response.status}.`,
      status: response.status,
      body,
      hint: authFailed ? PINATA_UPLOAD_AUTH_HINT : hintForFailure(response.status, body),
    });
  }

  const json = await response.json().catch(() => null);
  const cid = json?.data?.cid;
  if (typeof cid !== 'string' || cid.length === 0) {
    throw new PinServiceError({ message: 'The upload service did not return a CID.', body: excerpt(JSON.stringify(json)) });
  }
  return cid;
}

/** @returns {{ upload: Function } | { unsupported: string }} */
function adapterFor(endpoint) {
  const host = new URL(endpoint).hostname;
  if (host === 'api.pinata.cloud') return { upload: uploadToPinata };
  return { unsupported: UNSUPPORTED_HOSTS[host] ?? 'No raw upload is available for this service. Pinning by CID still works.' };
}

/**
 * Tries each enabled service in list order and returns the first successful upload. Never throws.
 * @param {{ readServices?: () => Array<{ id: string, name: string, endpoint: string, token: string, enabled: boolean }>, fetchFn?: typeof fetch }} [options]
 * @returns {{ upload(bytes: Uint8Array): Promise<{ ok: boolean, cid: string | null, via: string | null, serviceId: string | null, attempts: Array<object> }> }}
 */
export function createRemoteUploader({ readServices = () => readPinServices(), fetchFn = fetch } = {}) {
  return {
    async upload(bytes) {
      const attempts = [];
      for (const service of readServices().filter((entry) => entry.enabled)) {
        const adapter = adapterFor(service.endpoint);
        if (adapter.unsupported) {
          attempts.push({ id: service.id, name: service.name, state: 'skipped', message: adapter.unsupported, hint: '', httpStatus: null, body: '' });
          continue;
        }
        try {
          const cid = await adapter.upload({ token: service.token, bytes, fetchFn });
          return { ok: true, cid, via: service.name, serviceId: service.id, attempts };
        } catch (error) {
          attempts.push(failureRecord(service, error));
        }
      }
      return { ok: false, cid: null, via: null, serviceId: null, attempts };
    },
  };
}
