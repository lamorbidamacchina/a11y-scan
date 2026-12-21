// The a11y-scan command.

import { mkdir, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { createInterface } from "node:readline/promises";
import { CONFIG_FILE, configPath, loadConfigFile, resolveConfig, rootFolder, projectsDir, slugify, newProjectConfig } from "./config.mjs";
import { STANDARDS } from "./standards.mjs";
import { targetUrls } from "./discover.mjs";
import { serveFolder } from "./serve.mjs";
import { initWizard } from "./init.mjs";
import { command } from "./command.mjs";

const cmd = command();
import { authFetch, prompt, checkUsername, ENV_USER, ENV_PASSWORD } from "./auth.mjs";
import { scanPages, axeVersion } from "./scan.mjs";
import { renderHtml } from "./reporters/html.mjs";
import { buildWorkbook } from "./reporters/xlsx.mjs";

export const USAGE = `Automated accessibility scan with axe-core. Writes an HTML and an Excel report.

Usage:
  ${cmd} [options] [url-or-path...]
  ${cmd} --root <folder> [options] [path...]
  ${cmd} init                (asks a few questions, with examples)
  ${cmd} init <name> --base-url <url> [--client <name>] [--title <project name>]

Which project (the first that applies):
  -p, --project <name|folder>   a project in the projects folder, or a folder holding ${CONFIG_FILE}
  -c, --config <file>           a config file anywhere
  (neither)                     ./${CONFIG_FILE} if there is one, else only the URLs given

Options:
      --sitemap <url|auto>      also scan every page in this sitemap (indexes are followed);
                                auto looks for it in robots.txt and the usual places
      --max-pages <n>           scan at most this many pages
      --viewports <list>        screen sizes, such as desktop,mobile (default: the config's, else desktop)
      --concurrency <n>         pages scanned at a time, 1 to 16 (default: the config's, else 3)
      --root <folder>           scan a local folder of HTML files, served on 127.0.0.1
      --standard <id>           ${Object.keys(STANDARDS).join(" | ")} (default: the config's, else wcag22aa)
  -o, --out <folder>            where reports go (default: the project's reports/ folder)
  -u, --auth-user <name>        log in with HTTP Basic Auth as this user (staging sites). The
                                password is asked for, or read from ${ENV_PASSWORD}.
                                The user can also come from ${ENV_USER} or the config's auth.username;
                                with "auth" in the config and no user given, both are asked for
  -h, --help                    show this help

The config's pages are always scanned, plus the sitemap's pages when there is a
sitemap. There is no crawler: without a sitemap, only the listed pages are scanned.
URLs and paths given on the command line replace both (--sitemap still applies);
paths are resolved against the config's baseUrl, or the served folder. Projects live in ${projectsDir()}
(set A11Y_PROJECTS_DIR to use another folder).
`;

// A path as typed from here when it is under the current folder, else in full.
const shown = (p) => {
    const r = path.relative(process.cwd(), p);
    return r && !r.startsWith("..") && !path.isAbsolute(r) ? r : p;
};

const exists = (f) => access(f).then(() => true, () => false);

// Local date and time, for folder and file names: "2026-12-21", "2026-12-21_143005"
function stamps(d = new Date()) {
    const pad = (n) => String(n).padStart(2, "0");
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return { date, stamp: `${date}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}` };
}

async function writeProject(dir, config) {
    const file = path.join(dir, CONFIG_FILE);
    await mkdir(dir, { recursive: true });
    await writeFile(file, JSON.stringify(config, null, 4) + "\n", { flag: "wx" });
    return file;
}

// With a name and --base-url, writes the config at once, as scripts expect. Otherwise
// asks for the rest in the terminal.
async function init(name, values, log) {
    const prefill = { name, baseUrl: values["base-url"], client: values.client, title: values.title };
    if (name && prefill.baseUrl && /^https?:\/\//i.test(prefill.baseUrl)) {
        if (slugify(name) !== name) throw new Error(`Use lowercase letters, digits and dashes for the project name, e.g. "${slugify(name)}"`);
        const dir = path.join(projectsDir(), name);
        if (await exists(dir)) throw new Error(`${dir} already exists`);
        const file = await writeProject(dir, newProjectConfig({ client: prefill.client, project: prefill.title ?? name, baseUrl: prefill.baseUrl }));
        log.log(`Created ${shown(file)}\nAdd the pages to scan to "pages", or add "sitemap": "auto". Then run:\n  ${cmd} -p ${name}`);
        return 0;
    }
    if (!process.stdin.isTTY) {
        throw new Error(`No terminal to ask the questions in: give a name and --base-url, e.g. ${cmd} init acme-website --base-url https://acme.example`);
    }

    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.on("SIGINT", () => {
        rl.close();
        log.log("\nCancelled: nothing was written.");
        process.exit(130);
    });
    try {
        const ask = (text) => rl.question(text);
        const { name: chosen, dir, config } = await initWizard({ ask, say: (t) => log.log(t), prefill, projectsRoot: projectsDir(), projectsLabel: shown(projectsDir()) });
        log.log(`\n${shown(path.join(dir, CONFIG_FILE))}:\n${JSON.stringify(config, null, 4)}\n`);
        const answer = (await ask("Create it? (yes/no) [yes]: ")).trim().toLowerCase();
        if (answer && !["y", "yes"].includes(answer)) {
            log.log("Nothing was written.");
            return 0;
        }
        const file = await writeProject(dir, config);
        log.log(
            `Created ${shown(file)}. Scan it with:\n  ${cmd} -p ${chosen}\n` +
                `The config holds more settings, such as include, exclude, maxPages, actions and cookies: see the README.`
        );
        return 0;
    } finally {
        rl.close();
    }
}

export async function main(argv, log = console) {
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: {
            project: { type: "string", short: "p" },
            config: { type: "string", short: "c" },
            sitemap: { type: "string" },
            "max-pages": { type: "string" },
            viewports: { type: "string" },
            concurrency: { type: "string" },
            root: { type: "string" },
            standard: { type: "string" },
            out: { type: "string", short: "o" },
            "auth-user": { type: "string", short: "u" },
            help: { type: "boolean", short: "h" },
            // init only
            "base-url": { type: "string" },
            client: { type: "string" },
            title: { type: "string" },
        },
    });
    if (values.help) {
        log.log(USAGE);
        return 0;
    }
    if (positionals[0] === "init") return init(positionals[1], values, log);
    if (values.project && values.config) throw new Error("Use --project or --config, not both");

    let file = configPath(values);
    if (!file && (await exists(CONFIG_FILE))) file = path.resolve(CONFIG_FILE);
    const fileConfig = file ? await loadConfigFile(file) : {};
    const whole = (name) => {
        if (values[name] == null) return undefined;
        const n = Number(values[name]);
        if (!Number.isInteger(n) || n < 1) throw new Error(`--${name} must be a whole number above 0`);
        return n;
    };
    const cli = {
        urls: positionals, sitemap: values.sitemap, standard: values.standard, out: values.out,
        authUser: values["auth-user"], maxPages: whole("max-pages"), root: values.root,
        viewports: values.viewports, concurrency: whole("concurrency"),
    };
    const configDir = file ? path.dirname(file) : null;
    const root = rootFolder(fileConfig, cli, { configDir });
    const server = root ? await serveFolder(root) : null;
    try {
        const config = resolveConfig(fileConfig, cli, { configDir, localBaseUrl: server?.url });
        return await scan(config, file, log);
    } finally {
        await server?.close();
    }
}

