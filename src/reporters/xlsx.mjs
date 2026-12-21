// The Excel report: an Issues sheet (one row per issue per page) and an
// Elements sheet (one row per affected element).

import ExcelJS from "exceljs";
import { criteria, ruleLevel } from "../standards.mjs";
import { pagePath, pageTitle } from "../aggregate.mjs";

const header = (ws) => {
    ws.getRow(1).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
};

export function buildWorkbook(pages, { client, project } = {}) {
    // A Screen column only when the scan ran at several screen sizes.
    const screen = pages.some((p) => p.viewport) ? [{ header: "Screen", key: "screen", width: 11 }] : [];
    const wb = new ExcelJS.Workbook();
    wb.title = [project, "Accessibility report"].filter(Boolean).join(": ");
    if (client) wb.company = client;

    const issues = wb.addWorksheet("Issues");
    issues.columns = [
        { header: "Page title", key: "title", width: 40 },
        { header: "Path", key: "url", width: 35 },
        ...screen,
        { header: "Type", key: "type", width: 13 },
        { header: "Issue", key: "issue", width: 55 },
        { header: "Severity", key: "impact", width: 11 },
        { header: "Standard", key: "std", width: 13 },
        { header: "Success criteria", key: "sc", width: 15 },
        { header: "Elements", key: "count", width: 10 },
        { header: "Rule", key: "rule", width: 26 },
        { header: "How to fix", key: "help", width: 50 },
    ];
    const elements = wb.addWorksheet("Elements");
    elements.columns = [
        { header: "Page title", key: "title", width: 40 },
        { header: "Path", key: "url", width: 35 },
        ...screen,
        { header: "Type", key: "type", width: 13 },
        { header: "Issue", key: "issue", width: 45 },
        { header: "Severity", key: "impact", width: 11 },
        { header: "Element (selector)", key: "sel", width: 45 },
        { header: "HTML", key: "html", width: 60 },
        { header: "What to fix", key: "why", width: 70 },
    ];
    for (const p of pages.filter((p) => !p.error)) {
        for (const [type, list] of [["Issue", p.violations], ["Needs review", p.incomplete]]) {
            for (const v of list) {
                issues.addRow({
                    title: { text: pageTitle(p), hyperlink: p.url }, url: pagePath(p), screen: p.viewport, type, issue: v.help, impact: v.impact,
                    std: ruleLevel(v.tags), sc: criteria(v.tags).join(", "), count: v.nodes.length, rule: v.id,
                    help: { text: v.helpUrl, hyperlink: v.helpUrl },
                });
                for (const n of v.nodes) {
                    elements.addRow({
                        title: { text: pageTitle(p), hyperlink: p.url }, url: pagePath(p), screen: p.viewport, type, issue: v.help, impact: v.impact,
                        sel: n.target.join(" "), html: n.html, why: n.failureSummary,
                    });
                }
            }
        }
    }
    header(issues);
    header(elements);
    return wb;
}
