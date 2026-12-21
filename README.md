# a11y-scan

An automated accessibility scan of any website, local or online, against WCAG 2.1 or 2.2 at levels A and AA. It uses [axe-core](https://github.com/dequelabs/axe-core), the free engine behind Accessible Web RAMP and most other checkers. The `wcag22aa` standard uses the same rules as RAMP's "WCAG 2.2 AA" ruleset. The report groups issues by rule, as RAMP does.

Everything runs on this machine, in a headless Chromium. Nothing is installed on the site, and the results are not sent anywhere.

Automated tools find only part of the WCAG issues. Keyboard, screen reader and zoom checks, and most of the criteria new in 2.2, still need testing by hand.

## Install

Needs [Node.js](https://nodejs.org) 20 or later. Get the code and install what it needs (this also downloads the Chromium the scans run in):

```bash
git clone https://github.com/lamorbidamacchina/a11y-scan.git
cd a11y-scan
npm install
```

Run every command from this folder, as `npm run scan --` followed by the options, such as `npm run scan -- init`. Projects are kept in this folder's `projects/`.

## Try it

`projects/example` scans [lamorbidamacchina.com](https://lamorbidamacchina.com): its home page, plus the pages its sitemap lists, except the privacy page:

```bash
npm run scan -- -p example
```

## Scan a project

Each project (one site of one client) has a folder in `projects/` with an `a11y.config.json`. Git ignores every project folder but `projects/example`, so client configs stay on this machine. To add one:

```bash
npm run scan -- init
```

It asks a few questions, each with an example, and Enter keeps the value in [brackets]:

- the site's address, or a local folder of HTML files;
- the client and the project's name, shown in the report;
- the folder's name in `projects/`;
- the pages always scanned, and whether to add the sitemap's pages;
- the screen sizes (desktop, mobile or both), whether the site is behind a password, and the standard.

Before asking about the sitemap and the password, it opens the site: it says whether it answers, whether it asks for a password, and where its sitemap is, and suggests the answers from that. It then shows the config and asks before writing it. Then:

```bash
npm run scan -- -p acme-website
```

Options answer the questions ahead: `npm run scan -- init acme-website --client "Acme"` asks the rest. With a name and `--base-url`, nothing is asked, as scripts need:

```bash
npm run scan -- init acme-website --base-url https://www.acme.example --client "Acme" --title "Acme website"
```

The reports go to `projects/acme-website/reports/<date>_<hhmmss>/`: one HTML file and one Excel file, with the same results.

### The config

```json
{
    "client": "Acme",
    "project": "Acme website",
    "baseUrl": "https://www.acme.example",
    "pages": ["/", "/contact/", "/news/"],
    "standard": "wcag22aa"
}
```

| Key | What it does | Default |
|---|---|---|
| `client` | Shown at the top of the report | none |
| `project` | The report's title and file name | the site's host |
| `baseUrl` | The site's address. Pages and the sitemap can then be paths | none |
| `root` | A local folder of HTML files to scan instead of a site: see [Local folders](#local-folders). Not with `baseUrl` | none |
| `pages` | The pages to scan: paths or full URLs. Always scanned, even with a sitemap | the home page, when there is no sitemap |
| `sitemap` | Also scan every page in this sitemap: a URL, a path, or `"auto"` to find it. See [Which pages](#which-pages) | none |
| `include` | Scan only the sitemap pages matching one of these paths, such as `["/en/**"]` | all |
| `exclude` | Leave out the sitemap pages matching one of these paths, such as `["/blog/*/*/**"]` | none |
| `maxPages` | Scan at most this many pages: the config's pages first, then the sitemap's in its order | no limit |
| `standard` | `wcag22aa` or `wcag21aa` | `wcag22aa` |
| `viewports` | The screen sizes to scan at: `"desktop"`, `"mobile"`, or `{ "name", "width", "height", "mobile" }`. See [Screen sizes](#screen-sizes) | `["desktop"]` |
| `actions` | Steps on each page before the scan, such as closing a cookie banner. See [Cookie banners and other steps](#cookie-banners-and-other-steps) | none |
| `cookies` | Cookies set on the site before the first page opens: `[{ "name", "value" }]` | none |
| `userAgent` | The browser's user agent, for sites that turn away headless browsers | Chromium's own |
| `timeout` | How long to wait for each page to load, in milliseconds | 60000 |
| `concurrency` | How many pages are scanned at a time, 1 to 16 | 3 |
| `retries` | How many more times to try a page that failed for a passing reason, 0 to 5 | 1 |
| `hint` | What to print when the site does not answer, such as how to start it | "is the site running?" |
| `outDir` | Where the reports go, from the config's folder | `reports` |
| `auth` | `{ "type": "basic" }` for a site behind HTTP Basic Auth, optionally with `"username"`. Never the password: see [Sites behind a password](#sites-behind-a-password) | none |

A misspelled key stops the scan with an error, so a typo cannot be silently ignored.

### Config somewhere else

- `npm run scan -- -p ./path/to/folder` uses the `a11y.config.json` in that folder, such as one kept in the client's own repository.
- `npm run scan -- -c path/to/file.json` uses that file.
- With no project, the scan uses `./a11y.config.json`, if the current folder has one.
- The environment variable `A11Y_PROJECTS_DIR` sets another projects folder, for example one outside this repository.

## Which pages

There is no crawler: the tool never follows links. It scans:

1. the pages listed in `pages`, always;
2. plus, when the config has a `sitemap`, every page in it.

Without a sitemap, only the pages listed are scanned. With `"sitemap": "auto"`, the tool looks for the sitemap where `robots.txt` says, then at `/sitemap.xml`, `/sitemap_index.xml` and `/wp-sitemap.xml`. When it finds none, it scans the listed pages only, or the home page if there are none, and says so.

Sitemap indexes (such as WordPress's `wp-sitemap.xml`) and compressed sitemaps (`.xml.gz`) are read. From the sitemap's pages, the tool leaves out, and says how many:

- addresses on other sites;
- files that are not pages: PDF, images, documents, archives, audio and video;
- with `include`, pages that match none of its patterns; with `exclude`, pages that match one.

Patterns are paths from the first `/`: `*` matches any text up to the next `/`, and `**` any text at all. `"/blog/**"` matches every page under `/blog/`; `"/blog/*/"` matches `/blog/one/` but not `/blog/2020/old/`. The query string counts too: `"/search?*"`.

On a large site, `maxPages` (or `--max-pages`) keeps a scan short. Pages given on the command line, or listed in `pages`, are never filtered out.

A page that turns out not to be HTML, such as a PDF listed by hand, is reported as "Not a web page".

## Local folders

To scan a folder of HTML files, such as a static site's build, there is no need to start a web server: the tool serves the folder itself, on `127.0.0.1` only, while the scan runs.

```bash
npm run scan -- --root ./dist
npm run scan -- --root ./dist --sitemap auto
```

Or in a config, with `root` in place of `baseUrl` (the folder is relative to the config file):

```json
{
    "project": "Acme website (build)",
    "root": "../acme-site/dist",
    "pages": ["/", "/contact/"]
}
```

A folder's `index.html` is served for the folder's address, and `/about` serves `about.html` when there is no `about` folder. If the folder holds a sitemap of the live site, `"sitemap": "auto"` scans the same paths in the folder.

## Screen sizes

Pages are scanned at desktop size (1366 × 900) unless the config says otherwise. Some issues show at one size only, such as a menu button that has no name on phones, so a scan can cover both:

```json
"viewports": ["desktop", "mobile"]
```

`mobile` is a phone in portrait: 390 × 844, with touch. Other sizes are objects: `{ "name": "tablet", "width": 768, "height": 1024, "mobile": true }`. On the command line, `--viewports desktop,mobile` sets them for one run. Configs written before `viewports` existed may have `"viewport": { "width", "height" }`: it still works, as a single desktop size.

With more than one size, each page is scanned once per size, and the reports add a Screen column. In "Issues across the site" a page counts once, whatever the sizes it fails at.

## Cookie banners and other steps

A cookie banner covers part of every page, and axe-core checks it on every page too. To scan the pages without it, either set the cookie that records the visitor's choice, so the banner never shows:

```json
"cookies": [{ "name": "cookie_consent", "value": "accepted" }]
```

or close it on each page with `actions`, steps run after the page loads and before the scan:

```json
"actions": [{ "click": "#accept-cookies" }]
```

| Step | What it does |
|---|---|
| `{ "click": "selector" }` | Clicks the first element that matches, if there is one |
| `{ "remove": "selector" }` | Takes every matching element out of the page |
| `{ "waitFor": "selector" }` | Waits until an element matches; the page fails after `timeout` |
| `{ "wait": 500 }` | Waits this many milliseconds, such as for an animation to end |

The banner itself must be accessible too: scan at least one page with it, in a separate run or project. Removing elements changes the page being tested, so keep `remove` for what is tested elsewhere.

Cookies are set only on the site's own hosts. A session cookie copied from a browser would work for a site with a login form, but it is a secret: keep that config out of any shared repository.

## Speed and reliability

- **Several pages at a time.** Three pages are scanned at a time; `concurrency` (or `--concurrency`) changes it. Keep it low on a small or shared server. The console shows each page as it ends, as `[4/20]`; the reports keep the pages in order.
- **Waiting for the page.** The scan starts once the page has loaded and its network has gone quiet. Pages that never go quiet, because of analytics or live updates, are scanned after 10 seconds anyway. For content that comes later, add a `waitFor` or `wait` step.
- **Trying again.** A page that fails for a passing reason is tried once more, after a pause: a timeout, a dropped connection, a server error (5xx), "too many requests" (429), or a page that navigated away during the scan. `retries` sets how many more tries. A page that is missing (404), refused, or behind a wrong login is not tried again.

## Sites behind a password

Staging sites are often protected by HTTP Basic Auth (the browser's own user name and password dialog). To scan one, add `"auth": { "type": "basic" }` to its config, or give the user name on the command line:

```bash
npm run scan -- -p acme-staging
npm run scan -- -u staging https://staging.acme.example/
```

The tool asks for what is missing in the terminal: the user name, then the password, which is not shown as you type it. For a scan with no one at the terminal, such as a scheduled run, set the environment variables `A11Y_AUTH_USER` and `A11Y_AUTH_PASSWORD` instead.

- The password is never read from a config file, and a config that holds one is refused. A URL with a user name or password in it is refused too, as it would end up in the reports.
- The login is sent only to the site's own addresses, the ones the config and the command line name. Scripts, fonts and embeds loaded from other sites never receive it.
- When the login is missing or wrong, the page is reported as "HTTP 401" with what to check.

## Quick scans and options

Without a config, scan the URLs given:

```bash
npm run scan -- https://www.example.org/ https://www.example.org/contact/
```

The reports then go to `./a11y-reports/`. On the command line:

- URLs or paths given replace the project's pages and sitemap for this run: `npm run scan -- -p acme-website /contact/`. A `--sitemap` given with them still applies.
- `--sitemap <url>` also scans every page in a sitemap; `--sitemap auto` finds it.
- `--max-pages <n>` scans at most this many pages.
- `--viewports desktop,mobile` sets the screen sizes.
- `--concurrency <n>` sets how many pages are scanned at a time.
- `--root <folder>` scans a local folder of HTML files.
- `--standard wcag21aa` picks the standard for this run.
- `-o <folder>` puts the reports in another folder.
- `-u <user>` logs in with Basic Auth as this user.
- `--help` lists all the options.

The command ends with code 0 when every page was scanned, 1 when some could not be, and 2 when the options or the config are wrong.

## The report

**HTML:**
- **Summary by page**: issues per page by severity (critical, serious, moderate, minor).
- **Issues across the site**: each issue once, with how many pages and elements it affects.
- **One section per page**: one card per issue, with its severity, WCAG level, success criteria and a "How to fix" link. Open the elements list to see each affected element, its HTML and what to fix.
- **Needs review**: what the checker could not decide. Check these by hand.

**Excel:**
- **Issues** sheet: one row per issue per page.
- **Elements** sheet: one row per affected element.

Reports hold client data: `.gitignore` keeps every `reports/` folder out of git, and every project folder but the example.

## Development

```bash
npm test
```

The code is in `src/`: `config.mjs` (the config and the command-line options), `init.mjs` (the questions of `init`), `discover.mjs` (which pages), `serve.mjs` (local folders), `auth.mjs` (Basic Auth), `scan.mjs` (Chromium and axe-core), `browsing.mjs` (screen sizes, steps and cookies), `aggregate.mjs` (counts), and `reporters/` (HTML and Excel). The command is `bin/a11y-scan.mjs`.

## A shorter command

To type `a11y-scan` in place of `npm run scan --`, from any folder:

```bash
npm link
```

The command points to this folder, so changes to the code apply at once. Projects are still kept in this folder's `projects/`, unless `A11Y_PROJECTS_DIR` says otherwise. To remove the command: `npm unlink -g a11y-scan`.

## License

MIT, see [LICENSE](LICENSE). axe-core, the rules engine, is under the Mozilla Public License 2.0.

## Example report

The HTML report of `projects/example`:

![The HTML report of the example project: a summary of issues per page, the issues across the site, and an issue card with its affected elements and what to fix.](docs/report.png)
