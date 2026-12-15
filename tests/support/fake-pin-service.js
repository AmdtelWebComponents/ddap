// Fake IPFS Pinning Service: checks the bearer token and keeps pin requests in memory.
export function createFakePinService({ token = 'test-token', initialStatus = 'queued', endpoint = 'https://pins.test/psa' } = {}) {
  const pins = new Map();
  let counter = 0;
  let unreachable = false;
  let failure = null;

  const json = (body, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

  const fetchFn = async (url, init = {}) => {
    if (unreachable) throw new TypeError('fetch failed');
    if (failure) return new Response(failure.body ?? '', { status: failure.status });
    if (init.headers?.Authorization !== `Bearer ${token}`) return json({ error: 'unauthorized' }, 401);

    const { pathname, searchParams } = new URL(url);
    const method = init.method ?? 'GET';
    const requestId = pathname.match(/\/pins\/([^/]+)$/)?.[1];

    if (method === 'POST' && pathname.endsWith('/pins')) {
      const { cid } = JSON.parse(init.body);
      const requestid = `req-${++counter}`;
      pins.set(requestid, { requestid, cid, status: initialStatus });
      return json({ requestid, status: initialStatus, pin: { cid } }, 202);
    }
    if (method === 'GET' && pathname.endsWith('/pins')) {
      const cid = searchParams.get('cid');
      const results = [...pins.values()].filter((pin) => pin.cid === cid);
      return json({ count: results.length, results });
    }
    if (method === 'DELETE' && requestId) {
      if (!pins.delete(requestId)) return json({ error: 'not found' }, 404);
      return new Response(null, { status: 202 });
    }
    return json({ error: 'not found' }, 404);
  };

  return {
    fetchFn,
    endpoint,
    token,
    pins: () => [...pins.values()],
    setUnreachable(value) {
      unreachable = value;
    },
    /** Forces every request to return this status and body; pass null to clear. */
    setFailure(value) {
      failure = value;
    },
  };
}
