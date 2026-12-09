// Resend inbound-email webhook on Netlify. The logic lives in server/inbound.mjs, shared with the local server.
import { createForwarderFromEnv } from '../../server/inbound.mjs';

const handleInbound = createForwarderFromEnv();

export default async (req) => {
  const result = await handleInbound({
    headers: Object.fromEntries(req.headers),
    raw: await req.text(),
  });
  return new Response(JSON.stringify(result.json), {
    status: result.status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
};

export const config = {
  path: '/api/inbound-email',
  method: 'POST',
};
