# Security Policy

This is a static, browser-only concept demo: `index.html`, ES modules in `js/`, display models in `assets/` and an unmodified copy of three.js in `vendor/`. There is no backend, no account and no data sent anywhere; the page loads only files from its own origin. Developer tools in `tools/` run on the maintainer's machine and are not part of the published page.

## Supported versions

| Version | Supported |
|---|---|
| 0.1.x | ✅ Current |

Single maintainer; only the latest release receives fixes.

## Reporting a vulnerability

**Please do not open a public issue for a security problem.** Report it privately:
**[Report a vulnerability](https://github.com/sergiudanstan/oil-filtration-twin/security/advisories/new)**
(Security → Advisories → Report a vulnerability).

| Stage | Target |
|---|---|
| Acknowledgement | within 3 business days |
| Triage | within 10 business days |
| Fix, or a documented decision not to fix | within 90 days |

These are best-effort targets from a single unpaid maintainer, not a contractual SLA.
There is no bug bounty; credit is offered in the advisory and changelog.

## Scope

In scope: script injection through the page, the page loading code from any other origin, malformed model handling that goes beyond a rendering failure, `tools/` scripts that execute untrusted input unsafely, and anything in this repository's workflows that could publish a release not built from `main`.

Out of scope: vulnerabilities in three.js (report upstream), the accuracy of the simulation (a correctness bug: file it as a normal issue), and the licensing of the third-party models (see `THIRD_PARTY_NOTICES.md`).

## Supply chain

CI runs the station checks (and a perturbed run that must fail), a headless page smoke test on every push, `npm audit` on the tooling, `pip-audit` on the hash-pinned CI toolchain, CodeQL, and `zizmor` on the workflows. Actions are pinned to full commit SHAs and kept current by Dependabot. Releases attach a source archive with Sigstore build provenance:

```
gh attestation verify oil-filtration-twin-v0.1.0.tar.gz --repo sergiudanstan/oil-filtration-twin
```
