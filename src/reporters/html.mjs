// The HTML report: summary by page, issues across the site, one section per page.

import { IMPACTS, criteria, ruleLevel } from "../standards.mjs";
import { impactCounts, elementCount, siteRules, pagePath, pageName, pageTitle, plural } from "../aggregate.mjs";

export const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function ruleCard(rule, idPrefix) {
    const sc = criteria(rule.tags);
    const items = rule.nodes
        .map(
            (n) => `<li>
        <p class="selector"><code>${esc(n.target.join(" "))}</code></p>
        <pre><code>${esc(n.html)}</code></pre>
        ${n.failureSummary ? `<p class="why">${esc(n.failureSummary).replace(/\n/g, "<br>")}</p>` : ""}
      </li>`
        )
        .join("");
    return `<article class="rule" id="${idPrefix}-${rule.id}">
    <div class="rule-head">
      <h4>${esc(rule.help)}</h4>
      <p class="tags">${rule.impact ? `<span class="impact ${rule.impact}">${rule.impact}</span>` : ""}
        <span class="std">${esc(ruleLevel(rule.tags))}</span></p>
    </div>
    <p>${esc(rule.description)}</p>
    <p class="meta">${sc.length ? `Success criteria ${sc.join(", ")} · ` : ""}rule <code>${rule.id}</code> ·
      <a href="${esc(rule.helpUrl)}">How to fix (Deque University)</a></p>
    <details>
      <summary>${plural(rule.nodes.length, "element")}</summary>
      <ol class="nodes">${items}</ol>
    </details>
  </article>`;
}

// meta: { client, project, standard, axeVersion, date }
export function renderHtml(pages, meta) {
    const { client, project, standard, axeVersion, date, viewports = [] } = meta;
    const several = viewports.length > 1;
    const sizes = viewports.map((v) => `${v.name} (${v.width}×${v.height})`).join(", ");
    const siteList = siteRules(pages);
    const heading = project ? `${project}: accessibility report` : "Accessibility report";

    const pageSections = pages
        .map((p, i) => {
            const id = `page-${i + 1}`;
            if (p.error) {
                return `<section aria-labelledby="${id}"><h2 id="${id}">${esc(pageName(p))}</h2>
        <p class="error">The page could not be scanned: ${esc(p.error)}</p></section>`;
            }
            const c = impactCounts(p.violations);
            return `<section aria-labelledby="${id}">
    <h2 id="${id}"><a href="${esc(p.url)}">${esc(pageName(p))}</a></h2>
    <p class="counts">${IMPACTS.map((imp) => `${c[imp]} ${imp}`).join(", ")}</p>
    <h3>Issues (${p.violations.length})</h3>
    ${p.violations.length ? p.violations.map((v) => ruleCard(v, `${id}-v`)).join("") : "<p>No issues found by the automated rules.</p>"}
    <h3>Needs review (${p.incomplete.length})</h3>
    <p class="note">The checker could not decide these: check each one by hand.</p>
    ${p.incomplete.map((v) => ruleCard(v, `${id}-r`)).join("")}
  </section>`;
        })
        .join("\n");

    const summaryRows = pages
        .map((p, i) => {
            const titleCell = `<th scope="row"><a href="#page-${i + 1}">${esc(pageTitle(p))}</a></th>`;
            const urlCell = `<td class="url">${esc(pagePath(p))}</td>` + (several ? `<td>${esc(p.viewport)}</td>` : "");
            if (p.error) return `<tr>${titleCell}${urlCell}<td colspan="6">${esc(p.error)}</td></tr>`;
            const c = impactCounts(p.violations);
            return `<tr>${titleCell}${urlCell}${IMPACTS.map((imp) => `<td>${c[imp]}</td>`).join("")}<td>${elementCount(p.violations)}</td><td>${p.incomplete.length}</td></tr>`;
        })
        .join("");

    const siteRows = siteList
        .map(
            (s) => `<tr><th scope="row">${esc(s.rule.help)}</th><td><span class="impact ${s.rule.impact}">${s.rule.impact}</span></td>
      <td>${criteria(s.rule.tags).join(", ")}</td><td>${s.pages}</td><td>${s.elements}</td></tr>`
        )
        .join("");

    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(heading)}, ${esc(standard.label)}, ${date}</title>
