// Counts shared by the reports.

import { IMPACTS } from "./standards.mjs";

export function impactCounts(list) {
    const c = Object.fromEntries(IMPACTS.map((i) => [i, 0]));
    for (const v of list) if (v.impact in c) c[v.impact]++;
    return c;
}

export const elementCount = (list) => list.reduce((s, v) => s + v.nodes.length, 0);

// The same rule across all pages: how many pages and elements it touches.
// With several screen sizes, a page counts once, and its elements at every size.
export function siteRules(pages) {
    const rules = new Map();
    for (const p of pages.filter((p) => !p.error)) {
        for (const v of p.violations) {
            const s = rules.get(v.id) ?? { rule: v, urls: new Set(), pages: 0, elements: 0 };
            s.urls.add(p.url);
            s.pages = s.urls.size;
            s.elements += v.nodes.length;
            rules.set(v.id, s);
        }
    }
    return [...rules.values()].sort(
        (a, b) => IMPACTS.indexOf(a.rule.impact) - IMPACTS.indexOf(b.rule.impact) || b.elements - a.elements
    );
}

// How a page is named in the reports: its HTML title, then its path from the site root.
export function pagePath(p) {
    const u = new URL(p.url);
    return u.pathname + u.search;
}
const at = (p) => (p.viewport ? `, ${p.viewport}` : "");
export const pageName = (p) => (p.title ? `${p.title} (${pagePath(p)}${at(p)})` : `${pagePath(p)}${at(p)}`);
export const pageTitle = (p) => p.title || (p.error ? "Not scanned" : "(no title)");
export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
