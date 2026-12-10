# StripeStick

Promotional product page and waitlist flow. Plain HTML, CSS and JavaScript in `public/`, with a small dependency-free Node server in `server/`. The guide pages are written in Markdown in `content/` and built into `public/` by `scripts/build-pages.mjs`.

## Run it

```bash
npm install
npm start
```

This builds the guide pages and serves the site at http://localhost:3000. Set `PORT` to change the port. Requires Node 18 or newer.

While writing, `npm run dev` rebuilds the pages and restarts the server whenever a file changes.

## Waitlist flow

The "Join the waitlist" buttons open a full-screen dialog, and each step has its own URL:

| URL | Step |
| --- | --- |
| `/waitlist` | Sign-up form |
| `/waitlist/questions` | Confirmation and optional questionnaire |
| `/waitlist/thanks` | Answers received |
| `/waitlist/skipped` | Questionnaire skipped |

Later steps need a sign-up in the same browser tab, so a direct visit without one goes to `/waitlist`. The server returns `index.html` for these paths, so a static host needs the same rewrites. Each URL suits analytics goals, for example counting visits to `/waitlist/questions` as conversions. Query strings such as UTM tags are kept through the flow.

1. Sign-up: email, first name and consent. `POST /api/waitlist` returns a token.
2. Optional questionnaire: `POST /api/waitlist/answers` with that token.
3. Finish: "Got it, thanks." if answers were sent (the drill-tip line uses the fault they picked), or "You're still on the list." if they skipped.

Without JavaScript the sign-up form renders at the end of the page, posts normally, and lands on `/thanks.html`.

## Third-party services

