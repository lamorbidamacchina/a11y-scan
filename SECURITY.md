# Security policy

## Supported versions

Only the latest version on the `main` branch gets security fixes.

## Reporting a vulnerability

Please report vulnerabilities privately, not in a public issue:
use [Report a vulnerability](https://github.com/lamorbidamacchina/a11y-scan/security/advisories/new)
in the repository's Security tab.

Include what you found, how to reproduce it and which version or commit you used.
You will get an answer within a week. This is a side project kept by one person, so fixes may take longer.

## Scope

a11y-scan opens the pages you configure in a headless Chromium and writes reports on your machine.
Of interest are, for example:

- a way to make a scanned page read or write files outside the reports folder;
- the Basic Auth password leaking to a site other than the one being scanned, or into reports and logs;
- a vulnerable dependency that the tool actually reaches.

Accessibility issues found by the scan on third-party sites are not vulnerabilities of this project.
