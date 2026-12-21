// How the user typed the command, to show it back the same way in help and messages:
// "npm run scan --" from the project folder, or "a11y-scan" after npm link.
export const command = (env = process.env) => (env.npm_lifecycle_event === "scan" ? "npm run scan --" : "a11y-scan");
