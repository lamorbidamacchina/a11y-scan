// Project config: one a11y.config.json per project, merged with the command-line options.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getStandard } from "./standards.mjs";
import { authSettings } from "./auth.mjs";
import { resolveViewports, resolveActions, resolveCookies } from "./browsing.mjs";

export const TOOL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG_FILE = "a11y.config.json";
export const projectsDir = (env = process.env) =>
    env.A11Y_PROJECTS_DIR ? path.resolve(env.A11Y_PROJECTS_DIR) : path.join(TOOL_ROOT, "projects");

const DEFAULTS = { timeout: 60000, concurrency: 3, retries: 1 };
const KEYS = [
    "client", "project", "baseUrl", "root", "pages", "sitemap", "include", "exclude", "maxPages",
    "standard", "viewports", "viewport", "actions", "cookies", "userAgent",
    "timeout", "concurrency", "retries", "hint", "outDir", "auth",
];

// Where the config for --project / --config is. --project takes a project name
// (a folder in the projects directory) or the path of a folder holding a config.
export function configPath({ project, config }, { cwd = process.cwd(), env = process.env } = {}) {
    if (config) return path.resolve(cwd, config);
    if (!project) return null;
    const isPath = project.startsWith(".") || project.includes(path.sep) || project.includes("/");
    return path.join(isPath ? path.resolve(cwd, project) : path.join(projectsDir(env), project), CONFIG_FILE);
}

export async function loadConfigFile(file) {
    let text;
    try {
        text = await readFile(file, "utf8");
    } catch (err) {
        if (err.code === "ENOENT") throw new Error(`No config file at ${file}`);
        throw err;
    }
    try {
        return JSON.parse(text);
    } catch (err) {
        throw new Error(`${file} is not valid JSON: ${err.message}`);
    }
}

function absoluteUrl(value, baseUrl, what) {
    if (typeof value !== "string" || !value.trim()) throw new Error(`${what} must be a URL or a path`);
    let url;
    try {
        url = new URL(value, baseUrl);
    } catch {
        throw new Error(baseUrl ? `${what} "${value}" is not a valid URL` : `${what} "${value}" is a path: set baseUrl, or give a full URL`);
    }
    // A user name or password in the URL would end up in the reports.
    if (url.username || url.password) throw new Error(`${what} has a user name or password in it: use --auth-user instead`);
    return url.href;
}

const positiveInt = (n) => Number.isInteger(n) && n > 0;

function patterns(value, key) {
    if (value == null) return [];
    if (!Array.isArray(value) || !value.every((p) => typeof p === "string" && p.startsWith("/"))) {
        throw new Error(`${key} must be a list of paths starting with "/", such as "/blog/**"`);
    }
    return value;
}

// The local folder to serve and scan, from --root or the config's root, or null.
export function rootFolder(file = {}, cli = {}, { configDir = null, cwd = process.cwd() } = {}) {
    if (cli.root) return path.resolve(cwd, cli.root);
    if (file.root == null) return null;
    if (typeof file.root !== "string" || !file.root.trim()) throw new Error("root must be the path of a folder");
    if (file.baseUrl != null) throw new Error("Set either baseUrl (a site) or root (a local folder) in the config, not both");
    return path.resolve(configDir ?? cwd, file.root);
}