async function scan(config, file, log) {
    if (config.auth) {
        const where = [...config.origins].join(", ");
        if (config.auth.username == null) {
            config.auth.username = checkUsername((await prompt(`Basic Auth user for ${where}: `, { missing: "user name" })).trim());
        }
        if (config.auth.password == null) {
            config.auth.password = await prompt(`Basic Auth password for ${config.auth.username}: `, { hidden: true, missing: "password" });
        }
    }

    log.log(
        `${config.client ? `${config.client} · ` : ""}${config.project}` +
            (file ? ` (${shown(file)})` : "") +
            (config.root ? `\nServing ${shown(config.root)} at ${config.baseUrl}` : "") +
            (config.auth ? `\nLogging in as ${config.auth.username} (Basic Auth)` : "")
    );
    const { urls, notes } = await targetUrls(config, authFetch(config.auth, config.origins));
    for (const note of notes) log.log(note);
    if (!urls.length) throw new Error("No pages to scan");
    const sizes = config.viewports.length > 1 ? ` at ${config.viewports.length} screen sizes (${config.viewports.map((v) => v.name).join(", ")})` : "";
    log.log(
        `Scanning ${urls.length} page(s)${sizes} against ${config.standard.label} with axe-core ${axeVersion}, ` +
            `${config.concurrency} at a time\n`
    );

    const pages = await scanPages(urls, config, log);

    const { date, stamp } = stamps();
    const dir = path.join(config.outDir, stamp);
    const base = path.join(dir, `${slugify(config.project)}-accessibility-${date}`);
    const meta = { client: config.client, project: config.project, standard: config.standard, viewports: config.viewports, axeVersion, date };
    await mkdir(dir, { recursive: true });
    await writeFile(`${base}.html`, renderHtml(pages, meta));
    await buildWorkbook(pages, meta).xlsx.writeFile(`${base}.xlsx`);

    const failed = pages.filter((p) => p.error).length;
    log.log(`\nReport: ${shown(base)}.html (and .xlsx)` + (failed ? `\n${failed} page(s) could not be scanned` : ""));
    return failed ? 1 : 0;
}
