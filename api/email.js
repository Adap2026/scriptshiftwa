// api/email/unsubscribe.js
// ScriptShift WA – email unsubscribe endpoint (Vercel serverless function)
//
// GET  /api/email/unsubscribe?token=<uuid>  -> shows a confirmation page with a button
// POST /api/email/unsubscribe?token=<uuid>  -> sets profiles.marketing_opt_in = false
//
// Why GET doesn't unsubscribe straight away: some email security scanners open every
// link in an email automatically. Requiring a button press (POST) stops people being
// unsubscribed by a scanner. Mail apps' one-click "Unsubscribe" buttons send a POST,
// so they work without the page.
//
// Only marketing email is affected. Account and shift emails keep arriving.
//
// Needs these Vercel environment variables (server-side only):
//   SUPABASE_URL               e.g. https://ageszwwbtawphfmtmrfj.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY  the service_role key (never expose to the browser)

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function page(title, bodyHtml) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} | ScriptShift WA</title>
<style>
  body { margin: 0; font-family: -apple-system, Segoe UI, Roboto, Arial, sans-serif;
         background: #f5f3ef; color: #2b2b2b; }
  .card { max-width: 480px; margin: 12vh auto; background: #fff; border-radius: 12px;
          padding: 32px 28px; box-shadow: 0 2px 12px rgba(0,0,0,.08); }
  h1 { font-size: 22px; margin: 0 0 12px; color: #333; }
  p { line-height: 1.5; margin: 0 0 16px; }
  button { background: #e8a33d; color: #222; border: 0; border-radius: 8px;
           padding: 12px 20px; font-size: 16px; font-weight: 600; cursor: pointer; }
  button:hover { background: #d8922c; }
  a { color: #b7741a; }
  .small { font-size: 13px; color: #777; margin-top: 24px; }
</style>
</head>
<body><div class="card">${bodyHtml}
<p class="small">ScriptShift Technologies Pty Ltd · ABN 21 698 500 542</p>
</div></body></html>`;
}

function send(res, status, title, bodyHtml) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).send(page(title, bodyHtml));
}

async function optOut(token) {
  const url =
    `${SUPABASE_URL}/rest/v1/profiles` +
    `?email_unsubscribe_token=eq.${encodeURIComponent(token)}`;
  const r = await fetch(url, {
    method: 'PATCH',
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ marketing_opt_in: false }),
  });
  if (!r.ok) throw new Error(`Supabase ${r.status}: ${await r.text()}`);
  const rows = await r.json();
  return rows.length; // 0 = no profile has this token
}

export default async function handler(req, res) {
  const token = String((req.query && req.query.token) || '');

  if (!UUID_RE.test(token)) {
    return send(res, 400, 'Invalid link',
      `<h1>This link isn't valid</h1>
       <p>Please use the unsubscribe link from your most recent ScriptShift WA email,
       or reply to that email and we'll remove you.</p>`);
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    const action = `/api/email/unsubscribe?token=${encodeURIComponent(token)}`;
    return send(res, 200, 'Unsubscribe',
      `<h1>Unsubscribe from ScriptShift WA updates?</h1>
       <p>You'll stop receiving news and tips. Emails about your account and
       your shifts will still arrive.</p>
       <form method="POST" action="${action}">
         <button type="submit">Unsubscribe</button>
       </form>`);
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).end();
  }

  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('unsubscribe: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
    return send(res, 500, 'Something went wrong',
      `<h1>Something went wrong</h1>
       <p>Please try again later, or reply to any ScriptShift WA email and we'll remove you.</p>`);
  }

  try {
    const matched = await optOut(token);
    if (matched === 0) {
      return send(res, 404, 'Link not found',
        `<h1>We couldn't find this subscription</h1>
         <p>It may already have been removed. If you keep getting updates, reply to
         one of our emails and we'll take you off the list.</p>`);
    }
    return send(res, 200, 'Unsubscribed',
      `<h1>You're unsubscribed</h1>
       <p>You won't receive ScriptShift WA news and tips any more. Emails about your
       account and your shifts will still arrive.</p>
       <p><a href="https://www.scriptshiftwa.com.au">Back to ScriptShift WA</a></p>`);
  } catch (err) {
    console.error('unsubscribe failed:', err);
    return send(res, 500, 'Something went wrong',
      `<h1>Something went wrong</h1>
       <p>Please try again in a few minutes, or reply to any ScriptShift WA email
       and we'll remove you.</p>`);
  }
}
