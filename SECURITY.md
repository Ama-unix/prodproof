# Security policy

## Supported versions

prodproof is pre-release (0.1.x). Security fixes are made on the latest version only.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub private vulnerability reporting ("Security" tab, "Report a vulnerability") once the repository is public. Do not open a public issue for a security problem, and never include real secret values in a report.

You can expect an acknowledgement within a few days and a fix or mitigation plan once the report is confirmed.

## Scope

Relevant reports include, for example:

- a secret value appearing unmasked in any output format (Markdown, JSON, SARIF, Action summary or annotations),
- the scanner following symbolic links or reading files outside the scanned directory,
- input (repository content or configuration) that makes the scanner execute code, hang indefinitely or crash,
- the GitHub Action interpolating untrusted input into shell commands.

prodproof only reads files. It never executes repository code and never makes network requests.
