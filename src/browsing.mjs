// How pages are opened: screen sizes, steps run before each scan, and cookies.

// Screen sizes by name. "mobile" is a phone in portrait, with touch.
export const VIEWPORT_PRESETS = {
    desktop: { name: "desktop", width: 1366, height: 900 },
    mobile: { name: "mobile", width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true },
};

const positiveInt = (n) => Number.isInteger(n) && n > 0;

function oneViewport(v, i) {
    if (typeof v === "string") {
        if (!VIEWPORT_PRESETS[v]) throw new Error(`Unknown viewport "${v}". Use ${Object.keys(VIEWPORT_PRESETS).join(" or ")}, or { "name", "width", "height" }`);
        return { ...VIEWPORT_PRESETS[v] };
    }
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(`viewports[${i}] must be a name or { "name", "width", "height" }`);
    const unknown = Object.keys(v).filter((k) => !["name", "width", "height", "mobile"].includes(k));
    if (unknown.length) throw new Error(`Unknown viewport key(s): ${unknown.join(", ")}. Known keys: name, width, height, mobile`);
    if (!positiveInt(v.width) || !positiveInt(v.height)) throw new Error(`viewports[${i}] needs a whole width and height, in pixels`);
    const mobile = v.mobile === true;
    return {
        name: typeof v.name === "string" && v.name.trim() ? v.name.trim() : `${v.width}×${v.height}`,
        width: v.width,
        height: v.height,
        ...(mobile ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}),
    };
}

// The screen sizes to scan at, from --viewports, the config's viewports, or its older
// single viewport: { width, height }. Desktop when nothing is set.
export function resolveViewports({ viewports, viewport } = {}, cliViewports) {
    if (cliViewports) viewports = cliViewports.split(",").map((s) => s.trim()).filter(Boolean);
    else if (viewports != null && viewport != null) throw new Error("Set either viewports or viewport in the config, not both");
    if (viewports == null) {
        return [viewport == null ? { ...VIEWPORT_PRESETS.desktop } : oneViewport({ name: "desktop", ...VIEWPORT_PRESETS.desktop, ...viewport }, 0)];
    }
    if (!Array.isArray(viewports) || !viewports.length) throw new Error('viewports must be a list, such as ["desktop", "mobile"]');
    const list = viewports.map(oneViewport);
    const names = list.map((v) => v.name);
    const twice = names.find((n, i) => names.indexOf(n) !== i);
    if (twice) throw new Error(`Two viewports are named "${twice}"`);
    return list;
}

// Steps run on each page after it loads and before it is scanned, such as closing a
// cookie banner. Each step is one of:
//   { "click": "selector" }    click the first match, if there is one
//   { "remove": "selector" }   take every match out of the page
//   { "waitFor": "selector" }  wait until a match appears (fails the page after the timeout)
//   { "wait": 500 }            wait this many milliseconds
export const ACTIONS = ["click", "remove", "waitFor", "wait"];

export function resolveActions(actions) {
    if (actions == null) return [];
    if (!Array.isArray(actions)) throw new Error('actions must be a list, such as [{ "click": "#accept-cookies" }]');
    return actions.map((a, i) => {
        const keys = a && typeof a === "object" && !Array.isArray(a) ? Object.keys(a) : [];
        if (keys.length !== 1 || !ACTIONS.includes(keys[0])) {
            throw new Error(`actions[${i}] must have one of: ${ACTIONS.join(", ")}, such as { "click": "#accept-cookies" }`);
        }
        const [type] = keys;
        const value = a[type];
        if (type === "wait") {
            if (!Number.isInteger(value) || value < 0 || value > 60000) throw new Error(`actions[${i}]: wait takes milliseconds, from 0 to 60000`);
        } else if (typeof value !== "string" || !value.trim()) {
            throw new Error(`actions[${i}]: ${type} takes a CSS selector`);
        }
        return { type, value };
    });
}

// Cookies set before the first page opens, on each of the site's hosts:
// [{ "name": "cookie_consent", "value": "dismissed" }], optionally with "path".
export function resolveCookies(cookies, origins) {
    if (cookies == null) return [];
    if (!Array.isArray(cookies)) throw new Error('cookies must be a list, such as [{ "name": "consent", "value": "yes" }]');
    const list = cookies.map((c, i) => {
        if (!c || typeof c !== "object" || typeof c.name !== "string" || !c.name || typeof c.value !== "string") {
            throw new Error(`cookies[${i}] needs a name and a value, both text`);
        }
        const unknown = Object.keys(c).filter((k) => !["name", "value", "path"].includes(k));
        if (unknown.length) throw new Error(`Unknown cookie key(s): ${unknown.join(", ")}. Known keys: name, value, path`);
        return { name: c.name, value: c.value, path: c.path ?? "/" };
    });
    return [...origins].flatMap((origin) => {
        const { hostname, protocol } = new URL(origin);
        return list.map((c) => ({ ...c, domain: hostname, secure: protocol === "https:" }));
    });
}
