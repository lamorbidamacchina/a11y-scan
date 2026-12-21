// Project config: one a11y.config.json per project, merged with the command-line options.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getStandard } from "./standards.mjs";
import { authSettings } from "./auth.mjs";

export const TOOL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CONFIG_FILE = "a11y.config.json";
export const projectsDir = (env = process.env) =>
    env.A11Y_PROJECTS_DIR ? path.resolve(env.A11Y_PROJECTS_DIR) : path.join(TOOL_ROOT, "projects");

const DEFAULTS = { viewport: { width: 1366, height: 900 }, timeout: 60000 };
const KEYS = ["client", "project", "baseUrl", "pages", "sitemap", "standard", "viewport", "timeout", "hint", "outDir", "auth"];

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

// Merges a project config with the command-line options into what the scan needs.
//   file: the parsed a11y.config.json ({} for none)
//   cli:  { urls, sitemap, standard, out, authUser }
//   env:  where A11Y_AUTH_USER and A11Y_AUTH_PASSWORD are read
//   configDir: the folder of the config file, against which outDir is resolved
export function resolveConfig(file = {}, cli = {}, { configDir = null, cwd = process.cwd(), env = process.env } = {}) {
    if (file === null || typeof file !== "object" || Array.isArray(file)) throw new Error("The config must be a JSON object");
    const unknown = Object.keys(file).filter((k) => !KEYS.includes(k));
    if (unknown.length) throw new Error(`Unknown config key(s): ${unknown.join(", ")}. Known keys: ${KEYS.join(", ")}`);

    let baseUrl = null;
    if (file.baseUrl != null) {
        baseUrl = absoluteUrl(file.baseUrl, undefined, "baseUrl");
        if (!/^https?:$/.test(new URL(baseUrl).protocol)) throw new Error(`baseUrl must start with http:// or https://`);
    }

    if (file.pages != null && file.sitemap != null) throw new Error("Set either pages or sitemap in the config, not both");
    if (file.pages != null && !Array.isArray(file.pages)) throw new Error("pages must be a list of URLs or paths");

    // The command line wins: URLs given there replace the config's pages and sitemap.
    let pages = [];
    let sitemap = null;
    if (cli.urls?.length) pages = cli.urls.map((u) => absoluteUrl(u, baseUrl ?? undefined, "URL"));
    else if (cli.sitemap) sitemap = absoluteUrl(cli.sitemap, baseUrl ?? undefined, "--sitemap");
    else if (file.sitemap != null) sitemap = absoluteUrl(file.sitemap, baseUrl ?? undefined, "sitemap");
    else if (file.pages != null) pages = file.pages.map((p) => absoluteUrl(p, baseUrl ?? undefined, "page"));
    else if (baseUrl) pages = [baseUrl];
    if (!pages.length && !sitemap) throw new Error("Nothing to scan: give URLs, --sitemap, or a project config with pages or sitemap");

    const viewport = { ...DEFAULTS.viewport, ...file.viewport };
    if (!positiveInt(viewport.width) || !positiveInt(viewport.height)) throw new Error("viewport needs a whole width and height, in pixels");
    const timeout = file.timeout ?? DEFAULTS.timeout;
    if (!positiveInt(timeout)) throw new Error("timeout must be a whole number of milliseconds");

    const outDir = cli.out
        ? path.resolve(cwd, cli.out)
        : file.outDir
          ? path.resolve(configDir ?? cwd, file.outDir)
          : configDir
            ? path.join(configDir, "reports")
            : path.resolve(cwd, "a11y-reports");

    const firstUrl = baseUrl ?? sitemap ?? pages[0];
    // The origins the login is sent to: the site's own, as the config and command line name them.
    const origins = new Set([baseUrl, sitemap, ...pages].filter(Boolean).map((u) => new URL(u).origin));
    return {
        client: file.client ?? "",
        project: file.project ?? new URL(firstUrl).host,
        baseUrl,
        pages,
        sitemap,
        standard: getStandard(cli.standard ?? file.standard),
        viewport,
        timeout,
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
