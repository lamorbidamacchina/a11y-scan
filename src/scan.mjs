// Opens each page in headless Chromium and runs axe-core on it: a few pages at
// a time, at each screen size, trying again when a page fails for a passing reason.

import { createRequire } from "node:module";
import puppeteer from "puppeteer";
import { byImpact } from "./standards.mjs";
import { basicHeader, sameOrigin } from "./auth.mjs";

const require = createRequire(import.meta.url);
const axePath = require.resolve("axe-core");
export const axeVersion = require("axe-core/package.json").version;

// How long to wait, after the page has loaded, for its network to go quiet. Pages with
// analytics or live updates never do: the scan then goes ahead anyway.
const NETWORK_IDLE_MAX = 10000;

const loginError = (auth) =>
    auth ? "HTTP 401: the site refused the login (check the user name and password)" : "HTTP 401: the site asks for a login (see --auth-user)";

const count = (list) => list.reduce((s, v) => s + v.nodes.length, 0);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class PageError extends Error {
    constructor(message, { retryable = false } = {}) {
        super(message);
        this.retryable = retryable;
    }
}

// Network errors that trying again will not fix.
const LASTING = /ERR_(CONNECTION_REFUSED|NAME_NOT_RESOLVED|INVALID_AUTH_CREDENTIALS|CERT_|SSL_|ADDRESS_INVALID|INVALID_URL|BLOCKED_|ABORTED|TOO_MANY_REDIRECTS)/;

// Whether a failed page is worth a second try: timeouts, dropped connections, server
// errors (5xx), "too many requests" (429), and a page that navigated away mid-scan.
export function isRetryable(err) {
    if (err instanceof PageError) return err.retryable;
    if (err?.name === "TimeoutError") return true;
    const m = String(err?.message ?? err);
    if (/net::ERR_/.test(m)) return !LASTING.test(m);
    return /Execution context was destroyed|frame was detached|Target closed|Session closed/i.test(m);
}

// Runs fn on every item, at most `limit` at a time; results keep the items' order.
export async function runPool(items, limit, fn) {
    const results = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            results[i] = await fn(items[i], i);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

async function runActions(page, actions, timeout) {
    for (const { type, value } of actions) {
        if (type === "wait") await sleep(value);
        else if (type === "waitFor") {
            await page.waitForSelector(value, { timeout }).catch(() => {
                throw new PageError(`waitFor: nothing matches ${value} after ${timeout} ms`);
            });
        } else if (type === "remove") {
            await page.$$eval(value, (els) => els.forEach((el) => el.remove()));
        } else if (type === "click") {
            const el = await page.$(value);
            if (el) {
                await el.click().catch(() => el.evaluate((e) => e.click()));
                await sleep(300); // let the banner close
            }
        }
    }
}

// One page at one screen size, once.
async function scanOnce(browser, url, viewport, config, authorization) {
    const { standard, timeout, auth, origins, actions, userAgent } = config;
    const page = await browser.newPage();
    try {
        await page.setViewport(viewport);
        if (userAgent) await page.setUserAgent({ userAgent });
        if (authorization) {
            await page.setRequestInterception(true);
            page.on("request", (req) => {
                if (req.isInterceptResolutionHandled()) return;
                if (!sameOrigin(req.url(), origins)) return req.continue();
                req.continue({ headers: { ...req.headers(), authorization } });
            });
        }
        const res = await page.goto(url, { waitUntil: "load", timeout });
        if (res?.status() === 401) throw new PageError(loginError(auth));
        if (!res) throw new PageError("No response");
        if (res.status() === 429 || res.status() >= 500) throw new PageError(`HTTP ${res.status()}`, { retryable: true });
        if (!res.ok()) throw new PageError(`HTTP ${res.status()}`);
        const type = res.headers()["content-type"] ?? "";
        if (type && !/html/i.test(type)) throw new PageError(`Not a web page (${type.split(";")[0]})`);

        await page.waitForNetworkIdle({ idleTime: 500, timeout: Math.min(NETWORK_IDLE_MAX, timeout) }).catch(() => {});
        await runActions(page, actions, timeout);

        await page.addScriptTag({ path: axePath });
        const r = await page.evaluate(
            (tags) => window.axe.run(document, { runOnly: { type: "tag", values: tags } }),
            standard.tags
        );
        return { title: (await page.title()).trim(), violations: r.violations.sort(byImpact), incomplete: r.incomplete.sort(byImpact) };
    } finally {
        await page.close().catch(() => {});
    }
}

// Returns one entry per URL and screen size, in that order:
// { url, viewport, title, violations, incomplete } or { url, viewport, error }.
// viewport is the screen size's name, set only when there is more than one.
//
// With auth, every request to the site's origins carries the Basic Auth header,
// and requests to other origins go out without it.
export async function scanPages(urls, config, log = console) {
    const { viewports, concurrency, retries, hint, auth, cookies } = config;
    const authorization = auth ? basicHeader(auth) : null;
    const several = viewports.length > 1;
    const jobs = urls.flatMap((url) => viewports.map((viewport) => ({ url, viewport })));
    const width = String(jobs.length).length;
    let done = 0;

    const browser = await puppeteer.launch();
    try {
        if (cookies.length) await browser.setCookie(...cookies);
        return await runPool(jobs, concurrency, async ({ url, viewport }) => {
            const label = several ? `${url} [${viewport.name}]` : url;
            const entry = { url, ...(several ? { viewport: viewport.name } : {}) };
            const tries = [];
            let result;
            for (let attempt = 0; attempt <= retries; attempt++) {
                if (attempt) await sleep(1000 * attempt);
                try {
                    result = { ...entry, ...(await scanOnce(browser, url, viewport, config, authorization)) };
                    break;
                } catch (err) {
                    // Headless Chromium fails the load on a 401 instead of returning it.
                    const message = /ERR_INVALID_AUTH_CREDENTIALS/.test(err.message) ? loginError(auth) : err.message;
                    tries.push(message);
                    if (!isRetryable(err) || attempt === retries) {
                        const refused = /ERR_CONNECTION_REFUSED/.test(err.message);
                        result = { ...entry, error: message + (refused ? ` (${hint || "is the site running?"})` : "") };
                        break;
                    }
                }
            }

            const n = `[${String(++done).padStart(width)}/${jobs.length}]`;
            const retried = tries.length && !result.error ? ` (after ${tries.length} failed attempt(s): ${tries.at(-1)})` : "";
            if (result.error) {
                const attempts = tries.length > 1 ? ` (${tries.length} attempts)` : "";
                log.error(`${n} ${label}\n  FAILED: ${result.error}${attempts}`);
            } else {
                const { violations: v, incomplete: i } = result;
                log.log(
                    [
                        `${n} ${label}${retried}`,
                        `  ${v.length} issue(s) on ${count(v)} element(s) · ${i.length} to review on ${count(i)} element(s)`,
                        ...v.map((x) => `    ${x.impact.padEnd(8)} ${x.help} (${x.nodes.length})`),
                    ].join("\n")
                );
            }
            return result;
        });
    } finally {
        await browser.close();
    }
}
