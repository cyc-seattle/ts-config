# @cyc-seattle/ts-config

Shared ESLint, Prettier, TypeScript, Vitest, and lefthook config for cyc-seattle repos.

```sh
pnpm add -D @cyc-seattle/ts-config "@types/node@^22" "eslint@^9.39" "prettier@^3.4" "typescript@~5.9" "vitest@^4.1"
```

## ESLint

`eslint.config.mjs`:

```js
export { default } from "@cyc-seattle/ts-config/eslint";
```

The config uses Node globals. A browser package adds its own, with `pnpm add -D globals`:

```js
import config from "@cyc-seattle/ts-config/eslint";
import globals from "globals";

export default [...config, { languageOptions: { globals: globals.browser } }, { ignores: ["generated/**"] }];
```

## Prettier

`package.json`:

```json
{ "prettier": "@cyc-seattle/ts-config/prettier" }
```

## TypeScript

`tsconfig.json`:

```json
{ "extends": "@cyc-seattle/ts-config/tsconfig" }
```

## Vitest

`vitest.config.ts`:

```ts
export { default } from "@cyc-seattle/ts-config/vitest";
```

To run tests in other folders, replace `include`. `mergeConfig` would append to the default list instead.

```ts
import config from "@cyc-seattle/ts-config/vitest";
import { defineConfig } from "vitest/config";

export default defineConfig({
  ...config,
  test: { ...config.test, include: ["packages/*/test/**/*.test.ts"] },
});
```

## lefthook

`lefthook.yml`:

```yaml
extends:
  - node_modules/@cyc-seattle/ts-config/lefthook.base.yml
```

The `pre-commit` hook checks staged files with Prettier and ESLint. It never fixes them. If a commit fails, run `mise run format`.

The hook also runs the public-data check on the staged lines.

## Public-data check

`cyc-check-public-data` fails on a value in an added line that may be real data
([cyc-seattle/platform#509](https://github.com/cyc-seattle/platform/issues/509)). It checks only tests, fixtures,
mocks, stories, features and migrations. It fails on:

- a uuid that doesn't start with `00000000-0000-`
- a phone number that isn't 555-0100 to 555-0199, such as `(206) 555-0123` or `+12065550123`
- an email that isn't at `example.com`, `example.org`, `example.net`, or a `.example`, `.test`, `.invalid` or `.localhost` domain

It can't tell a real name or a real figure from a made-up one. `cyc:conventions` covers those.

A value that is public on purpose, such as a config id or a role address, goes in `.public-data-allow` at the repo
root. Put one uuid, email, `@domain` or phone number on each line, with a `#` comment that says why.

Run it in CI from `mise run check`:

```toml
[tasks.check]
run = ["pnpm exec cyc-check-public-data", "..."]
```

| Run                            | Checks the lines added since                                        |
| ------------------------------ | ------------------------------------------------------------------- |
| `--staged` (the lefthook hook) | the last commit                                                     |
| no flag, in a pull request     | the base branch, fetched at depth 1 (`$GITHUB_BASE_REF`)            |
| no flag, in another CI run     | nothing: it passes, since only a pull request has a base to compare |
| no flag, locally               | the merge base with `origin/main`, working tree included            |
| `--base <ref>`                 | the merge base with `<ref>`, working tree included                  |

It never prints a value it finds, so a CI log doesn't copy one.

## Release

Every merge to `main` releases from the PR title, once CI passes. The title must be a conventional commit.

| Title                                          | Release |
| ---------------------------------------------- | ------- |
| `fix:`                                         | Patch   |
| `feat:`                                        | Minor   |
| `!` after the type, or `BREAKING CHANGE`       | Major   |
| `chore:`, `docs:`, `ci:`, `test:`, `refactor:` | None    |

The release publishes to npm over OIDC, with provenance. Release notes are on the repo's GitHub releases.
