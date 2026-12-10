// Forwards email sent to @stripestick.com addresses to a personal inbox.
//
// Resend receives the mail (the domain's MX record points at Resend) and calls this webhook with
// the email's ID. We fetch the full message from Resend and send it on to INBOUND_FORWARD_TO,
// from our own domain, with Reply-To set to the original sender so replies go straight back.
// Resend keeps every received email, so nothing is lost if a forward fails: it retries the webhook.
import { createHmac, timingSafeEqual } from 'node:crypto';

const RESEND_API = 'https://api.resend.com';
const REQUEST_TIMEOUT_MS = 8_000;
const SIGNATURE_TOLERANCE_S = 5 * 60;
// Resend accepts up to 40 MB per email after Base64, which adds a third. Larger attachments are
// listed in the forward instead, and stay downloadable from the Resend dashboard.
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export const MAX_WEBHOOK_BODY = 256 * 1024;

const json = (status, payload) => ({ status, json: payload });

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

// Resend signs webhooks the Svix way: HMAC-SHA256 of "id.timestamp.body", keyed with the
// Base64 part of the "whsec_" secret. The header can hold several space-separated "v1,<sig>".
export function verifyWebhook(raw, headers, secret, now = Date.now()) {
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signatures = headers['svix-signature'];
  if (!id || !timestamp || !signatures || !secret) return false;

  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(now / 1000 - seconds) > SIGNATURE_TOLERANCE_S) return false;

  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${raw}`).digest();
  return String(signatures)
    .split(' ')
    .some((entry) => {
      const [version, signature] = entry.split(',');
      if (version !== 'v1' || !signature) return false;
      const given = Buffer.from(signature, 'base64');
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
}

// "Jane Doe <jane@example.com>" -> "Jane Doe". Kept to plain characters, because it ends up in
// the From name of an email sent from our domain.
export function displayName(fromHeader, address) {
  const match = String(fromHeader || '').match(/^\s*"?([^"<]*?)"?\s*</);
  const name = (match ? match[1] : '').replace(/[^\p{L}\p{M}\p{N} .'’&-]/gu, '').trim().slice(0, 60);
  return name || String(address || '').replace(/[^\w.@+-]/g, '').slice(0, 80) || 'Unknown sender';
}

const addressOf = (from) => {
  const match = String(from).match(/<([^>]+)>/);
  return (match ? match[1] : from).trim();
};

const authFailed = (auth) => auth && (auth.dmarc === 'fail' || (auth.spf === 'fail' && auth.dkim === 'fail'));

export function buildForward(email, attachments, { forwardFrom, skipped = [] }) {
  const senderName = displayName(email.headers?.from, email.from);
  const recipients = (email.received_for?.length ? email.received_for : email.to || []).join(', ');
  const suspicious = authFailed(email.authentication);
  const notes = [
    `Sent to ${recipients} by ${email.from}`,
    ...(suspicious ? ['Warning: this sender failed email authentication checks, so it may not be who it says it is.'] : []),
    ...skipped.map((a) => `Attachment not forwarded (too large): ${a.filename}. Download it from the Resend dashboard.`),
  ];

  const text = `${notes.join('\n')}\n\n${email.text ?? ''}`;
  const banner = `<div style="font:13px/1.5 Arial,sans-serif;color:#5e6a63;border-bottom:1px solid #d9ded5;padding:0 0 8px;margin:0 0 16px">${notes
    .map(escapeHtml)
    .join('<br>')}</div>`;
  const html = email.html ? banner + email.html : undefined;

  const replyTo = email.reply_to?.length ? email.reply_to : [email.from];
  return {
    from: `"${senderName} via StripeStick" <${addressOf(forwardFrom)}>`,
    subject: `${suspicious ? '[Unverified sender] ' : ''}${email.subject || '(no subject)'}`,
    reply_to: replyTo,
    text,
    ...(html ? { html } : {}),
    ...(attachments.length ? { attachments } : {}),
  };
}

export function createForwarder({ apiKey, secret, forwardTo, forwardFrom }) {
  async function resend(pathname, init = {}) {
    const response = await fetch(`${RESEND_API}${pathname}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'stripestick-inbound/1.0',
        ...init.headers,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Resend ${init.method || 'GET'} ${pathname.split('?')[0]} failed (${response.status}): ${detail.slice(0, 300)}`);
    }
    return response.json();
  }

  async function downloadAttachments(emailId, listed) {
    if (!listed?.length) return { attachments: [], skipped: [] };
    const { data = [] } = await resend(`/emails/receiving/${emailId}/attachments?limit=100`);
    const attachments = [];
    const skipped = [];
    let total = 0;
    for (const item of data) {
      if (total + item.size > MAX_ATTACHMENT_BYTES) {
        skipped.push(item);
        continue;
      }
      const response = await fetch(item.download_url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
      if (!response.ok) throw new Error(`Attachment download failed (${response.status})`);
      const content = Buffer.from(await response.arrayBuffer());
      total += content.length;
      attachments.push({
        filename: item.filename,
        content: content.toString('base64'),
        ...(item.content_type ? { content_type: item.content_type } : {}),
        ...(item.content_id ? { content_id: item.content_id.replace(/^<|>$/g, '') } : {}),
      });
    }
    return { attachments, skipped };
  }

  async function forward(emailId) {
    // "cid" keeps inline images as attachments, because Gmail won't show data: URI images.
    const email = await resend(`/emails/receiving/${encodeURIComponent(emailId)}?html_format=cid`);
    const { attachments, skipped } = await downloadAttachments(encodeURIComponent(emailId), email.attachments);
    const message = buildForward(email, attachments, { forwardFrom, skipped });
    await resend('/emails', {
      method: 'POST',
      // Resend retries webhooks, so the same email can arrive twice. This makes the second send a no-op.
      headers: { 'Idempotency-Key': `forward-${emailId}` },
      body: JSON.stringify({ to: [forwardTo], ...message }),
    });
  }

  // Returns { status, json } for the host to send. A 5xx makes Resend retry later.
  return async function handleInbound({ headers, raw }) {
    if (!apiKey || !secret || !forwardTo || !forwardFrom) {
      console.error('Inbound email skipped: RESEND_API_KEY, RESEND_WEBHOOK_SECRET, INBOUND_FORWARD_TO and EMAIL_FROM must be set.');
      return json(503, { error: 'Not configured.' });
    }
    if (Buffer.byteLength(raw) > MAX_WEBHOOK_BODY) return json(413, { error: 'Too large.' });
    if (!verifyWebhook(raw, headers, secret)) return json(401, { error: 'Invalid signature.' });

    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      return json(400, { error: 'Unreadable.' });
    }
    if (event.type !== 'email.received') return json(200, { ignored: event.type });
    const emailId = event.data?.email_id;
    if (typeof emailId !== 'string' || !emailId) return json(400, { error: 'Missing email_id.' });

    try {
      await forward(emailId);
      return json(200, { forwarded: true });
    } catch (err) {
      console.error('Inbound email forward failed:', err.message);
      return json(502, { error: 'Forward failed.' });
    }
  };
}

export const createForwarderFromEnv = () =>
  createForwarder({
    apiKey: process.env.RESEND_API_KEY,
    secret: process.env.RESEND_WEBHOOK_SECRET,
    forwardTo: process.env.INBOUND_FORWARD_TO || process.env.SIGNUP_NOTIFY_EMAIL,
    forwardFrom: process.env.INBOUND_FROM || process.env.EMAIL_FROM,
  });
