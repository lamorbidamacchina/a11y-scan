// Which pages to scan: a list of URLs, or every page in a sitemap.

export function parseSitemap(xml) {
    const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
    return { isIndex: /<sitemapindex[\s>]/.test(xml), locs };
}

// Follows sitemap indexes (such as WordPress's wp-sitemap.xml) down to the pages.
export async function urlsFromSitemap(url, fetchImpl = fetch) {
    const res = await fetchImpl(url);
    if (res.status === 401) throw new Error(`${url}: HTTP 401: the site asks for a login, or the one given is wrong (see --auth-user)`);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const { isIndex, locs } = parseSitemap(await res.text());
    if (!isIndex) return locs;
    const nested = [];
    for (const loc of locs) nested.push(...(await urlsFromSitemap(loc, fetchImpl)));
    return nested;
}

// The URLs of a resolved config, without duplicates.
export async function targetUrls({ pages, sitemap }, fetchImpl = fetch) {
    const urls = sitemap ? await urlsFromSitemap(sitemap, fetchImpl) : pages;
    return [...new Set(urls)];
}
