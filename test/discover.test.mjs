import { test } from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { targetUrls, findSitemaps, pathPattern, isFileUrl, parseSitemap } from "../src/discover.mjs";
import { resolveConfig } from "../src/config.mjs";
import { resolveFile, serveFolder } from "../src/serve.mjs";

// A fake site: path -> body (string or Buffer); anything else is a 404.
const site = (docs) => async (url) => {
    const body = docs[url];
    return { ok: body != null, status: body != null ? 200 : 404, arrayBuffer: async () => Buffer.from(body ?? "") };
};
const urlset = (...paths) => `<urlset>${paths.map((p) => `<url><loc>https://a.test${p}</loc></url>`).join("")}</urlset>`;
const config = (file, cli = {}) => resolveConfig({ baseUrl: "https://a.test", ...file }, cli, { env: {} });

test("parse sitemap with CDATA", () => {
    assert.deepEqual(parseSitemap("<urlset><url><loc><![CDATA[https://a.test/x?a=1&b=2]]></loc></url></urlset>").locs, ["https://a.test/x?a=1&b=2"]);
});

test("find sitemaps: robots.txt first, then the usual places", async () => {
    assert.deepEqual(
        await findSitemaps("https://a.test/", site({
            "https://a.test/robots.txt": "User-agent: *\nSitemap: https://a.test/s1.xml\nsitemap:/s2.xml.gz\n",
        })),
        ["https://a.test/s1.xml", "https://a.test/s2.xml.gz"]
    );
    assert.deepEqual(
        await findSitemaps("https://a.test/", site({
            "https://a.test/robots.txt": "User-agent: *\nDisallow:",
            "https://a.test/sitemap.xml": "<html>not a sitemap</html>",
            "https://a.test/wp-sitemap.xml": "<sitemapindex></sitemapindex>",
        })),
        ["https://a.test/wp-sitemap.xml"]
    );
    assert.deepEqual(await findSitemaps("https://a.test/", site({})), []);
});

test("sitemap auto: config pages first, sitemap added, gz read", async () => {
    const fetch = site({ "https://a.test/sitemap.xml": gzipSync(urlset("/", "/about/", "/extra/")) });
    const { urls, notes } = await targetUrls(config({ pages: ["/extra/", "/not-in-sitemap/"], sitemap: "auto" }), fetch);
    assert.deepEqual(urls, ["https://a.test/extra/", "https://a.test/not-in-sitemap/", "https://a.test/", "https://a.test/about/"]);
    assert.match(notes[0], /Sitemap: https:\/\/a.test\/sitemap.xml/);
});

test("sitemap auto with no sitemap: only the config's pages, or the home page", async () => {
    let r = await targetUrls(config({ pages: ["/a/"], sitemap: "auto" }), site({}));
    assert.deepEqual(r.urls, ["https://a.test/a/"]);
    assert.match(r.notes[0], /No sitemap found/);
    r = await targetUrls(config({ sitemap: "auto" }), site({}));
    assert.deepEqual(r.urls, ["https://a.test/"]);
});

test("files, other sites, include, exclude and maxPages", async () => {
    const xml = urlset("/", "/blog/", "/blog/one/", "/blog/two/", "/blog/2020/old/", "/files/report.pdf", "/img/logo.PNG", "/shop/")
        .replace("</urlset>", "<url><loc>https://cdn.other.test/page/</loc></url></urlset>");
    const fetch = site({ "https://a.test/sm.xml": xml });

    let r = await targetUrls(config({ sitemap: "/sm.xml", exclude: ["/blog/*/*/**"] }), fetch);
    assert.deepEqual(r.urls.map((u) => new URL(u).pathname), ["/", "/blog/", "/blog/one/", "/blog/two/", "/shop/"]);
    assert.ok(r.notes.some((n) => /1 sitemap URL\(s\): on another site/.test(n)));
    assert.ok(r.notes.some((n) => /2 sitemap URL\(s\): files/.test(n)));

    r = await targetUrls(config({ pages: ["/contact/"], sitemap: "/sm.xml", include: ["/blog/**"], maxPages: 3 }), fetch);
    assert.deepEqual(r.urls.map((u) => new URL(u).pathname), ["/contact/", "/blog/", "/blog/one/"]);
    assert.ok(r.notes.some((n) => /first 3 of 5/.test(n)));

    r = await targetUrls(config({ sitemap: "/sm.xml" }, { maxPages: 2 }), fetch);
    assert.equal(r.urls.length, 2);
});

