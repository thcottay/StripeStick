// Checks every page for the things search engines and AI answers depend on, and fails on problems.
//
//   node scripts/check-site.mjs            check the site
//   node scripts/check-site.mjs --fix-faq  rewrite each page's FAQ structured data from its visible FAQ
//
// Placeholder copy (TODO-COPY) is a warning locally and an error on a Netlify production deploy,
// or anywhere with --strict, so unfinished pages can't go live.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SITE = 'https://stripestick.com';
const FLOW_PATHS = new Set(['/waitlist', '/waitlist/questions', '/waitlist/thanks', '/waitlist/skipped']);
const FIX_FAQ = process.argv.includes('--fix-faq');
const STRICT = process.argv.includes('--strict') || process.env.CONTEXT === 'production';

const errors = [];
const warnings = [];
const error = (page, msg) => errors.push(`${page}: ${msg}`);
const warn = (page, msg) => warnings.push(`${page}: ${msg}`);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
const text = (html) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&(#?\w+);/g, (m, name) => ENTITIES[name] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
const attr = (tag, name) => (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];

function htmlFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });
}

const urlFor = (file) => {
  const rel = '/' + path.relative(PUBLIC, file).split(path.sep).join('/');
  return rel.endsWith('/index.html') ? rel.slice(0, -'index.html'.length) : rel;
};

const pages = htmlFiles(PUBLIC).map((file) => {
  const html = fs.readFileSync(file, 'utf8');
  const robots = (html.match(/<meta name="robots" content="([^"]*)"/) || [])[1] || '';
  return { file, url: urlFor(file), html, indexable: !robots.includes('noindex') };
});
const byUrl = new Map(pages.map((p) => [p.url, p]));

function resolveLocal(href) {
  const [pathname, hash] = href.split('#');
  const clean = decodeURIComponent(pathname.split('?')[0] || '/');
  if (FLOW_PATHS.has(clean.replace(/\/+$/, ''))) return { ok: true, page: byUrl.get('/'), hash };
  const target = path.join(PUBLIC, clean);
  if (!target.startsWith(PUBLIC)) return { ok: false };
  if (fs.existsSync(target) && fs.statSync(target).isFile()) return { ok: true, page: byUrl.get(clean), hash };
  if (fs.existsSync(path.join(target, 'index.html'))) {
    return { ok: clean.endsWith('/'), page: byUrl.get(clean.endsWith('/') ? clean : clean + '/'), hash, slash: !clean.endsWith('/') };
  }
  return { ok: false };
}

function visibleFaqs(html) {
  return [...html.matchAll(/<details[^>]*>\s*<summary><h3>([\s\S]*?)<\/h3><\/summary>([\s\S]*?)<\/details>/g)].map((m) => ({
    q: text(m[1]),
    a: text(m[2]),
  }));
}

const seenTitles = new Map();
const seenDescriptions = new Map();
let todoCount = 0;

