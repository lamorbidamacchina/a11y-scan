// Opens each page in headless Chromium and runs axe-core on it.

import { createRequire } from "node:module";
import puppeteer from "puppeteer";
import { byImpact } from "./standards.mjs";
import { basicHeader, sameOrigin } from "./auth.mjs";

const require = createRequire(import.meta.url);
const axePath = require.resolve("axe-core");
export const axeVersion = require("axe-core/package.json").version;

const loginError = (auth) =>
    auth ? "HTTP 401: the site refused the login (check the user name and password)" : "HTTP 401: the site asks for a login (see --auth-user)";

const count = (list) => list.reduce((s, v) => s + v.nodes.length, 0);

// Returns one entry per URL: { url, title, violations, incomplete } or { url, error }.
//
// With auth, every request to the site's origins carries the Basic Auth header,
// and requests to other origins go out without it.
export async function scanPages(urls, { standard, viewport, timeout, hint, auth, origins }, log = console) {
    const authorization = auth ? basicHeader(auth) : null;
    const browser = await puppeteer.launch();
    const pages = [];
    try {
        for (const url of urls) {
            const page = await browser.newPage();
            await page.setViewport(viewport);
            if (authorization) {
                await page.setRequestInterception(true);
                page.on("request", (req) => {
                    if (req.isInterceptResolutionHandled()) return;
                    if (!sameOrigin(req.url(), origins)) return req.continue();
                    req.continue({ headers: { ...req.headers(), authorization } });
                });
            }
            try {
                const res = await page.goto(url, { waitUntil: "networkidle2", timeout });
                if (res?.status() === 401) throw new Error(loginError(auth));
                if (!res || !res.ok()) throw new Error(`HTTP ${res ? res.status() : "no response"}`);
                const type = res.headers()["content-type"] ?? "";
                if (type && !/html/i.test(type)) throw new Error(`Not a web page (${type.split(";")[0]})`);
                await page.addScriptTag({ path: axePath });
                const r = await page.evaluate(
                    (tags) => window.axe.run(document, { runOnly: { type: "tag", values: tags } }),
                    standard.tags
                );
                const violations = r.violations.sort(byImpact);
                const incomplete = r.incomplete.sort(byImpact);
                pages.push({ url, title: (await page.title()).trim(), violations, incomplete });
                log.log(
                    `${url}\n  ${violations.length} issue(s) on ${count(violations)} element(s)` +
                        ` · ${incomplete.length} to review on ${count(incomplete)} element(s)`
                );
                for (const v of violations) log.log(`    ${v.impact.padEnd(8)} ${v.help} (${v.nodes.length})`);
            } catch (err) {
                // Headless Chromium fails the load on a 401 instead of returning it.
                const message = /ERR_INVALID_AUTH_CREDENTIALS/.test(err.message) ? loginError(auth) : err.message;
                const refused = /ERR_CONNECTION_REFUSED/.test(err.message);
                pages.push({ url, error: message });
                log.error(`${url}\n  FAILED: ${message}${refused ? ` (${hint || "is the site running?"})` : ""}`);
            } finally {
                await page.close();
            }
        }
    } finally {
        await browser.close();
    }
    return pages;
}
