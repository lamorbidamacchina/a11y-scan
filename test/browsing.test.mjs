import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveViewports, resolveActions, resolveCookies } from "../src/browsing.mjs";
import { isRetryable, runPool } from "../src/scan.mjs";
import { resolveConfig } from "../src/config.mjs";
import { siteRules, pageName } from "../src/aggregate.mjs";

test("viewports: presets, custom sizes, the older single viewport", () => {
    assert.deepEqual(resolveViewports({}).map((v) => v.name), ["desktop"]);
    const [d, m] = resolveViewports({ viewports: ["desktop", "mobile"] });
    assert.equal(d.width, 1366);
    assert.equal(m.isMobile, true);
    assert.equal(m.width, 390);
    assert.deepEqual(resolveViewports({ viewport: { width: 1920 } }), [{ name: "desktop", width: 1920, height: 900 }]);
    assert.deepEqual(resolveViewports({ viewports: [{ name: "tablet", width: 768, height: 1024, mobile: true }] })[0], {
        name: "tablet", width: 768, height: 1024, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    });
    assert.deepEqual(resolveViewports({ viewports: ["desktop"] }, "mobile, desktop").map((v) => v.name), ["mobile", "desktop"]);
    assert.throws(() => resolveViewports({ viewports: ["phone"] }), /Unknown viewport "phone"/);
    assert.throws(() => resolveViewports({ viewports: ["mobile", "mobile"] }), /Two viewports/);
    assert.throws(() => resolveViewports({ viewports: ["mobile"], viewport: { width: 1 } }), /not both/);
    assert.throws(() => resolveViewports({ viewports: [] }), /must be a list/);
    assert.throws(() => resolveViewports({ viewports: [{ width: 0, height: 10 }] }), /whole width/);
});

test("actions", () => {
    assert.deepEqual(resolveActions([{ click: "#ok" }, { wait: 500 }, { remove: ".banner" }, { waitFor: "main" }]), [
        { type: "click", value: "#ok" }, { type: "wait", value: 500 }, { type: "remove", value: ".banner" }, { type: "waitFor", value: "main" },
    ]);
    assert.deepEqual(resolveActions(undefined), []);
    assert.throws(() => resolveActions([{ click: "#a", wait: 1 }]), /must have one of/);
    assert.throws(() => resolveActions([{ hover: "#a" }]), /must have one of/);
    assert.throws(() => resolveActions([{ wait: "1s" }]), /milliseconds/);
    assert.throws(() => resolveActions([{ click: "" }]), /CSS selector/);
});

test("cookies are set on each of the site's hosts", () => {
    const origins = new Set(["https://a.test", "http://localhost:8080"]);
    assert.deepEqual(resolveCookies([{ name: "consent", value: "yes" }], origins), [
        { name: "consent", value: "yes", path: "/", domain: "a.test", secure: true },
        { name: "consent", value: "yes", path: "/", domain: "localhost", secure: false },
    ]);
    assert.throws(() => resolveCookies([{ name: "x" }], origins), /name and a value/);
    assert.throws(() => resolveCookies([{ name: "x", value: "1", domain: "evil.test" }], origins), /Unknown cookie key/);
});

test("config: phase 3 keys", () => {
    const c = resolveConfig(
        { baseUrl: "https://a.test", viewports: ["desktop", "mobile"], concurrency: 5, retries: 0, userAgent: "Bot/1", cookies: [{ name: "c", value: "1" }], actions: [{ click: "#ok" }] },
        { concurrency: 2 },
        { env: {} }
    );
    assert.equal(c.concurrency, 2);
    assert.equal(c.retries, 0);
    assert.equal(c.viewports.length, 2);
    assert.equal(c.cookies[0].domain, "a.test");
    assert.equal(c.userAgent, "Bot/1");
    assert.throws(() => resolveConfig({ baseUrl: "https://a.test", concurrency: 50 }, {}, { env: {} }), /concurrency/);
    assert.throws(() => resolveConfig({ baseUrl: "https://a.test", retries: 9 }, {}, { env: {} }), /retries/);
});

test("which failures are worth a second try", () => {
    const named = (name, message) => Object.assign(new Error(message), { name });
    assert.equal(isRetryable(named("TimeoutError", "Navigation timeout of 60000 ms exceeded")), true);
    assert.equal(isRetryable(new Error("net::ERR_CONNECTION_RESET at https://a.test/")), true);
    assert.equal(isRetryable(new Error("net::ERR_CONNECTION_REFUSED at http://localhost/")), false);
    assert.equal(isRetryable(new Error("net::ERR_NAME_NOT_RESOLVED at https://nope.test/")), false);
    assert.equal(isRetryable(new Error("net::ERR_CERT_AUTHORITY_INVALID at https://a.test/")), false);
    assert.equal(isRetryable(new Error("Execution context was destroyed, most likely because of a navigation.")), true);
    assert.equal(isRetryable(new Error("Cannot read properties of undefined")), false);
});

test("pool: at most n at a time, results in order", async () => {
    let running = 0;
    let most = 0;
    const out = await runPool([30, 5, 20, 1, 10], 2, async (ms, i) => {
        most = Math.max(most, ++running);
        await new Promise((r) => setTimeout(r, ms));
        running--;
        return i;
    });
    assert.deepEqual(out, [0, 1, 2, 3, 4]);
    assert.equal(most, 2);
    assert.deepEqual(await runPool([], 3, async () => 1), []);
});

test("several screen sizes: a page counts once in the site table", () => {
    const v = (n) => ({ id: "color-contrast", impact: "serious", nodes: Array(n).fill({}) });
    const pages = [
        { url: "https://a.test/", viewport: "desktop", violations: [v(2)] },
        { url: "https://a.test/", viewport: "mobile", violations: [v(3)] },
        { url: "https://a.test/b", viewport: "mobile", violations: [v(1)] },
    ];
    const [s] = siteRules(pages);
    assert.equal(s.pages, 2);
    assert.equal(s.elements, 6);
    assert.equal(pageName({ url: "https://a.test/b", title: "B", viewport: "mobile" }), "B (/b, mobile)");
});