for (const page of pages) {
  const { url, indexable } = page;
  let { html } = page;

  // Structured data
  const ldBlocks = [...html.matchAll(/(<script type="application\/ld\+json">)([\s\S]*?)(\s*<\/script>)/g)];
  for (const block of ldBlocks) {
    let data;
    try {
      data = JSON.parse(block[2]);
    } catch (err) {
      error(url, `structured data isn't valid JSON (${err.message})`);
      continue;
    }
    const graph = data['@graph'] || [data];
    const faqNode = graph.find((node) => node['@type'] === 'FAQPage');
    if (!faqNode) continue;
    const visible = visibleFaqs(html);
    const marked = faqNode.mainEntity.map((q) => ({ q: q.name, a: q.acceptedAnswer.text }));
    const same = visible.length === marked.length && visible.every((v, i) => v.q === marked[i].q && v.a === marked[i].a);
    if (same) continue;
    if (FIX_FAQ) {
      faqNode.mainEntity = visible.map((v) => ({ '@type': 'Question', name: v.q, acceptedAnswer: { '@type': 'Answer', text: v.a } }));
      const json = JSON.stringify(data, null, 2).split('\n').map((line) => '  ' + line).join('\n');
      html = html.replace(block[0], `${block[1]}\n${json}${block[3]}`);
      fs.writeFileSync(page.file, html);
      console.log(`Updated FAQ structured data in ${path.relative(PUBLIC, page.file)}`);
    } else {
      error(url, 'FAQ structured data doesn’t match the visible FAQ. Run: npm run fix-faq');
    }
  }

  // Placeholder copy
  const todos = (html.match(/TODO-COPY/g) || []).length;
  if (todos) {
    todoCount += todos;
    (STRICT ? error : warn)(url, `${todos} placeholder${todos === 1 ? '' : 's'} (TODO-COPY) still to write`);
  }

  // Links and images
  for (const [, tag] of html.matchAll(/(<a\s[^>]*>)/g)) {
    const href = attr(tag, 'href');
    if (!href || !href.startsWith('/') || href.startsWith('//')) continue;
    const target = resolveLocal(href);
    if (!target.ok) {
      error(url, target.slash ? `link ${href} should end with a slash` : `broken link ${href}`);
    } else if (target.hash && target.page && !new RegExp(`\\sid="${target.hash}"`).test(target.page.html)) {
      error(url, `link ${href} points to a missing section`);
    }
  }
  for (const [, tag] of html.matchAll(/(<a\s[^>]*href="#[^"]+"[^>]*>)/g)) {
    const id = attr(tag, 'href').slice(1);
    if (!new RegExp(`\\sid="${id}"`).test(html)) error(url, `link #${id} points to a missing section`);
  }
  for (const [tag] of html.matchAll(/<img\s[^>]*>/g)) {
    if (attr(tag, 'alt') === undefined) error(url, `image without alt text: ${attr(tag, 'src')}`);
    const src = attr(tag, 'src');
    if (src && src.startsWith('/') && !fs.existsSync(path.join(PUBLIC, src.split('?')[0]))) error(url, `missing image ${src}`);
  }

  if (!indexable) continue;

  // Page metadata
  const title = text((html.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '');
  const description = (html.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
  const canonical = (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1];
  const ogUrl = (html.match(/<meta property="og:url" content="([^"]*)"/) || [])[1];
  const h1s = (html.match(/<h1[\s>]/g) || []).length;

  if (!title) error(url, 'missing <title>');
  else if (title.length > 65) warn(url, `title is ${title.length} characters, so search results may cut it off`);
  if (!description) error(url, 'missing meta description');
  else if (description.length > 165) warn(url, `meta description is ${description.length} characters, so it may be cut off`);
  if (canonical !== SITE + url) error(url, `canonical should be ${SITE + url}, found ${canonical}`);
  if (ogUrl !== SITE + url) error(url, `og:url should be ${SITE + url}, found ${ogUrl}`);
  if (h1s !== 1) error(url, `should have exactly one h1, found ${h1s}`);
  if (!ldBlocks.length) warn(url, 'no structured data');

  if (seenTitles.has(title)) error(url, `same title as ${seenTitles.get(title)}`);
  seenTitles.set(title, url);
  if (seenDescriptions.has(description)) error(url, `same meta description as ${seenDescriptions.get(description)}`);
  seenDescriptions.set(description, url);
}

// Sitemap
const sitemap = fs.readFileSync(path.join(PUBLIC, 'sitemap.xml'), 'utf8');
const listed = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(SITE, '')));
for (const page of pages.filter((p) => p.indexable)) {
  if (!listed.has(page.url)) error('sitemap.xml', `missing ${page.url}`);
}
for (const url of listed) {
  const page = byUrl.get(url);
  if (!page) error('sitemap.xml', `lists ${url}, which doesn't exist`);
  else if (!page.indexable) error('sitemap.xml', `lists ${url}, which is set to noindex`);
}

// llms.txt should point AI tools at every page
const llms = fs.readFileSync(path.join(PUBLIC, 'llms.txt'), 'utf8');
for (const page of pages.filter((p) => p.indexable && p.url !== '/')) {
  if (!llms.includes(SITE + page.url)) warn('llms.txt', `doesn't link to ${page.url}`);
}

for (const w of warnings) console.warn(`warning  ${w}`);
for (const e of errors) console.error(`error    ${e}`);
const indexable = pages.filter((p) => p.indexable).length;
console.log(`\nChecked ${pages.length} pages (${indexable} indexable). ${errors.length} errors, ${warnings.length} warnings, ${todoCount} placeholders.`);
process.exit(errors.length ? 1 : 0);
