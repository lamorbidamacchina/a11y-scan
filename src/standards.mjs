// Which axe-core rules a scan runs, and how rule tags read in the reports.

export const IMPACTS = ["critical", "serious", "moderate", "minor"];

// A standard picks the axe-core rules by tag. "wcag22aa" is the same set as
// Accessible Web RAMP's "WCAG 2.2 AA" ruleset.
export const STANDARDS = {
    wcag21aa: {
        label: "WCAG 2.1 AA",
        scope: "WCAG 2.0 and 2.1 at levels A and AA",
        tags: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
    },
    wcag22aa: {
        label: "WCAG 2.2 AA",
        scope: "WCAG 2.0, 2.1 and 2.2 at levels A and AA",
        tags: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"],
    },
};

export const DEFAULT_STANDARD = "wcag22aa";

export function getStandard(id = DEFAULT_STANDARD) {
    const s = STANDARDS[id];
    if (!s) throw new Error(`Unknown standard "${id}". Use one of: ${Object.keys(STANDARDS).join(", ")}`);
    return { id, ...s };
}

// "wcag258" -> "2.5.8", "wcag1412" -> "1.4.12"
export const criteria = (tags) =>
    tags.filter((t) => /^wcag\d{3,}$/.test(t)).map((t) => `${t[4]}.${t[5]}.${t.slice(6)}`);

// The WCAG version and level a rule belongs to: "wcag22aa" -> "WCAG 2.2 AA", "wcag2a" -> "WCAG 2.0 A"
export function ruleLevel(tags) {
    const t = tags.find((x) => /^wcag2[12]?a{1,3}$/.test(x));
    if (!t) return "";
    const [, minor, level] = t.match(/^wcag2(\d?)(a+)$/);
    return `WCAG 2.${minor || "0"} ${level.toUpperCase()}`;
}

export const byImpact = (a, b) =>
    IMPACTS.indexOf(a.impact) - IMPACTS.indexOf(b.impact) || b.nodes.length - a.nodes.length;
