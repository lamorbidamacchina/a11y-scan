import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { initWizard } from "../src/init.mjs";
import { resolveConfig } from "../src/config.mjs";

// Answers the questions in order; records what was asked and said.
function script(answers) {
    const asked = [];
    const said = [];
    return {
        asked,
        said,
        ask: async (text) => {
            asked.push(text);
            if (!answers.length) throw new Error(`No answer left for: ${text}`);
            return answers.shift();
        },
        say: (text) => said.push(text),
    };
}

const site = (docs) => async (url) => {
    const body = docs[url];
    const status = typeof body === "number" ? body : body != null ? 200 : 404;
    return { ok: status === 200, status, arrayBuffer: async () => Buffer.from(typeof body === "string" ? body : "") };
};

async function withProjects(fn) {
    const dir = await mkdtemp(path.join(tmpdir(), "a11y-init-"));
    try {
        return await fn(dir);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

test("init: a site with a sitemap, defaults accepted", () =>
    withProjects(async (projectsRoot) => {
        const s = script(["https://www.acme.test", "Acme", "", "", "", "", "", "", ""]);
        const fetchImpl = site({ "https://www.acme.test/": "<html>", "https://www.acme.test/sitemap.xml": "<urlset></urlset>" });
        const { name, config } = await initWizard({ ...s, projectsRoot, fetchImpl });
        assert.equal(name, "www-acme-test");
        assert.deepEqual(config, {
            client: "Acme", project: "www.acme.test", baseUrl: "https://www.acme.test/", pages: ["/"], sitemap: "auto", standard: "wcag22aa",
        });
        assert.match(s.asked[0], /\(e\.g\. https:\/\/www\.acme\.example or \.\/dist\)/);
        assert.match(s.asked[2], /\[www\.acme\.test\]/);
        assert.ok(s.said.some((t) => /Sitemap found: https:\/\/www.acme.test\/sitemap.xml/.test(t)));
        assert.doesNotThrow(() => resolveConfig(config, {}, { configDir: path.join(projectsRoot, name), env: {} }));
    }));

test("init: wrong answers are asked again; a staging site behind a password", () =>
    withProjects(async (projectsRoot) => {
        await mkdir(path.join(projectsRoot, "taken"));
        const s = script([
            "ftp://x", "https://staging.acme.test", "", "Acme staging", "Bad Name", "taken", "acme-staging",
            "/, contact", "/, /contact/", "maybe", "", "tablet", "both", "", "stg:1", "stg", "wcag3", "wcag21aa",
        ]);
        const { name, config } = await initWizard({ ...s, projectsRoot, fetchImpl: site({ "https://staging.acme.test/": 401 }) });
        assert.equal(name, "acme-staging");
        assert.deepEqual(config, {
            project: "Acme staging", baseUrl: "https://staging.acme.test/", pages: ["/", "/contact/"],
            viewports: ["desktop", "mobile"], standard: "wcag21aa", auth: { type: "basic", username: "stg" },
        });
        assert.ok(s.said.some((t) => /asks for a password/.test(t)));
        assert.ok(s.said.some((t) => /already exists/.test(t)));
        assert.ok(s.said.some((t) => /"contact" is not a path/.test(t)));
        assert.ok(s.asked.some((t) => /HTTP Basic Auth\? \(yes\/no\) \[yes\]/.test(t)));
    }));

test("init: a site that does not answer, and a local folder", () =>
    withProjects(async (projectsRoot) => {
        const down = async () => {
            throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
        };
        let s = script(["https://gone.test", "", "", "", "", "", "", "", ""]);
        let r = await initWizard({ ...s, projectsRoot, fetchImpl: down });
        assert.ok(s.said.some((t) => /does not answer \(ENOTFOUND\)/.test(t)));
        assert.equal(r.config.sitemap, undefined);

        const cwd = await mkdtemp(path.join(tmpdir(), "a11y-site-"));
        try {
            await mkdir(path.join(cwd, "dist"));
            await writeFile(path.join(cwd, "dist", "sitemap.xml"), "<urlset></urlset>");
            s = script(["./missing", "./dist", "", "Docs", "", "", "", "mobile", ""]);
            r = await initWizard({ ...s, projectsRoot, cwd });
            assert.equal(r.config.root, path.relative(path.join(projectsRoot, "docs"), path.join(cwd, "dist")));
            assert.equal(r.config.sitemap, "auto");
            assert.deepEqual(r.config.viewports, ["mobile"]);
            assert.ok(!s.asked.some((t) => /Basic Auth/.test(t)));
            assert.ok(s.said.some((t) => /is not a folder/.test(t)));
        } finally {
            await rm(cwd, { recursive: true, force: true });
        }
    }));

test("init: answers from the command line are not asked again", () =>
    withProjects(async (projectsRoot) => {
        const s = script(["", "", "", "", ""]);
        const { name, config } = await initWizard({
            ...s, projectsRoot, fetchImpl: site({ "https://acme.test/": "<html>" }),
            prefill: { name: "acme", baseUrl: "https://acme.test", client: "Acme", title: "Acme website" },
        });
        assert.equal(name, "acme");
        assert.equal(config.project, "Acme website");
        assert.equal(s.asked.length, 5);
        assert.ok(!s.asked.some((t) => /Client|Project name|Folder name|Site address/.test(t)));
    }));
