// `a11y-scan init`: asks a few questions, with examples, and writes a new
// project's a11y.config.json. Answers given as options are not asked again.

import { stat } from "node:fs/promises";
import { statSync } from "node:fs";
import path from "node:path";
import { slugify, resolveConfig } from "./config.mjs";
import { findSitemaps } from "./discover.mjs";
import { STANDARDS, DEFAULT_STANDARD } from "./standards.mjs";
import { VIEWPORT_PRESETS } from "./browsing.mjs";

const PROBE_TIMEOUT = 8000;
const isUrl = (s) => /^https?:\/\//i.test(s);
const exists = (f) => stat(f).then(() => true, () => false);

function yesNo(value) {
    const v = value.toLowerCase();
    if (["y", "yes"].includes(v)) return true;
    if (["n", "no"].includes(v)) return false;
    throw new Error('Answer "yes" or "no"');
}

// What the site answers: { status } or { error }, and its sitemaps when it can be read.
async function probeSite(baseUrl, fetchImpl) {
    const timed = (url, init = {}) => fetchImpl(url, { ...init, signal: AbortSignal.timeout(PROBE_TIMEOUT) });
    let status;
    try {
        status = (await timed(baseUrl)).status;
    } catch (err) {
        return { error: err.cause?.code ?? err.name ?? err.message };
    }
    const sitemaps = status === 401 ? [] : await findSitemaps(baseUrl, timed).catch(() => []);
    return { status, sitemaps };
}

// Asks the questions and returns { name, dir, config }.
//   ask(text): resolves to the line typed
//   say(text): prints a line
//   prefill:   { name, baseUrl, client, title } from the command line
//   projectsRoot: the projects folder, shown as projectsLabel; cwd: what a local folder's path is relative to
export async function initWizard({ ask, say, prefill = {}, projectsRoot, projectsLabel = projectsRoot, cwd = process.cwd(), fetchImpl = fetch }) {
    async function question(label, { def = "", example, check = (v) => v } = {}) {
        for (;;) {
            const text = `${label}${example ? ` (e.g. ${example})` : ""}${def !== "" ? ` [${def}]` : ""}: `;
            const raw = (await ask(text)).trim();
            try {
                return check(raw === "" ? def : raw);
            } catch (err) {
                say(`  ${err.message}`);
            }
        }
    }

    say("New a11y-scan project. Press Enter to keep the value in [brackets].\n");

    // Where the site is: an address, or a local folder of HTML files.
    const place = (v) => {
        if (!v) throw new Error("The site's address is needed, such as https://www.acme.example");
        if (isUrl(v)) return { baseUrl: resolveConfig({ baseUrl: v }, {}, { env: {} }).baseUrl, root: null };
        const folder = path.resolve(cwd, v);
        if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
            throw new Error(`${folder} is not a folder. Give a folder, or an address starting with http:// or https://`);
        }
        return { baseUrl: null, root: folder };
    };
    const { baseUrl, root } = prefill.baseUrl
        ? place(prefill.baseUrl)
        : await question("Site address, or a local folder of HTML files", { example: "https://www.acme.example or ./dist", check: place });

    // A look at the site, to suggest the sitemap and the login.
    let sitemapFound = false;
    let asksLogin = false;
    if (baseUrl) {
        say(`Checking ${baseUrl} ...`);
        const p = await probeSite(baseUrl, fetchImpl);
        if (p.error) say(`  It does not answer (${p.error}). You can still create the project and scan it later.`);
        else if (p.status === 401) {
            asksLogin = true;
            say("  It asks for a password (HTTP Basic Auth).");
        } else {
            say(`  It answers (HTTP ${p.status}).`);
            sitemapFound = p.sitemaps.length > 0;
            say(sitemapFound ? `  Sitemap found: ${p.sitemaps.join(", ")}` : "  No sitemap found (robots.txt, /sitemap.xml, /sitemap_index.xml, /wp-sitemap.xml).");
        }
    } else {
        sitemapFound = await exists(path.join(root, "sitemap.xml"));
        say(sitemapFound ? "  The folder has a sitemap.xml." : "  The folder has no sitemap.xml.");
    }
    say("");

    const client = prefill.client ?? (await question("Client, shown at the top of the report", { example: "Acme, or leave empty" }));
    const site = baseUrl ? new URL(baseUrl).host : path.basename(root);
    const project = prefill.title ?? (await question("Project name, the report's title", { def: site, example: "Acme website" }));

    const takenOrBad = async (v) => {
        if (slugify(v) !== v) return `Use lowercase letters, digits and dashes, such as "${slugify(v)}"`;
        if (await exists(path.join(projectsRoot, v))) return `${path.join(projectsLabel, v)} already exists: pick another name`;
        return null;
    };
    let name = prefill.name;
    if (name) {
        const problem = await takenOrBad(name);
        if (problem) throw new Error(problem);
    } else {
        for (;;) {
            name = await question(`Folder name, in ${projectsLabel}`, { def: slugify(project) });
            const problem = await takenOrBad(name);
            if (!problem) break;
            say(`  ${problem}`);
        }
    }

    const pages = await question("Pages always scanned, separated by commas", {
        def: "/",
        example: "/, /contact/, /news/",
        check: (v) => {
            const list = v.split(",").map((s) => s.trim()).filter(Boolean);
            const bad = list.find((p) => !p.startsWith("/") && !isUrl(p));
            if (bad) throw new Error(`"${bad}" is not a path: paths start with "/", such as /contact/`);
            return list.length ? list : ["/"];
        },
    });

    const sitemap = await question(
        sitemapFound ? "Also scan every page in the sitemap? (yes/no)" : "Look for a sitemap at each scan, in case one is added? (yes/no)",
        { def: sitemapFound ? "yes" : "no", check: yesNo }
    );

    const sizes = Object.keys(VIEWPORT_PRESETS);
    const viewports = await question(`Screen sizes: ${sizes.join(", ")}, or both`, {
        def: "desktop",
        example: "desktop, mobile",
        check: (v) => {
            const list = v.toLowerCase() === "both" ? sizes : v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
            const bad = list.find((s) => !sizes.includes(s));
            if (bad || !list.length) throw new Error(`Answer ${sizes.join(", ")}, or both`);
            return [...new Set(list)];
        },
    });

    let auth = null;
    if (baseUrl && (await question("Is the site behind a password, HTTP Basic Auth? (yes/no)", { def: asksLogin ? "yes" : "no", check: yesNo }))) {
        const username = await question("  User name, kept in the config (the password never is)", {
            example: "staging, or leave empty to be asked at each scan",
            check: (v) => {
                if (v.includes(":")) throw new Error("A user name cannot contain a colon");
                return v;
            },
        });
        auth = { type: "basic", ...(username ? { username } : {}) };
    }

    const ids = Object.keys(STANDARDS);
    const standard = await question(`Standard: ${ids.join(" or ")}`, {
        def: DEFAULT_STANDARD,
        check: (v) => {
            if (!ids.includes(v)) throw new Error(`Answer ${ids.join(" or ")}`);
            return v;
        },
    });

    const dir = path.join(projectsRoot, name);
    const config = {
        ...(client ? { client } : {}),
        project,
        ...(baseUrl ? { baseUrl } : { root: path.relative(dir, root) || "." }),
        pages,
        ...(sitemap ? { sitemap: "auto" } : {}),
        ...(viewports.length === 1 && viewports[0] === "desktop" ? {} : { viewports }),
        standard,
        ...(auth ? { auth } : {}),
    };
    return { name, dir, config };
}
