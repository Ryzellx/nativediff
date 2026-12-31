# NativeDiff

Find the npm upgrade that moves your Linux runtime requirement past the version you deploy. Compare files locally or fetch a pair of public npm releases without installing them. The browser and CLI share one analyzer and have zero runtime dependencies.

[Open the offline app](index.html) · [Bahasa Indonesia](MULAI.md) · [Example data](examples/releases.json)

## Reproduce a regression

Open the downloaded `index.html` in a modern browser. The initial comparison uses saved measurements from the two public packages below. Use **Local .tgz or ELF** to compare your own files. Use **Audit a lockfile** to find unresolved optional platform dependencies. For a fresh registry comparison use HTTPS, localhost or a local browser that exposes Web Crypto.

With Node.js 20+ run these commands from the repository root. Each command uses the bundled code. The project has not been published to npm.

```sh
node src/cli.js npm @firecrawl/pdf-inspector-linux-x64-gnu 1.12.0 1.13.0 --target x64:2.34
node src/cli.js recommend @firecrawl/pdf-inspector-linux-x64-gnu 1.12.0 1.13.0 --target x64:2.34
```

The first command exits 1. Version 1.12.0 requires glibc 2.34. Version 1.13.0 requires 2.35. The second command checks the given stable versions in descending order and picks 1.12.0. This is a suggestion based on the glibc requirement only. Review other changes before pinning an older version. See [the original report](https://github.com/firecrawl/pdf-inspector/issues/505) and [npm package](https://www.npmjs.com/package/@firecrawl/pdf-inspector-linux-x64-gnu).

## Use in a project

```sh
node src/cli.js check path/to/package-lock.json --markdown
node src/cli.js diff old.node new.node --target x64:2.34 --target arm64:2.31 --json
node src/cli.js diff old.tgz new.tgz --strict --badge new-status.svg
node src/cli.js locks examples/lock-before.json examples/lock-after.json @firecrawl/pdf-inspector-linux-x64-gnu --target x64:2.34
```

- **check** looks for common platform names under optionalDependencies in npm v2/v3 lockfiles and resolves hoisted or nested records. It recognizes named builds for Android, Darwin, Windows, Linux and some Unix variants. Missing or mismatched pins require review. Version ranges remain unverified. Every transitive package record is inspected. Extras can be intentional.
- **diff** works offline on raw ELF files or standard npm gzip tarballs. It reads CPU architecture and versioned GLIBC imports from the ELF version requirements section. The highest requirement across matching binaries is conservative if some libraries are unused.
- **npm** fetches only the specified public package releases from registry.npmjs.org, verifies registry SHA-512 integrity, then inspects them in memory. Choose a package containing a binary such as a platform-specific optional dependency. Wrapper packages containing only JS return unknown.
- **locks** compares references under the same parent path. It fetches changed resolved versions of explicitly named public dependencies from npm, ignoring lockfile URLs. It never uses registry credentials. Do not pass private package names. Pin changes are compared against the public registry, so use **diff** on local files for forks and private mirrors. Unchanged versions are skipped and stay under review in strict mode. A moved parent may appear as a removal and addition.
- **recommend** examines up to 12 user-supplied stable candidates for all explicit target floors. It does not install anything.
- **--badge** writes a new static SVG and refuses to overwrite existing files. **--markdown** emits a GitHub step summary. **--json** includes the per-file version evidence.

| Exit | Meaning |
| --- | --- |
| 0 | No failing rule. Default comparison scope is regressions only. |
| 1 | Missing variant, mismatched pin, selected removal, raised requirement blocking a previously fitting target, or no candidate fits. Strict mode also fails on unresolved coverage or a blocked current target. |
| 2 | Input, network or processing error. |

“Fits” refers only to measured glibc requirements. It cannot confirm an application runs. Unknown includes unmatched CPUs and binaries without GLIBC version entries. No claims about musl, Android Bionic, Node ABI, macOS, Windows executables, other libraries or CPU instructions. No archive extraction or package scripts. Individual inputs are limited to 64 MiB, expanded tar to 128 MiB and ELF records to 100. Prefer normal npm archives. Extended tar metadata, atypical ELF files and cross-workspace symlink resolution have limited support.

## GitHub Actions

Copy the project into `.github/tools/native-diff` or check out a reviewed revision there. Add this step after checkout and Node setup in a pull request workflow with read-only repository permissions.

```yaml
- uses: ./.github/tools/native-diff
  with:
    lockfile: package-lock.json
```

This step performs offline reference checks. Use the CLI's **locks** or **diff** commands in an additional step if you also have baseline inputs. The included [CI workflow](.github/workflows/test.yml) checks the local action, tests and reproducible browser build.

## Development

Run `node --test` and `node build.js`. On Linux the ELF test cross-checks /bin/ls with readelf from binutils. To try the CLI as `nativediff`, install the local directory in a separate project. Submit parser fixes with small, redistributable fixtures and expected exit codes. Keep private lockfiles out of issues.

MIT. Bundled Space Grotesk and IBM Plex Mono fonts have individual SIL OFL notices under assets.

The optional offline browser smoke test runs with `python3 test/browser.py` after installing Python Playwright and Chromium. Set CHROMIUM to use a specific browser executable.