| Service | Used for | Data it receives | Configured in |
| --- | --- | --- | --- |
| [Netlify](https://www.netlify.com) | Hosting, the waitlist API function and the inbound-email webhook | Visitor requests and form submissions | `netlify.toml` and Netlify environment variables |
| Google Sheets and Apps Script | Waitlist storage | Email, first name, consent wording and questionnaire answers | `google-apps-script/Code.gs`, `GOOGLE_SHEETS_WEBHOOK_URL` and `GOOGLE_SHEETS_SECRET` |
| [Resend](https://resend.com) | Confirmation emails, sign-up alerts, and receiving and forwarding mail sent to the domain | Email and first name, and the full content of emails sent to @stripestick.com addresses | `server/email.mjs`, `server/inbound.mjs`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_FROM`, `EMAIL_REPLY_TO`, `SIGNUP_NOTIFY_EMAIL` and `INBOUND_FORWARD_TO` |
| [Microsoft Clarity](https://clarity.microsoft.com) | Session recordings, heatmaps and funnel events | Page activity, with form inputs and first names masked | `public/js/analytics.js` |
| [Google Analytics](https://analytics.google.com) | Traffic, sources and conversions | Page views and waitlist step events, with no names or emails | `public/js/analytics.js` |

Fonts and images are self-hosted. The Instagram, TikTok and YouTube links are plain links with no embeds. Adding a service that loads in the browser also means updating the security policy in both `netlify.toml` and `server/index.mjs`. Keep this table in step with the privacy policy.

## Where leads go

Sign-ups and questionnaire answers go to a Google Sheet, through a small Apps Script attached to the sheet. Each email gets one row, and questionnaire answers fill in that same row. The script creates a `Waitlist` tab with headers on first use.

Setup:

1. Create a Google Sheet, then open **Extensions > Apps Script**.
2. Replace the editor contents with [`google-apps-script/Code.gs`](google-apps-script/Code.gs) and save.
3. Generate a secret with `openssl rand -hex 32`. In **Project Settings > Script Properties**, add `SHARED_SECRET` with that value.
4. Choose **Deploy > New deployment > Web app**. Set **Execute as** to **Me** and **Who has access** to **Anyone**, then authorize it and copy the web app URL. "Anyone" only makes the URL reachable. The script rejects requests without the secret.
5. Set these environment variables on the server, then restart it:

```bash
GOOGLE_SHEETS_WEBHOOK_URL="https://script.google.com/macros/s/.../exec" GOOGLE_SHEETS_SECRET="your-secret" npm start
```

Without both variables the site still runs, but sign-ups show an error and the server logs a warning. If you edit the script later, publish it with **Deploy > Manage deployments > Edit > New version** so the URL stays the same.

The repository is public, so keep the secret and web app URL out of it. The sheet holds personal data, so limit who it's shared with.

Behind a reverse proxy, set `TRUST_PROXY=1` so rate limiting sees real client addresses.

## Confirmation emails

New sign-ups get one confirmation email through [Resend](https://resend.com), sent after their row is saved. Signing up again with the same email doesn't send another. If an email fails, the sign-up still succeeds and the failure is logged. The wording is in `server/email.mjs`.

Setup:

1. In Resend, add your domain and create an API key with sending access.
2. Add the DNS records Resend lists wherever your domain's DNS is hosted, and wait for the domain to show as verified. Also add a DMARC record if you don't have one.
3. Publish the latest `google-apps-script/Code.gs` with **Deploy > Manage deployments > Edit > New version**. Emails stay off until the sheet script reports new sign-ups.
4. Set these environment variables, in Netlify's UI or on the local server:

| Variable | Example |
| --- | --- |
| `RESEND_API_KEY` | `re_...` |
| `EMAIL_FROM` | `StripeStick <hello@yourdomain.com>` |
| `EMAIL_REPLY_TO` (optional) | A mailbox you monitor |
| `SIGNUP_NOTIFY_EMAIL` (optional) | Where to send an alert for each new sign-up |

The alert uses the same rule as the confirmation email, so repeat sign-ups don't trigger one. It's plain text with the person's email and first name. Keep the address in an environment variable, because the repository is public.

## Receiving email

Email sent to any @stripestick.com address, such as scott@stripestick.com, is forwarded to a personal inbox. There's no mailbox to run:

1. The domain's MX record points at Resend, which receives and stores each email.
2. Resend calls the webhook at `/api/inbound-email` (`netlify/functions/inbound-email.mjs`).
3. `server/inbound.mjs` checks the webhook's signature, fetches the email and its attachments from Resend, and sends it on to `INBOUND_FORWARD_TO`.

The forward comes from your own domain as "Sender Name via StripeStick", with Reply-To set to the original sender, so pressing Reply in Gmail answers them directly. A line at the top says which address it was sent to. Senders that fail SPF, DKIM or DMARC checks get `[Unverified sender]` in the subject. Attachments over 25 MB in total aren't forwarded but stay downloadable in Resend under **Emails > Receiving**.

If a forward fails, the endpoint returns an error and Resend retries over the next day. Each email is sent with an idempotency key, so a retry never forwards the same email twice.

Setup:

1. In Resend, open the domain and turn on **Enable Receiving**, then add the MX record it shows in your DNS.
2. Make sure `RESEND_API_KEY` has **Full access**. Fetching received emails needs more than sending access.
3. Deploy the site, then in Resend go to **Webhooks > Add Webhook**. Enter `https://yourdomain.com/api/inbound-email` and choose the `email.received` event.
4. Open the new webhook, copy its signing secret (`whsec_...`) and set these environment variables in Netlify, then redeploy:

| Variable | Example |
| --- | --- |
| `RESEND_WEBHOOK_SECRET` | `whsec_...` |
| `INBOUND_FORWARD_TO` | Your personal inbox. Defaults to `SIGNUP_NOTIFY_EMAIL` |
| `INBOUND_FROM` (optional) | The address forwards come from. Defaults to `EMAIL_FROM` |

Without the secret and a forwarding address, the endpoint refuses every request and Resend keeps retrying, so set both before adding the webhook, or replay failed deliveries from the webhook's page afterwards.

To reply as scott@stripestick.com from Gmail, add it under **Settings > Accounts > Send mail as**, with SMTP server `smtp.resend.com`, port 465 (SSL), username `resend` and a Resend API key as the password. Pick it in the From menu when you reply, or make it the default.

## Analytics

[Microsoft Clarity](https://clarity.microsoft.com) records sessions and heatmaps, and [Google Analytics](https://analytics.google.com) reports traffic and conversions. Each loads only once its ID is set in `public/js/analytics.js`, and neither runs on localhost. Form inputs are always masked by Clarity, and first names shown on the page are masked with `data-clarity-mask`.

In Google Analytics, keep **Page changes based on browser history events** on under Admin > Data Streams > Enhanced measurement, so each waitlist URL counts as a page view. Mark `waitlist_questionnaire` as a key event to count sign-ups.

Each waitlist step sends the same custom event to both services:

| Event | Meaning |
| --- | --- |
| `waitlist_signup` | Saw the sign-up form |
| `waitlist_questionnaire` | Signed up and reached the questions |
| `waitlist_thanks` | Submitted the questions |
| `waitlist_skipped` | Skipped the questions |

## Search and AI visibility

Besides the home page, the site has guide pages written to answer the questions golfers search for. Each is a Markdown file in `content/`, which the build turns into HTML. The built pages aren't committed, so edit the Markdown, never `public/**/index.html`. [content/README.md](content/README.md) explains how to write and add pages.

| URL | Page |
| --- | --- |
| `/drills/` | Overview of the four swing faults |
| `/drills/high-hands-at-the-top/` | Fault guide and drill |
| `/drills/across-the-line-at-the-top/` | Fault guide and drill |
| `/drills/not-enough-hip-turn/` | Fault guide and drill |
| `/drills/hips-spinning-out/` | Fault guide and drill |
| `/swing-plane/` | What swing plane is and how to feel it |
| `/stripestick-vs-alignment-sticks/` | Comparison with alignment sticks, video, mirrors and lessons |
| `/faq/` | Full FAQ |
| `/about/` | The story behind StripeStick |

Each guide opens with a short "Quick answer", uses question headings and ends with an FAQ, because search engines and AI answers quote passages like these. Every page has its own title, description, canonical URL, breadcrumbs and structured data, and is listed in `sitemap.xml` and `llms.txt`.

### Writing the copy

Copy still to be written is marked `TODO-COPY` in the Markdown files and shows as a red dashed box on the page. Replace each placeholder with your own paragraphs, lists or table cells.

- Make each quick answer complete on its own, in 40–60 words.
- State facts plainly and specifically. Don't claim results, prices or dates that aren't settled.
- Set `updated` in the page's front matter when you make substantial changes. It feeds the page's date, structured data and sitemap.
- New pages are added to `sitemap.xml`, `llms.txt` and the footer links automatically.

### Checking pages

```bash
npm run check
```

This checks titles, descriptions, canonical URLs, headings, structured data, internal links, image alt text, the sitemap and `llms.txt`. FAQ structured data has to match the visible FAQ word for word. The guide pages handle this themselves, but after editing a FAQ answer on the home page, run:

```bash
npm run fix-faq
```

Netlify builds the pages and runs the check on every deploy. On a production deploy, any remaining `TODO-COPY` fails the deploy, and the live site keeps its last good version. Preview deploys only warn. Run `npm run check:launch` to check as production does.

### After launch

- Verify the site in Google Search Console and Bing Webmaster Tools, and submit `https://stripestick.com/sitemap.xml` to both.
- Use the URL Inspection tool in Search Console to request indexing of each new page.

## Deploying to Netlify

`netlify.toml` sets the publish folder, the waitlist URL rewrites and the security headers. `netlify/functions/waitlist.mjs` replaces the Node server's API and shares its logic through `server/waitlist.mjs`. The function limits each IP address to 20 requests a minute.

In the Netlify UI, leave the build command and base directory blank. `netlify.toml` sets the build command to the site check, described under Search and AI visibility. Add `GOOGLE_SHEETS_WEBHOOK_URL` and `GOOGLE_SHEETS_SECRET` under **Site configuration > Environment variables**, available to all scopes or at least to Functions. Don't put them in `netlify.toml`, because functions can't read variables set there and the repository is public.

## Before launch

- The domain `https://stripestick.com` is assumed in `public/index.html`, `robots.txt`, `sitemap.xml` and `llms.txt`.
- Publish a privacy policy that covers session recording and analytics cookies, and add a consent banner if the site will have EU, UK or Swiss visitors.
- The social links in the dialog are assumed handles (`stripestick`). Update them in `public/index.html`.
- Images were cut from the flattened design comps at 1x. Replace the files in `public/assets/img/` with the originals, at the same names and proportions, for sharper results on high-density screens. Compress them once they're final, because large PNGs slow the page.
