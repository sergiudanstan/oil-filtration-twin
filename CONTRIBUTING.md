# Contributing

Contributions are welcome. This is a single-maintainer project, so please open an issue before starting anything substantial.
**Security problems do not belong in issues.** Follow [SECURITY.md](SECURITY.md).

- `main` is the only long-lived branch and is protected: changes land through a pull request with the required checks green.
- The page is static: `index.html`, `js/`, `css/`, `assets/`, vendored three.js in `vendor/`. There is no build step.
- This repository is a generic concept. Do not add real product names, customer or company names, commercial information, part numbers, data-sheet numbers, register addresses or internal geometry. `npm test` runs a sanitization gate that fails on such content.

```bash
npm ci --ignore-scripts   # test tooling
npm test                  # sanitization gate + deterministic checks (no browser)
npm run test:perturb      # every perturbation and the gate mutant must fail
npm run test:smoke        # headless page smoke test (needs Google Chrome installed)
npm run serve             # http://127.0.0.1:8771/index.html
```