// Merges a project config with the command-line options into what the scan needs.
//   file: the parsed a11y.config.json ({} for none)
//   cli:  { urls, sitemap, standard, out, authUser, maxPages, root, concurrency, viewports }
//   env:  where A11Y_AUTH_USER and A11Y_AUTH_PASSWORD are read
//   configDir: the folder of the config file, against which outDir and root are resolved
//   localBaseUrl: the address the local folder (root) is served at
export function resolveConfig(
    file = {},
    cli = {},
    { configDir = null, cwd = process.cwd(), env = process.env, localBaseUrl = null } = {}
) {
    if (file === null || typeof file !== "object" || Array.isArray(file)) throw new Error("The config must be a JSON object");
    const unknown = Object.keys(file).filter((k) => !KEYS.includes(k));
    if (unknown.length) throw new Error(`Unknown config key(s): ${unknown.join(", ")}. Known keys: ${KEYS.join(", ")}`);
    const root = rootFolder(file, cli, { configDir, cwd });

    let baseUrl = null;
    if (root) {
        if (!localBaseUrl) throw new Error("The local folder is not being served");
        baseUrl = localBaseUrl;
    } else if (file.baseUrl != null) {
        baseUrl = absoluteUrl(file.baseUrl, undefined, "baseUrl");
        if (!/^https?:$/.test(new URL(baseUrl).protocol)) throw new Error(`baseUrl must start with http:// or https://`);
    }
    const toUrl = (value, what) => absoluteUrl(value, baseUrl ?? undefined, what);

    if (file.pages != null && !Array.isArray(file.pages)) throw new Error("pages must be a list of URLs or paths");
    if (file.sitemap != null && typeof file.sitemap !== "string") throw new Error('sitemap must be a URL, a path, or "auto"');
    const sitemapUrl = (value, what) => {
        if (value !== "auto") return toUrl(value, what);
        if (!baseUrl) throw new Error(`${what} "auto" needs baseUrl, to know where to look`);
        return "auto";
    };

    // The config's pages are always scanned, plus the sitemap's when there is one.
    // URLs given on the command line replace both; --sitemap always applies.
    let pages;
    let sitemap = null;
    if (cli.urls?.length) {
        pages = cli.urls.map((u) => toUrl(u, "URL"));
        // Without a config, the site is the first URL's: that is where --sitemap auto looks.
        baseUrl ??= new URL("/", pages[0]).href;
        if (cli.sitemap) sitemap = sitemapUrl(cli.sitemap, "--sitemap");
    } else {
        pages = (file.pages ?? []).map((p) => toUrl(p, "page"));
        if (cli.sitemap) sitemap = sitemapUrl(cli.sitemap, "--sitemap");
        else if (file.sitemap != null) sitemap = sitemapUrl(file.sitemap, "sitemap");
        if (!pages.length && !sitemap && baseUrl) pages = [baseUrl];
    }
    if (!pages.length && !sitemap) throw new Error("Nothing to scan: give URLs, --sitemap, or a project config with pages or sitemap");

    const include = patterns(file.include, "include");
    const exclude = patterns(file.exclude, "exclude");
    const maxPages = cli.maxPages ?? file.maxPages ?? null;
    if (maxPages != null && !positiveInt(maxPages)) throw new Error("maxPages must be a whole number above 0");

    const viewports = resolveViewports(file, cli.viewports);
    const actions = resolveActions(file.actions);
    const timeout = file.timeout ?? DEFAULTS.timeout;
    if (!positiveInt(timeout)) throw new Error("timeout must be a whole number of milliseconds");
    const concurrency = cli.concurrency ?? file.concurrency ?? DEFAULTS.concurrency;
    if (!positiveInt(concurrency) || concurrency > 16) throw new Error("concurrency must be a whole number from 1 to 16");
    const retries = file.retries ?? DEFAULTS.retries;
    if (!Number.isInteger(retries) || retries < 0 || retries > 5) throw new Error("retries must be a whole number from 0 to 5");
    if (file.userAgent != null && (typeof file.userAgent !== "string" || !file.userAgent.trim())) throw new Error("userAgent must be text");

    const outDir = cli.out
        ? path.resolve(cwd, cli.out)
        : file.outDir
          ? path.resolve(configDir ?? cwd, file.outDir)
          : configDir
            ? path.join(configDir, "reports")
            : path.resolve(cwd, "a11y-reports");

    const named = [baseUrl, sitemap === "auto" ? null : sitemap, ...pages].filter(Boolean);
    // The origins the login is sent to, and sitemap pages are kept from: the site's own,
    // as the config and command line name them.
    const origins = new Set(named.map((u) => new URL(u).origin));
    return {
        client: file.client ?? "",
        project: file.project ?? (root ? path.basename(root) : new URL(named[0]).host),
        baseUrl,
        root,
        local: Boolean(root),
        pages,
        sitemap,
        include,
        exclude,
        maxPages,
        standard: getStandard(cli.standard ?? file.standard),
        viewports,
        actions,
        cookies: resolveCookies(file.cookies, origins),
        userAgent: file.userAgent ?? null,
        timeout,
        concurrency,
        retries,
        hint: file.hint ?? "",
        outDir,
        auth: authSettings({ cliUser: cli.authUser, configAuth: file.auth, env }),
        origins,
    };
}

// "Acme Website (Staging)" -> "acme-website-staging"
export const slugify = (s) =>
    String(s)
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "site";

// A new project's config, as written by `a11y-scan init`.
export function newProjectConfig({ client, project, baseUrl }) {
    const config = { client: client ?? "", project, baseUrl, pages: ["/"], standard: "wcag22aa" };
    resolveConfig(config); // fails early on a bad baseUrl
    return config;
}
