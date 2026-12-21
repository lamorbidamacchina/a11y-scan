import { test } from "node:test";
import assert from "node:assert/strict";
import { authSettings, authFetch, basicHeader, sameOrigin } from "../src/auth.mjs";
import { resolveConfig } from "../src/config.mjs";

test("auth settings: command line, then environment, then config", () => {
    assert.equal(authSettings({ env: {} }), null);
    assert.deepEqual(authSettings({ cliUser: "cli", configAuth: { username: "cfg" }, env: { A11Y_AUTH_USER: "env" } }), { username: "cli", password: null });
    assert.deepEqual(authSettings({ configAuth: { username: "cfg" }, env: { A11Y_AUTH_USER: "env", A11Y_AUTH_PASSWORD: "pw" } }), { username: "env", password: "pw" });
    assert.deepEqual(authSettings({ configAuth: { type: "basic", username: "cfg" }, env: {} }), { username: "cfg", password: null });
});

test("auth settings: errors", () => {
    assert.throws(() => authSettings({ configAuth: { username: "a", password: "b" }, env: {} }), /Do not put the password in the config/);
    assert.throws(() => authSettings({ configAuth: { type: "digest", username: "a" }, env: {} }), /not supported/);
    assert.deepEqual(authSettings({ configAuth: { type: "basic" }, env: {} }), { username: null, password: null });
    assert.throws(() => authSettings({ cliUser: "a:b", env: {} }), /colon/);
});

test("basic header", () => {
    assert.equal(basicHeader({ username: "Aladdin", password: "open sesame" }), "Basic QWxhZGRpbjpvcGVuIHNlc2FtZQ==");
});

test("credentials go to the site's origins only", async () => {
    const origins = new Set(["https://staging.acme.test"]);
    assert.equal(sameOrigin("https://staging.acme.test/a?b", origins), true);
    assert.equal(sameOrigin("https://cdn.acme.test/x.js", origins), false);
    assert.equal(sameOrigin("http://staging.acme.test/", origins), false);
    assert.equal(sameOrigin("data:,x", origins), false);
    const seen = [];
    const f = authFetch({ username: "u", password: "p" }, origins, async (url, init) => seen.push([url, init.headers?.authorization]));
    await f("https://staging.acme.test/wp-sitemap.xml");
    await f("https://evil.test/sitemap.xml");
    assert.deepEqual(seen, [["https://staging.acme.test/wp-sitemap.xml", "Basic dTpw"], ["https://evil.test/sitemap.xml", undefined]]);
});

test("config: auth and origins", () => {
    const c = resolveConfig(
        { baseUrl: "https://staging.acme.test", pages: ["/", "https://other.acme.test/x"], auth: { type: "basic", username: "stg" } },
        {},
        { env: { A11Y_AUTH_PASSWORD: "pw" } }
    );
    assert.deepEqual(c.auth, { username: "stg", password: "pw" });
    assert.deepEqual([...c.origins], ["https://staging.acme.test", "https://other.acme.test"]);
    assert.equal(resolveConfig({ baseUrl: "https://a.test" }, {}, { env: {} }).auth, null);
    assert.throws(() => resolveConfig({}, { urls: ["https://u:p@a.test/"] }, { env: {} }), /user name or password in it/);
});
