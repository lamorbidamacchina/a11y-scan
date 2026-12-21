// HTTP Basic Auth, for staging sites behind a password.
//
// The password never goes in a config file: it comes from A11Y_AUTH_PASSWORD or
// is asked for in the terminal. The credentials are sent only to the site's own
// origins, never to third-party scripts, fonts or embeds on its pages.

export const ENV_USER = "A11Y_AUTH_USER";
export const ENV_PASSWORD = "A11Y_AUTH_PASSWORD";

// Who to log in as, from the command line, the environment and the config, in that order.
// Returns null when the scan needs no login. A null username or password is asked for in the terminal.
export function authSettings({ cliUser, configAuth, env = process.env }) {
    if (configAuth != null) {
        if (typeof configAuth !== "object" || Array.isArray(configAuth)) throw new Error('auth must be an object, e.g. { "type": "basic", "username": "staging" }');
        const unknown = Object.keys(configAuth).filter((k) => !["type", "username"].includes(k));
        if (unknown.includes("password")) throw new Error(`Do not put the password in the config: set ${ENV_PASSWORD}, or type it when asked`);
        if (unknown.length) throw new Error(`Unknown auth key(s): ${unknown.join(", ")}. Known keys: type, username`);
        if ((configAuth.type ?? "basic") !== "basic") throw new Error(`auth.type "${configAuth.type}" is not supported: use "basic"`);
    }
    const username = cliUser ?? env[ENV_USER] ?? configAuth?.username;
    if (username == null) return configAuth ? { username: null, password: env[ENV_PASSWORD] ?? null } : null;
    checkUsername(username);
    return { username, password: env[ENV_PASSWORD] ?? null };
}

export function checkUsername(username) {
    if (!username || username.includes(":")) throw new Error("The Basic Auth user name cannot be empty or contain a colon");
    return username;
}

export const basicHeader = ({ username, password }) =>
    "Basic " + Buffer.from(`${username}:${password}`, "utf8").toString("base64");

// Whether a request URL belongs to one of the site's origins.
export const sameOrigin = (url, origins) => {
    try {
        return origins.has(new URL(url).origin);
    } catch {
        return false;
    }
};

// fetch() that logs in on the site's origins only (for sitemaps).
export function authFetch(auth, origins, fetchImpl = fetch) {
    if (!auth) return fetchImpl;
    const authorization = basicHeader(auth);
    return (url, init = {}) =>
        sameOrigin(url, origins)
            ? fetchImpl(url, { ...init, headers: { ...init.headers, authorization } })
            : fetchImpl(url, init);
}

// Asks for a value in the terminal; with hidden, what is typed is not shown.
export function prompt(question, { hidden = false, missing, input = process.stdin, output = process.stderr } = {}) {
    return new Promise((resolve, reject) => {
        if (!input.isTTY) {
            reject(new Error(`No terminal to ask for the ${missing} in: set ${missing === "password" ? ENV_PASSWORD : ENV_USER}`));
            return;
        }
        let value = "";
        const finish = (err) => {
            input.setRawMode(false);
            input.pause();
            input.removeListener("data", onData);
            output.write("\n");
            err ? reject(err) : resolve(value);
        };
        const onData = (chunk) => {
            for (const c of chunk) {
                if (c === "\r" || c === "\n" || c === "\u0004") return finish();
                if (c === "\u0003") return finish(new Error("Cancelled"));
                if (c === "\u007f" || c === "\b") {
                    if (value && !hidden) output.write("\b \b");
                    value = value.slice(0, -1);
                } else if (c >= " ") {
                    value += c;
                    if (!hidden) output.write(c);
                }
            }
        };
        output.write(question);
        input.setRawMode(true);
        input.setEncoding("utf8");
        input.on("data", onData);
        input.resume();
    });
}
