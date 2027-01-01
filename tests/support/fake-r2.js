// In-memory stand-in for the Cloudflare R2 S3 API. Refuses any request that is not SigV4-signed.
export function createFakeR2() {
  const objects = new Map();
  const requests = [];
  let rejectWrites = false;

  async function fetchFn(request) {
    requests.push({ method: request.method, url: request.url, authorization: request.headers.get('authorization') });
    if (!request.headers.get('authorization')?.startsWith('AWS4-HMAC-SHA256 ')) {
      return new Response('Missing signature', { status: 403 });
    }
    if (request.method === 'PUT') {
      if (rejectWrites) return new Response('Access denied', { status: 403 });
      objects.set(request.url, new Uint8Array(await request.arrayBuffer()));
      return new Response(null, { status: 200 });
    }
    if (request.method === 'GET') {
      const bytes = objects.get(request.url);
      return bytes ? new Response(bytes, { status: 200 }) : new Response('Not found', { status: 404 });
    }
    if (request.method === 'DELETE') {
      const existed = objects.delete(request.url);
      return new Response(null, { status: existed ? 204 : 404 });
    }
    return new Response(null, { status: 405 });
  }

  return {
    fetchFn,
    objects,
    requests,
    setRejectWrites(value) {
      rejectWrites = value;
    },
  };
}
