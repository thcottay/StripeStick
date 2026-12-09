# Writing guide pages

Every guide page on the site is a Markdown file in this folder. Netlify turns them into HTML on each deploy, so you never edit HTML for these pages.

| File | Page |
| --- | --- |
| `drills/index.md` | `/drills/` |
| `drills/high-hands-at-the-top.md` | `/drills/high-hands-at-the-top/` |
| `swing-plane.md` | `/swing-plane/` |

The file's path sets the URL: `content/x/y.md` becomes `/x/y/`, and `content/x/index.md` becomes `/x/`. The home page (`public/index.html`) is still plain HTML.

## Editing a page

1. Open the `.md` file, either in your editor or on GitHub (open the file and click the pencil icon).
2. Change the text. Replace any `TODO-COPY` paragraph with your own writing.
3. Set `updated:` in the front matter to today's date if the change is substantial.
4. Preview locally (see below), or push to a branch and look at the Netlify preview deploy.

## Previewing locally

```bash
npm run dev
```

This builds the pages, starts the site at http://localhost:3000 and rebuilds whenever you save a file in `content/`. Reload the browser to see the change.

```bash
npm run check
```

Run this before you push. It catches broken links, missing titles, duplicate descriptions and leftover placeholders.

## Markdown you'll use

```markdown
## A question heading        (h2, shows in the "On this page" list)
### A smaller heading        (h3)

A paragraph. **Bold**, *italic*, and [a link](/swing-plane/).

- A bulleted item
- Another

1. A numbered step
2. The next step

| Column | Column |
| --- | --- |
| Cell | Cell |
```

In a table, the first row is the column headers and the first cell of each other row is that row's label.

Write headings as the questions golfers search for, such as "What causes high hands?". Search engines and AI answers quote the paragraph right under a question heading.

## Placeholders

A paragraph or table cell that starts with `TODO-COPY` shows on the page as a red dashed box. Delete the whole placeholder, including the words `TODO-COPY`, when you write the real copy.

Preview deploys only warn about placeholders, but a production deploy fails while any are left, and the live site keeps its last good version.

## Front matter

The block between the `---` lines at the top of each file holds the page's settings. Text with a colon or quote in it goes inside double quotes.

### Required

| Field | What it's for |
| --- | --- |
| `title` | The browser tab and search result title. Under 60 characters, ending in `\| StripeStick`. |
| `description` | The search result snippet. 120–160 characters. |
| `h1` | The big heading at the top of the page. |
| `updated` | Last substantial change, as `YYYY-MM-DD`. Shows on the page and in the sitemap. |

### Optional

| Field | What it's for |
| --- | --- |
| `label` | Short name for breadcrumbs, cards, related links and `llms.txt`. Defaults to `h1`. |
| `footer_label` | Name in the footer links, if different from `label`. |
| `footer: false` | Leave the page out of the footer links. |
| `eyebrow` | Small label above the heading, such as "Swing fault drill". |
| `parent` | URL of the parent page, for breadcrumbs (such as `/drills/`). |
| `nav` | Which top menu link to highlight. |
| `order` | Position in the footer, sitemap and drills overview. Lower numbers come first. |
| `quick_answer` | The "Quick answer" box: a complete answer to the page's main question in 40–60 words. |
| `toc: true` | Show the "On this page" list, built from the `##` headings. |
| `related: true` | Show cards linking to the other drill pages. `related_heading` changes the heading. |
| `faqs` | Questions and answers at the end of the page, as a list of `q:` and `a:`. `faqs_heading` changes the heading. |
| `faq_groups` | FAQ in several sections, each with a `heading` and its own `faqs` (used on the FAQ page). |
| `plate_image` | The fault illustration, a file in `public/assets/img/`. |
| `card_text` | One or two sentences describing the fault on the drills overview cards. |
| `llms` | The page's one-line summary in `llms.txt`. Defaults to `description`. |
| `published` | First publish date. Defaults to `updated`. |
| `schema` | Structured data type: `Article` (default), `CollectionPage`, `AboutPage` or `none`. |

FAQ answers go into the page's structured data automatically, so there's nothing to keep in sync.

## Shortcodes

Put a shortcode on a line of its own to insert a piece of the design that Markdown can't express.

| Shortcode | What it inserts |
| --- | --- |
| `{{ fault-image }}` | The page's `plate_image` illustration. `{{ fault-image: file.png }}` uses another image. |
| `{{ drill-panel: drill-1-before.png }}` | The before / setup / after drill panel from the home page that uses that image. |
| `{{ drill-cards }}` | Cards for every drill page (used on `/drills/`). |
| `{{ drill-list }}` | A plain list of links to every drill page. |

## Adding a page

1. Copy an existing file, such as `swing-plane.md`, to a new name. The file name becomes the URL, so use lowercase words separated by hyphens.
2. Change every front matter field, and set `order` to place it in the footer.
3. Write the page and run `npm run check`.

The build adds the new page to the sitemap, `llms.txt` and the footer on every page, including the home page. To remove a page, delete its file.

## Images

Put images in `public/assets/img/` and use them like this:

```markdown
![What the image shows, for people who can't see it](/assets/img/file.png)
```

The check fails if an image has no description or the file doesn't exist.
