// In-memory stand-in for createRemoteUploader. Records each upload and either returns a CID or fails with one attempt record.
export function createFakeRemoteUploader({ via = 'Fake remote', serviceId = 'svc-remote', cid = 'bafyremote1', fail = false } = {}) {
  const uploads = [];
  let failing = fail;
  return {
    uploads,
    setFailure(value) {
      failing = value;
    },
    async upload(bytes) {
      uploads.push(new Uint8Array(bytes));
      if (failing) {
        return {
          ok: false,
          cid: null,
          via: null,
          serviceId: null,
          attempts: [{ id: 'fake', name: via, state: 'failed', message: 'Remote upload refused.', hint: '', httpStatus: 401, body: '' }],
        };
      }
      return { ok: true, cid, via, serviceId, attempts: [] };
    },
  };
}
