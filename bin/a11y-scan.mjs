#!/usr/bin/env node
import { main } from "../src/cli.mjs";

try {
    process.exitCode = await main(process.argv.slice(2));
} catch (err) {
    console.error(`a11y-scan: ${err.message}\nRun a11y-scan --help for the options.`);
    process.exitCode = 2;
}
