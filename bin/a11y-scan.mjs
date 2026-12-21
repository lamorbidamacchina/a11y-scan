#!/usr/bin/env node
import { main } from "../src/cli.mjs";
import { command } from "../src/command.mjs";

// npm run starts scripts in the package folder: go back to the folder the user ran
// it from, so the paths they give (--root ./dist, -o reports) mean what they expect.
if (process.env.npm_lifecycle_event === "scan" && process.env.INIT_CWD) process.chdir(process.env.INIT_CWD);

try {
    process.exitCode = await main(process.argv.slice(2));
} catch (err) {
    console.error(`a11y-scan: ${err.message}\nRun ${command()} --help for the options.`);
    process.exitCode = 2;
}
