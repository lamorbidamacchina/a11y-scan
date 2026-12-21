// Serves a local folder of HTML files (a static site build, say) on 127.0.0.1,
// so it can be scanned without starting a web server first.

import http from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";

const TYPES = {
    ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8", ".css": "text/css",
    ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".xml": "application/xml",
    ".txt": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon",
    ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf", ".pdf": "application/pdf",
    ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".vtt": "text/vtt", ".wasm": "application/wasm",
};

const statOrNull = (f) => stat(f).catch(() => null);

// The file for a URL path: the file itself, a folder's index.html, or "about" -> about.html.
// Returns { file } or { redirect } or null. Never leaves root.
export async function resolveFile(root, urlPath) {
    let rel;
    try {
        rel = decodeURIComponent(urlPath);
    } catch {
        return null;
    }
    const file = path.join(root, rel);
    if (file !== root && !file.startsWith(root + path.sep)) return null;
    const s = await statOrNull(file);
    if (s?.isFile()) return { file };
    if (s?.isDirectory()) {
        if (!urlPath.endsWith("/")) return { redirect: urlPath + "/" };
        const index = path.join(file, "index.html");
        return (await statOrNull(index))?.isFile() ? { file: index } : null;
    }
    if (!path.extname(file) && (await statOrNull(file + ".html"))?.isFile()) return { file: file + ".html" };
    return null;
}

// Starts the server on a free port. Returns { url, close() }.
export async function serveFolder(folder) {
    const root = path.resolve(folder);
    const s = await statOrNull(root);
    if (!s?.isDirectory()) throw new Error(`root: ${root} is not a folder`);

    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, "http://localhost");
        const found = await resolveFile(root, url.pathname);
        if (!found) {
            res.writeHead(404, { "content-type": "text/plain" });
            return res.end("Not found");
        }
        if (found.redirect) {
            res.writeHead(301, { location: found.redirect + url.search });
            return res.end();
        }
        res.writeHead(200, { "content-type": TYPES[path.extname(found.file).toLowerCase()] ?? "application/octet-stream" });
        createReadStream(found.file).pipe(res);
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    return {
        url: `http://127.0.0.1:${server.address().port}/`,
        close: () =>
            new Promise((resolve) => {
                server.close(resolve);
                server.closeAllConnections();
            }),
    };
}
