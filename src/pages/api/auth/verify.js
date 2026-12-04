// Phase 2 stub. Full CIP-8 verification against the ledger needs a Cardano node RPC call, deferred to Phase 3+.
export const prerender = false;

const FIELDS = ['address', 'message', 'signature', 'key'];

export async function POST({ request }) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'invalid_request' }, { status: 400, headers: { 'cache-control': 'no-store' } });
  }
  if (!body || FIELDS.some((field) => typeof body[field] !== 'string')) {
    return Response.json({ error: 'invalid_request' }, { status: 400, headers: { 'cache-control': 'no-store' } });
  }
  return Response.json(
    { status: 'pending_verification' },
    { status: 202, headers: { 'cache-control': 'no-store' } },
  );
}
