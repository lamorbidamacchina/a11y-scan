// Which pages to scan: the pages listed in the config, plus every page in the
// site's sitemap when there is one. There is no crawler: without a sitemap,
// only the listed pages are scanned.

import { gunzipSync } from "node:zlib";

// Where sites usually keep their sitemap, tried in order when robots.txt names none.
export const SITEMAP_CANDIDATES = ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml"];

// URLs that are files, not web pages: left out of the scan.
const FILE_EXTENSIONS =
    /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|csv|txt|xml|json|zip|gz|rar|7z|jpe?g|png|gif|webp|avif|svg|ico|bmp|tiff?|mp3|mp4|m4a|wav|ogg|webm|mov|avi|woff2?|ttf|otf|eot|css|js)$/i;
export const isFileUrl = (url) => FILE_EXTENSIONS.test(new URL(url).pathname);

export function parseSitemap(xml) {
    const locs = [...xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s\]]+)\s*(?:\]\]>)?\s*<\/loc>/g)].map((m) =>
        m[1].replace(/&amp;/g, "&")
    );
    return { isIndex: /<sitemapindex[\s>]/.test(xml), locs };
}

// The body of a response as text, unzipping .gz sitemaps.
async function bodyText(res) {
    const buf = Buffer.from(await res.arrayBuffer());
    return (buf[0] === 0x1f && buf[1] === 0x8b ? gunzipSync(buf) : buf).toString("utf8");
}

async function fetchText(url, fetchImpl) {
    const res = await fetchImpl(url);
    if (res.status === 401) throw new Error(`${url}: HTTP 401: the site asks for a login, or the one given is wrong (see --auth-user)`);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return bodyText(res);
}

// Follows sitemap indexes (such as WordPress's wp-sitemap.xml) down to the pages.
export async function urlsFromSitemap(url, fetchImpl = fetch, seen = new Set()) {
    if (seen.has(url)) return [];
    seen.add(url);
    const { isIndex, locs } = parseSitemap(await fetchText(url, fetchImpl));
    if (!isIndex) return locs;
    const nested = [];
    for (const loc of locs) nested.push(...(await urlsFromSitemap(loc, fetchImpl, seen)));
    return nested;
}

// The site's sitemaps: those robots.txt names, else the first usual place that has one.
export async function findSitemaps(baseUrl, fetchImpl = fetch) {
    try {
        const res = await fetchImpl(new URL("/robots.txt", baseUrl).href);
        if (res.ok) {
            const named = [...(await bodyText(res)).matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => new URL(m[1], baseUrl).href);
            if (named.length) return [...new Set(named)];
        }
    } catch {
        // No robots.txt: try the usual places.
    }
    for (const candidate of SITEMAP_CANDIDATES) {
        const url = new URL(candidate, baseUrl).href;
        try {
            const res = await fetchImpl(url);
            if (res.ok && /<(urlset|sitemapindex)[\s>]/.test(await bodyText(res))) return [url];
        } catch {
            // Not there: try the next one.
        }
    }
    return [];
}

// "/blog/**" matches every path under /blog/; "/news/*" one level only.
// Patterns match the path and query of a URL, from its first "/": "/search?q=*" works.
export function pathPattern(pattern) {
    const re = pattern
        .split(/(\*\*|\*)/)
        .map((part) => (part === "**" ? ".*" : part === "*" ? "[^/]*" : part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")))
        .join("");
    return new RegExp(`^${re}$`);
}

const pathOf = (url) => {
    const u = new URL(url);
    return u.pathname + u.search;
};

// The URLs to scan for a resolved config, and notes on what was left out and why.
//   config: { baseUrl, pages, sitemap, include, exclude, maxPages, origins, local }
export async function targetUrls(config, fetchImpl = fetch) {
    const { baseUrl, pages, sitemap, include = [], exclude = [], maxPages, origins, local } = config;
    const notes = [];

    let sitemaps = [];
    if (sitemap === "auto") {
        sitemaps = await findSitemaps(baseUrl, fetchImpl);
        notes.push(
            sitemaps.length
                ? `Sitemap: ${sitemaps.join(", ")}`
                : `No sitemap found (robots.txt, ${SITEMAP_CANDIDATES.join(", ")}): scanning the pages in the config only`
        );
    } else if (sitemap) {
        sitemaps = [sitemap];
    }

    let fromSitemap = [];
    for (const s of sitemaps) fromSitemap.push(...(await urlsFromSitemap(s, fetchImpl)));
    const found = fromSitemap.length;

    // A local folder's sitemap lists the live site's addresses: scan the same paths here.
    if (local) fromSitemap = fromSitemap.map((u) => new URL(pathOf(u), baseUrl).href);

    const dropped = (n, why) => n && notes.push(`Left out ${n} sitemap URL(s): ${why}`);
    let before = fromSitemap.length;
    fromSitemap = fromSitemap.filter((u) => origins.has(new URL(u).origin));
    dropped(before - fromSitemap.length, "on another site");
    before = fromSitemap.length;
    fromSitemap = fromSitemap.filter((u) => !isFileUrl(u));
    dropped(before - fromSitemap.length, "files, not pages (PDF, images, documents)");
    if (include.length) {
        const res = include.map(pathPattern);
        before = fromSitemap.length;
        fromSitemap = fromSitemap.filter((u) => res.some((re) => re.test(pathOf(u))));
        dropped(before - fromSitemap.length, `not matching include ${include.join(", ")}`);
    }
    if (exclude.length) {
        const res = exclude.map(pathPattern);
        before = fromSitemap.length;
        fromSitemap = fromSitemap.filter((u) => !res.some((re) => re.test(pathOf(u))));
        dropped(before - fromSitemap.length, `matching exclude ${exclude.join(", ")}`);
    }
    if (sitemaps.length && found === 0) notes.push("The sitemap lists no pages");

    // The config's own pages always come first, and are never filtered out.
    let urls = [...new Set([...pages, ...fromSitemap])];
    if (!urls.length && baseUrl) urls = [baseUrl];
    if (maxPages && urls.length > maxPages) {
        notes.push(`Scanning the first ${maxPages} of ${urls.length} pages (maxPages)`);
        urls = urls.slice(0, maxPages);
    }
    return { urls, notes };
}
