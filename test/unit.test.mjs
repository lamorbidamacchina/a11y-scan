import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { criteria, ruleLevel, getStandard } from "../src/standards.mjs";
import { parseSitemap, urlsFromSitemap } from "../src/discover.mjs";
import { resolveConfig, configPath, slugify, newProjectConfig, TOOL_ROOT } from "../src/config.mjs";
import { siteRules } from "../src/aggregate.mjs";

test("criteria and rule level from axe tags", () => {
    assert.deepEqual(criteria(["cat.color", "wcag2aa", "wcag143", "wcag1412", "wcag258"]), ["1.4.3", "1.4.12", "2.5.8"]);
    assert.equal(ruleLevel(["wcag2a", "wcag111"]), "WCAG 2.0 A");
    assert.equal(ruleLevel(["wcag22aa"]), "WCAG 2.2 AA");
    assert.equal(ruleLevel(["best-practice"]), "");
});

test("standards", () => {
    assert.equal(getStandard().label, "WCAG 2.2 AA");
    assert.equal(getStandard("wcag21aa").tags.includes("wcag22aa"), false);
    assert.throws(() => getStandard("wcag3"), /Unknown standard/);
});

test("sitemap parsing and index following", async () => {
    const index = `<sitemapindex><sitemap><loc>https://x.test/a.xml</loc></sitemap><sitemap><loc> https://x.test/b.xml </loc></sitemap></sitemapindex>`;
    const a = `<urlset><url><loc>https://x.test/?p=1&amp;q=2</loc></url></urlset>`;
    const b = `<urlset><url><loc>https://x.test/about/</loc></url></urlset>`;
    assert.deepEqual(parseSitemap(a), { isIndex: false, locs: ["https://x.test/?p=1&q=2"] });
    const docs = { "https://x.test/sitemap.xml": index, "https://x.test/a.xml": a, "https://x.test/b.xml": b };
    const fakeFetch = async (u) => ({ ok: u in docs, status: u in docs ? 200 : 404, arrayBuffer: async () => Buffer.from(docs[u] ?? "") });
    assert.deepEqual(await urlsFromSitemap("https://x.test/sitemap.xml", fakeFetch), ["https://x.test/?p=1&q=2", "https://x.test/about/"]);
    await assert.rejects(urlsFromSitemap("https://x.test/missing.xml", fakeFetch), /HTTP 404/);
});

test("config: pages resolved against baseUrl, defaults applied", () => {
    const c = resolveConfig(
        { client: "Acme", project: "Site", baseUrl: "http://localhost:8080/sub/", pages: ["/", "contact", "https://other.test/x"] },
        {},
        { configDir: "/p/acme" }
    );
    assert.deepEqual(c.pages, ["http://localhost:8080/", "http://localhost:8080/sub/contact", "https://other.test/x"]);
    assert.equal(c.standard.id, "wcag22aa");
    assert.deepEqual(c.viewports, [{ name: "desktop", width: 1366, height: 900 }]);
    assert.equal(c.concurrency, 3);
    assert.equal(c.retries, 1);
    assert.equal(c.outDir, path.join("/p/acme", "reports"));
});

test("config: the command line wins", () => {
    const file = { baseUrl: "https://acme.test", pages: ["/a"], standard: "wcag22aa", outDir: "out" };
    const c = resolveConfig(file, { urls: ["/b"], standard: "wcag21aa", out: "elsewhere" }, { configDir: "/p", cwd: "/cwd" });
    assert.deepEqual(c.pages, ["https://acme.test/b"]);
    assert.equal(c.standard.id, "wcag21aa");
    assert.equal(c.outDir, "/cwd/elsewhere");
    const s = resolveConfig(file, { sitemap: "/wp-sitemap.xml" }, { configDir: "/p" });
    assert.equal(s.sitemap, "https://acme.test/wp-sitemap.xml");
    assert.deepEqual(s.pages, ["https://acme.test/a"]);
    assert.equal(s.outDir, "/p/out");
});

test("config: ad-hoc scan without a config file", () => {
    const c = resolveConfig({}, { urls: ["https://www.example.org/"] }, { cwd: "/cwd" });
    assert.equal(c.project, "www.example.org");
    assert.equal(c.outDir, "/cwd/a11y-reports");
    assert.deepEqual(resolveConfig({ baseUrl: "https://a.test" }).pages, ["https://a.test/"]);
});

test("config: clear errors", () => {
    assert.throws(() => resolveConfig({}, {}), /Nothing to scan/);
    assert.throws(() => resolveConfig({}, { urls: ["/about"] }), /set baseUrl/);
    assert.throws(() => resolveConfig({ baseUrl: "https://a.test", page: ["/"] }), /Unknown config key\(s\): page/);
    assert.throws(() => resolveConfig({ baseUrl: "https://a.test", root: "./dist" }), /not both/);
    assert.throws(() => resolveConfig({ pages: ["https://a.test/"], sitemap: "auto" }), /needs baseUrl/);
    assert.throws(() => resolveConfig({ baseUrl: "https://a.test", include: ["blog/**"] }), /starting with "\/"/);
    assert.throws(() => resolveConfig({ baseUrl: "https://a.test", maxPages: 0 }), /maxPages/);
    assert.throws(() => resolveConfig({ baseUrl: "ftp://a.test" }), /http/);
    assert.throws(() => resolveConfig({ baseUrl: "https://a.test", viewport: { width: 0 } }), /viewport/);
    assert.throws(() => resolveConfig({ baseUrl: "https://a.test", standard: "aaa" }), /Unknown standard/);
});

test("config path from --project and --config", () => {
    assert.equal(configPath({ project: "acme" }, { env: {} }), path.join(TOOL_ROOT, "projects", "acme", "a11y.config.json"));
    assert.equal(configPath({ project: "acme" }, { env: { A11Y_PROJECTS_DIR: "/clients" } }), "/clients/acme/a11y.config.json");
    assert.equal(configPath({ project: "./site" }, { cwd: "/repo" }), "/repo/site/a11y.config.json");
    assert.equal(configPath({ config: "cfg.json" }, { cwd: "/repo" }), "/repo/cfg.json");
    assert.equal(configPath({}), null);
});

test("slugify and new project config", () => {
    assert.equal(slugify("Caffè Àlto — Portale"), "caffe-alto-portale");
    assert.deepEqual(newProjectConfig({ project: "acme", baseUrl: "https://acme.test" }), {
        client: "", project: "acme", baseUrl: "https://acme.test", pages: ["/"], standard: "wcag22aa",
    });
    assert.throws(() => newProjectConfig({ project: "x", baseUrl: "nope" }), /baseUrl/);
});

test("site rules group the same rule across pages", () => {
    const v = (id, impact, n) => ({ id, impact, nodes: Array(n).fill({}) });
    const pages = [
        { url: "https://a.test/", violations: [v("color-contrast", "serious", 3), v("region", "moderate", 1)] },
        { url: "https://a.test/b", violations: [v("color-contrast", "serious", 2)] },
        { url: "https://a.test/c", error: "HTTP 500" },
    ];
    assert.deepEqual(
        siteRules(pages).map((s) => [s.rule.id, s.pages, s.elements]),
        [["color-contrast", 2, 5], ["region", 1, 1]]
    );
});