test("command-line URLs replace the config's pages and sitemap", async () => {
    const r = await targetUrls(config({ pages: ["/a/"], sitemap: "auto" }, { urls: ["/b/"] }), site({}));
    assert.deepEqual(r.urls, ["https://a.test/b/"]);
});

test("path patterns and file URLs", () => {
    assert.ok(pathPattern("/blog/**").test("/blog/a/b/"));
    assert.ok(!pathPattern("/blog/*").test("/blog/a/b/"));
    assert.ok(pathPattern("/blog/*").test("/blog/a"));
    assert.ok(pathPattern("/search?q=*").test("/search?q=x"));
    assert.ok(!pathPattern("/p?ge").test("/page"));
    assert.ok(pathPattern("/a.b").test("/a.b") && !pathPattern("/a.b").test("/aXb"));
    assert.equal(isFileUrl("https://a.test/doc.PDF"), true);
    assert.equal(isFileUrl("https://a.test/blog/"), false);
    assert.equal(isFileUrl("https://a.test/v1.2/page"), false);
});

test("local folder: files, index.html, pretty URLs, no way out", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "a11y-root-"));
    try {
        await mkdir(path.join(root, "docs"));
        await writeFile(path.join(root, "index.html"), "<!DOCTYPE html><title>Home</title>");
        await writeFile(path.join(root, "about.html"), "<!DOCTYPE html><title>About</title>");
        await writeFile(path.join(root, "docs", "index.html"), "<!DOCTYPE html><title>Docs</title>");
        await writeFile(path.join(root, "sitemap.xml"), `<urlset><url><loc>https://live.example/about</loc></url><url><loc>https://live.example/docs/</loc></url></urlset>`);
        assert.deepEqual(await resolveFile(root, "/"), { file: path.join(root, "index.html") });
        assert.deepEqual(await resolveFile(root, "/about"), { file: path.join(root, "about.html") });
        assert.deepEqual(await resolveFile(root, "/docs"), { redirect: "/docs/" });
        assert.equal(await resolveFile(root, "/../../etc/passwd"), null);
        assert.equal(await resolveFile(root, "/%2e%2e/%2e%2e/etc/passwd"), null);
        assert.equal(await resolveFile(root, "/missing"), null);

        const server = await serveFolder(root);
        try {
            const res = await fetch(server.url + "docs/");
            assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
            assert.match(await res.text(), /Docs/);
            // The folder's sitemap lists the live site: its paths are scanned in the folder.
            const c = resolveConfig({ root: ".", sitemap: "auto" }, {}, { configDir: root, env: {}, localBaseUrl: server.url });
            assert.equal(c.project, path.basename(root));
            const { urls } = await targetUrls(c);
            assert.deepEqual(urls, [server.url + "about", server.url + "docs/"]);
        } finally {
            await server.close();
        }
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

test("command-line URLs with --sitemap auto: the first URL's site", async () => {
    const c = resolveConfig({}, { urls: ["https://a.test/x/"], sitemap: "auto" }, { env: {} });
    assert.equal(c.baseUrl, "https://a.test/");
    const r = await targetUrls(c, site({ "https://a.test/sitemap.xml": urlset("/", "/x/", "/y/") }));
    assert.deepEqual(r.urls, ["https://a.test/x/", "https://a.test/", "https://a.test/y/"]);
});
