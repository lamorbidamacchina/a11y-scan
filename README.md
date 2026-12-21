# a11y-scan

An automated accessibility scan of any website, local or online, against WCAG 2.1 or 2.2 at levels A and AA. It uses [axe-core](https://github.com/dequelabs/axe-core), the free engine behind Accessible Web RAMP and most other checkers. The `wcag22aa` standard uses the same rules as RAMP's "WCAG 2.2 AA" ruleset. The report groups issues by rule, as RAMP does.

Everything runs on this machine, in a headless Chromium. Nothing is installed on the site, and the results are not sent anywhere.

Automated tools find only part of the WCAG issues. Keyboard, screen reader and zoom checks, and most of the criteria new in 2.2, still need testing by hand.

## Install

Needs Node.js 20 or later. From this folder:

```bash
npm install
```

To have the `a11y-scan` command available in any folder, also run `npm link`. Without it, use `npm run scan --` in place of `a11y-scan`, from this folder.

## Try it

`projects/example` scans [lamorbidamacchina.com](https://lamorbidamacchina.com): its home page, plus the pages its sitemap lists, except the privacy page:

```bash
a11y-scan -p example
```

## Scan a project

Each project (one site of one client) has a folder in `projects/` with an `a11y.config.json`. Git ignores every project folder but `projects/example`, so client configs stay on this machine. To add one:

```bash
a11y-scan init acme-website --base-url https://www.acme.example --client "Acme" --title "Acme website"
```

Then list the pages in `projects/acme-website/a11y.config.json`, and run:

```bash
a11y-scan -p acme-website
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
| `viewport` | `{ "width": 1366, "height": 900 }`, in pixels | 1366 × 900 |
| `timeout` | How long to wait for each page, in milliseconds | 60000 |
| `hint` | What to print when the site does not answer, such as how to start it | "is the site running?" |
| `outDir` | Where the reports go, from the config's folder | `reports` |
| `auth` | `{ "type": "basic" }` for a site behind HTTP Basic Auth, optionally with `"username"`. Never the password: see [Sites behind a password](#sites-behind-a-password) | none |

A misspelled key stops the scan with an error, so a typo cannot be silently ignored.

### Config somewhere else

- `a11y-scan -p ./path/to/folder` uses the `a11y.config.json` in that folder, such as one kept in the client's own repository.
- `a11y-scan -c path/to/file.json` uses that file.
- `a11y-scan` with no project uses `./a11y.config.json`, if the current folder has one.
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
a11y-scan --root ./dist
a11y-scan --root ./dist --sitemap auto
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

## Sites behind a password

Staging sites are often protected by HTTP Basic Auth (the browser's own user name and password dialog). To scan one, add `"auth": { "type": "basic" }` to its config, or give the user name on the command line:

```bash
a11y-scan -p acme-staging
a11y-scan -u staging https://staging.acme.example/
```

The tool asks for what is missing in the terminal: the user name, then the password, which is not shown as you type it. For a scan with no one at the terminal, such as a scheduled run, set the environment variables `A11Y_AUTH_USER` and `A11Y_AUTH_PASSWORD` instead.

- The password is never read from a config file, and a config that holds one is refused. A URL with a user name or password in it is refused too, as it would end up in the reports.
- The login is sent only to the site's own addresses, the ones the config and the command line name. Scripts, fonts and embeds loaded from other sites never receive it.
- When the login is missing or wrong, the page is reported as "HTTP 401" with what to check.

## Quick scans and options

Without a config, scan the URLs given:

```bash
a11y-scan https://www.example.org/ https://www.example.org/contact/
```

The reports then go to `./a11y-reports/`. On the command line:

- URLs or paths given replace the project's pages and sitemap for this run: `a11y-scan -p acme-website /contact/`. A `--sitemap` given with them still applies.
- `--sitemap <url>` also scans every page in a sitemap; `--sitemap auto` finds it.
- `--max-pages <n>` scans at most this many pages.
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

The code is in `src/`: `config.mjs` (the config and the command-line options), `discover.mjs` (which pages), `serve.mjs` (local folders), `auth.mjs` (Basic Auth), `scan.mjs` (Chromium and axe-core), `aggregate.mjs` (counts), and `reporters/` (HTML and Excel). The command is `bin/a11y-scan.mjs`.

## License

MIT, see [LICENSE](LICENSE). axe-core, the rules engine, is under the Mozilla Public License 2.0.