<style>
  body { font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: #1a1a1a; margin: 0 auto; max-width: 70rem; padding: 2rem 1.5rem 4rem; }
  h1 { font-size: 1.75rem; margin: 0 0 .25rem; }
  h2 { font-size: 1.3rem; margin: 3rem 0 .5rem; padding-top: 1.5rem; border-top: 2px solid #1a1a1a; overflow-wrap: anywhere; }
  h3 { font-size: 1.1rem; margin: 2rem 0 .75rem; }
  h4 { font-size: 1rem; margin: 0; }
  a { color: #1d4ed8; }
  .lead, .counts, .note, .meta, .client { color: #444; }
  .client { margin: 0; font-weight: 600; }
  /* Wide tables scroll on their own, so the page never scrolls sideways (WCAG 1.4.10). */
  .table-wrap { overflow-x: auto; margin: 1rem 0; }
  table { border-collapse: collapse; width: 100%; font-size: .95rem; }
  caption { text-align: left; margin-bottom: .5rem; }
  th, td { text-align: left; padding: .5rem .6rem; border-bottom: 1px solid #d4d4d4; vertical-align: top; }
  thead th { border-bottom: 2px solid #1a1a1a; }
  tbody th, td.url { font-weight: 500; overflow-wrap: break-word; }
  .rule { border: 1px solid #d4d4d4; border-radius: 6px; padding: 1rem 1.25rem; margin: 0 0 1rem; }
  .rule-head { display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap; align-items: baseline; }
  .rule p { margin: .4rem 0; }
  .tags { margin: 0; display: flex; gap: .5rem; }
  .impact, .std { font-size: .75rem; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; padding: .15rem .5rem; border-radius: 3px; white-space: nowrap; }
  .impact { color: #fff; }
  .critical { background: #8b0000; }
  .serious { background: #b3400a; }
  .moderate { background: #7a5c00; }
  .minor { background: #4b5563; }
  .std { border: 1px solid #1a1a1a; }
  details summary { cursor: pointer; font-weight: 600; margin-top: .5rem; }
  .nodes { padding-left: 1.5rem; }
  .nodes li { margin: .75rem 0; padding-bottom: .75rem; border-bottom: 1px dashed #d4d4d4; }
  .selector { font-size: .85rem; word-break: break-all; }
  pre { background: #f4f4f5; padding: .5rem .75rem; overflow-x: auto; font-size: .8rem; white-space: pre-wrap; word-break: break-all; margin: .25rem 0; }
  .why { font-size: .85rem; color: #444; }
  .error { color: #8b0000; font-weight: 600; }
  :focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; }
</style>
</head>
<body>
<header>
  ${client ? `<p class="client">${esc(client)}</p>` : ""}
  <h1>${esc(heading)}, ${esc(standard.label)}</h1>
  <p class="lead">Automated scan, ${date}. ${plural(new Set(pages.map((p) => p.url)).size, "page")}${sizes ? `, ${several ? "screen sizes" : "screen size"} ${esc(sizes)}` : ""}, axe-core ${esc(axeVersion)},
    rules for ${esc(standard.scope)}. Automated rules find part of the WCAG issues only;
    the rest needs testing by hand (keyboard, screen reader, zoom).</p>
</header>
<main>
  <h2 id="summary">Summary by page</h2>
  <div class="table-wrap" role="region" aria-label="Summary by page" tabindex="0">
  <table>
    <caption class="note">Issues per page by severity (one issue = one rule failing, on one or more elements)</caption>
    <thead><tr><th scope="col">Page title</th><th scope="col">Path</th>${several ? '<th scope="col">Screen</th>' : ""}${IMPACTS.map((i) => `<th scope="col">${i[0].toUpperCase() + i.slice(1)}</th>`).join("")}<th scope="col">Elements</th><th scope="col">Needs review</th></tr></thead>
    <tbody>${summaryRows}</tbody>
  </table>
  </div>
  ${siteList.length ? `<h2 id="site">Issues across the site</h2>
  <div class="table-wrap" role="region" aria-label="Issues across the site" tabindex="0">
  <table>
    <thead><tr><th scope="col">Issue</th><th scope="col">Severity</th><th scope="col">Success criteria</th><th scope="col">Pages</th><th scope="col">Elements</th></tr></thead>
    <tbody>${siteRows}</tbody>
  </table>
  </div>` : ""}
  ${pageSections}
</main>
</body>
</html>
`;
}
