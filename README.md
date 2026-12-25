<div align="center">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/banner-light.svg" />
  <img alt="runner-drift: Lock the tool versions your CI uses, diff every runner-image bump, and name the commit that changed them." src=".github/assets/banner-dark.svg" width="100%" />
</picture>

<br /><br />

<a href="#quick-start"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/btn-1-dark.svg" /><source media="(prefers-color-scheme: light)" srcset=".github/assets/btn-1-light.svg" /><img alt="Quick Start" src=".github/assets/btn-1-dark.svg" height="34" /></picture></a>&nbsp;&nbsp;<a href="https://github.com/Booyaka101/runner-drift/releases/tag/v1.6.0"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/btn-2-dark.svg" /><source media="(prefers-color-scheme: light)" srcset=".github/assets/btn-2-light.svg" /><img alt="Release v1.6.0" src=".github/assets/btn-2-dark.svg" height="34" /></picture></a>&nbsp;&nbsp;<a href="https://www.npmjs.com/package/runner-drift"><picture><source media="(prefers-color-scheme: dark)" srcset=".github/assets/btn-3-dark.svg" /><source media="(prefers-color-scheme: light)" srcset=".github/assets/btn-3-light.svg" /><img alt="npm package" src=".github/assets/btn-3-dark.svg" height="34" /></picture></a>

<br /><br />

[![npm](https://img.shields.io/npm/v/runner-drift?style=flat-square&labelColor=181816&color=c24d2c)](https://www.npmjs.com/package/runner-drift)
[![CI](https://img.shields.io/github/actions/workflow/status/Booyaka101/runner-drift/ci.yml?branch=main&style=flat-square&label=CI&labelColor=181816&color=1f6f4a)](https://github.com/Booyaka101/runner-drift/actions/workflows/ci.yml)
[![Marketplace](https://img.shields.io/badge/Marketplace-runner--drift-1f6f4a?style=flat-square&labelColor=181816)](https://github.com/marketplace/actions/runner-drift)
[![node](https://img.shields.io/badge/node-%3E%3D22-5c5a54?style=flat-square&labelColor=181816)](package.json)
[![license](https://img.shields.io/badge/license-MIT-5c5a54?style=flat-square&labelColor=181816)](LICENSE)

<br />

<a href="#quick-start">Quick Start</a>&nbsp;&middot;&nbsp;<a href="#pipeline">Pipeline</a>&nbsp;&middot;&nbsp;<a href="#capabilities">Capabilities</a>&nbsp;&middot;&nbsp;<a href="#telemetry">Telemetry</a>&nbsp;&middot;&nbsp;<a href="#reference">Reference</a>&nbsp;&middot;&nbsp;<a href="#license">License</a>
</div>

<br />

**Your CI is pinned to `actions/checkout@v5` and `node@22`. It is not pinned to the compiler.** GitHub rebuilds hosted runner images roughly weekly and you cannot select an older one: [the feature request was rejected](https://github.com/actions/runner-images/issues/13034#issuecomment-3350116604) ("there's no technical feasibility for implementation yet"), and GitHub staff have said plainly that [it's impossible to specify an older runner image in a workflow](https://github.com/orgs/community/discussions/160655). `runner-drift` locks the tool versions your workflows actually use, diffs them on every image bump, and names **the runner-images commit that shipped the change**.

It watches all four GitHub Actions drift clocks in one zero-dependency CLI and composite action: hosted image tool drift and label retirements (such as `ubuntu-22.04` [deprecating from 2026-09-17, unsupported 2027-04-17](https://github.com/actions/runner-images/issues/14254)), floating `ubuntu-latest` moves ([24.04 to 26.04 between 2026-10-19 and 2026-11-19](https://github.com/actions/runner-images/issues/14748)), rolling 30-day self-hosted [runner agent minimums](https://docs.github.com/en/actions/reference/runners/self-hosted-runners), and [Node 20 action runtime removal](https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/).

- No account, no hosted service, no paid tier. Two endpoints only: `raw.githubusercontent.com` and `api.github.com`.
- Image and action lanes run unauthenticated; `GITHUB_TOKEN` only raises the rate limit (and reaches private repos). The `runners` lane needs a token with administration read because GitHub never serves self-hosted runner endpoints anonymously.
- Zero runtime dependencies. Node 22+, ESM.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/demo-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/demo-light.svg" />
  <img alt="runner-drift plan terminal replay comparing ubuntu-22.04 and ubuntu-24.04" src=".github/assets/demo-dark.svg" width="100%" />
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/divider-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/divider-light.svg" />
  <img alt="" src=".github/assets/divider-dark.svg" width="100%" />
</picture>

## Quick Start

```bash
npx runner-drift --help        # no install
npm i -D runner-drift          # or as a dev dependency
npm i -g runner-drift          # or globally
```

### 1. Record a baseline (`runner-drift init`)

```bash
$ runner-drift init
Scanned 2 workflow file(s) in .github/workflows
Runner label: ubuntu-22.04 (image 20260907.292.1, 22.04.5 LTS)
Locked 3 tool(s): CMake, Clang, Python
Wrote runner-lock.json
Heads up: ubuntu-22.04 is fully unsupported on 2027-04-17 (https://github.com/actions/runner-images/issues/14254)
Preview the move:  runner-drift plan --from ubuntu-22.04 --to ubuntu-24.04
Next: add the guard step to your workflow (see the README) and commit runner-lock.json.
```

Commit `runner-lock.json`.

### 2. Watch for drift in CI (`runner-drift guard`)

Add the action to any job (it lives at the root of this repo, so it also works straight from the Marketplace):

```yaml
      - uses: Booyaka101/runner-drift@v1
        with:
          fail-on: major        # omit to report only and never fail the job
```

Or call the CLI directly:

```yaml
      - run: npx runner-drift guard --fail-on major
        env:
          GITHUB_TOKEN: ${{ github.token }}
```

### 3. Preview a migration (`runner-drift plan`)

```bash
runner-drift plan --from ubuntu-22.04 --to ubuntu-24.04
runner-drift plan --from macos-14 --to macos-15 --tools python,node,dotnet
runner-drift plan --from ubuntu-22.04 --to ubuntu-26.04 --json
runner-drift plan --from ubuntu-latest          # resolved from the MIGRATIONS table
```

`--to` is required except for a floating label with an announced migration, where GitHub has already named both ends.

```text
$ npx runner-drift plan --from ubuntu-22.04 --to ubuntu-24.04
ubuntu-22.04 -> ubuntu-24.04 (images 20260907.292.1 -> 20260907.300.1)
ubuntu-22.04 is fully unsupported on 2027-04-17; brownouts begin 2027-03-23 (source: actions/runner-images#14254)
209 days left (184 days until the first brownout) - deprecation began 2026-09-17; see https://github.com/actions/runner-images/issues/14254
brownout windows (14:00-00:00 UTC): 2027-03-23, 2027-03-30, 2027-04-06, 2027-04-13
announced migration targets: ubuntu-24.04, ubuntu-26.04, ubuntu-latest

OS 22.04.5 LTS -> 24.04.5 LTS  MAJOR
Kernel 6.8.0-1064-azure -> 6.17.0-1022-azure  MINOR
Systemd 249.11-0ubuntu3.22 -> 255.4-1ubuntu8.17  MAJOR

Clang 13.0.1,14.0.0,15.0.7 -> 16.0.6,17.0.6,18.1.3  REMOVED: 13.0.1, 14.0.0, 15.0.7 / ADDED: 16.0.6, 17.0.6, 18.1.3
Python 3.10.12 -> 3.12.3  MINOR

2 of 3 detected tool(s) change; 1 unchanged (not shown)
```

That is real output against the live manifests, run on 2026-09-20. Note what is **not** there: CMake. It is `3.31.6` on both images, so it is suppressed; the report only includes rows that affect your workflows.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/divider-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/divider-light.svg" />
  <img alt="" src=".github/assets/divider-dark.svg" width="100%" />
</picture>

## Pipeline

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/pipeline-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/pipeline-light.svg" />
  <img alt="runner-drift 5-stage pipeline: Scan, Observe, Diff and Blame, Check Clocks, Report" src=".github/assets/pipeline-dark.svg" width="100%" />
</picture>

When GitHub rolls multiple images between runs, `guard` pins each changed tool to the specific `runner-images` commit that moved it (not just the newest image):

```diff
# ubuntu-22.04 image 20260623.199.1 -> 20260720.234.2
- Terraform 1.15.6 (locked)
+ Terraform 1.15.8  PATCH  [20260714.228.1] f3d0fbf668c2d437a5a5a03e75206801e22e5e62
- Kotlin 2.4.0-release-281 (locked)
+ Kotlin 2.4.10-release-377  PATCH  [20260720.234.2] 3b7fa9c1aa1efb5fc0ba4b443dcfa69f47f53434
  CMake 3.31.6 (unchanged, omitted from job summary)
```

| Tool | Locked | Now | Change | Shipped by |
| --- | --- | --- | --- | --- |
| `Terraform` | 1.15.6 | 1.15.8 | PATCH | [20260714.228.1](https://github.com/actions/runner-images/commit/f3d0fbf668c2d437a5a5a03e75206801e22e5e62) |
| `Kotlin` | 2.4.0-release-281 | 2.4.10-release-377 | PATCH | [20260720.234.2](https://github.com/actions/runner-images/commit/3b7fa9c1aa1efb5fc0ba4b443dcfa69f47f53434) |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/divider-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/divider-light.svg" />
  <img alt="" src=".github/assets/divider-dark.svg" width="100%" />
</picture>

## Capabilities

<details>
<summary><strong>Guard output &amp; commit attribution</strong></summary>

The first run records the baseline and exits `0`:

```text
baseline recorded - ubuntu-22.04 image 20260623.199.1
  Terraform: 1.15.6 (from manifest)
  Kotlin: 2.4.0-release-281 (from manifest)
  CMake: 3.31.6 (from manifest)
Wrote runner-lock.json. Commit it so the next image bump can be diffed.
```

A later run, after GitHub has rolled four new images:

```text
::warning title=runner-drift: Terraform patch::Terraform drifted on ubuntu-22.04: 1.15.6 -> 1.15.8 (PATCH) - shipped by 20260714.228.1 https://github.com/actions/runner-images/commit/f3d0fbf668c2d437a5a5a03e75206801e22e5e62
::warning title=runner-drift: Kotlin patch::Kotlin drifted on ubuntu-22.04: 2.4.0-release-281 -> 2.4.10-release-377 (PATCH) - shipped by 20260720.234.2 https://github.com/actions/runner-images/commit/3b7fa9c1aa1efb5fc0ba4b443dcfa69f47f53434
ubuntu-22.04 image 20260623.199.1 -> 20260720.234.2
  Terraform 1.15.6 -> 1.15.8  PATCH  [20260714.228.1] https://github.com/actions/runner-images/commit/f3d0fbf668c2d437a5a5a03e75206801e22e5e62
  Kotlin 2.4.0-release-281 -> 2.4.10-release-377  PATCH  [20260720.234.2] https://github.com/actions/runner-images/commit/3b7fa9c1aa1efb5fc0ba4b443dcfa69f47f53434
```

Four image versions shipped between the lock and the run, and each tool is pinned to the specific one that changed it. `CMake` did not move, so it is omitted from the table.

</details>

<details>
<summary><strong>Fail before the brownout (<code>--fail-on-retirement</code>)</strong></summary>

Deprecated images get scheduled brownouts before removal: `macos-14` jobs fail 14:00-00:00 UTC on eight dates starting 2026-10-05, then the label disappears on 2026-11-02 ([#13518](https://github.com/actions/runner-images/issues/13518)); `ubuntu-22.04` follows the same script from 2027-03-23 ([#14254](https://github.com/actions/runner-images/issues/14254)).

`guard --fail-on-retirement <days>` scans your workflow files for pinned `runs-on:` labels and fails while the migration is still routine. It needs no lock file and no hosted runner, so it works as a plain lint job:

```yaml
  runner-retirement:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: Booyaka101/runner-drift@v1
        with:
          fail-on-retirement: 60   # or: npx runner-drift guard --fail-on-retirement 60
```

Each hit is a file annotation on the exact `runs-on:` line, with the dates, the announced migration targets and the source issue:

```text
::error file=.github/workflows/release.yml,line=12,col=14,title=runner-drift: macos-14 retires in 82 days::macos-14 is fully unsupported on 2026-11-02 (82 days); next brownout 2026-10-05 (54 days). Migrate to macos-15, macos-26, macos-latest. See https://github.com/actions/runner-images/issues/13518
runner-drift: macos-14 is fully unsupported on 2026-11-02 (82 days) and --fail-on-retirement 60 is set.
```

When only a brownout falls inside the threshold the annotation is a `::warning` (`runner-drift: <label> deprecation`), but the job still fails. The step summary gets a table (Label, Where, Next brownout, Fully unsupported, Migrate to, Source), `--json` gets a `retirement` block, and a label already past its date always fails, whatever the threshold. Floating labels like `ubuntu-latest` never trigger this lane, and `self-hosted` is never flagged at all. `runs-on: ${{ matrix.os }}` is resolved from the matrix values in the same file.

</details>

<details>
<summary><strong>When a floating label moves under you (<code>--fail-on-migration</code>)</strong></summary>

`runs-on: ubuntu-latest` is not a pin. GitHub announced on 2026-09-17 that the label [migrates from Ubuntu 24.04 to Ubuntu 26.04 between 2026-10-19 and 2026-11-19](https://github.com/actions/runner-images/issues/14748). During the rollout the label means whichever image your job happens to land on.

`src/labels.mjs` carries the announced moves in a `MIGRATIONS` table, keyed by floating label, holding the two concrete labels, the window and the source issue:

```text
$ npx runner-drift plan --from ubuntu-latest
ubuntu-latest moves from ubuntu-24.04 to ubuntu-26.04. The rollout starts 2026-10-19 (18 days) and finishes 2026-11-19 (49 days).
announced 2026-09-17; source actions/runner-images#14748 https://github.com/actions/runner-images/issues/14748
ubuntu-24.04 -> ubuntu-26.04 (images 20260907.300.1 -> 20260907.131.1)
ubuntu-24.04 has no announced deprecation deadline in runner-drift's table.

OS 24.04.5 LTS -> 26.04.1 LTS  MAJOR
Kernel 6.17.0-1022-azure -> 7.0.0-1012-azure  MAJOR
Systemd 255.4-1ubuntu8.17 -> 259.5-0ubuntu3.4  MAJOR

CMake 3.31.6 -> 4.4.3  MAJOR
Node.js 22.23.2 -> 24.20.0  MAJOR
Python 3.12.3 -> 3.14.4  MINOR

3 of 3 detected tool(s) change
```

(Real output against the live manifests, run with `--as-of 2026-10-01` for the countdown and the fixture workflow in `test/fixtures/workflows-migration`.)

In CI, `guard --fail-on-migration <days>` scans the `runs-on:` lines for floating labels with an announced move and fails while the window is still ahead of you:

```yaml
  runner-migration:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: Booyaka101/runner-drift@v1
        with:
          fail-on-migration: 30   # or: npx runner-drift guard --fail-on-migration 30
```

It is opt-in, like `fail-on-retirement`: without the input, `guard` does not fetch the two manifests at all. It reads the workflow files to know which floating labels you actually ask for, so it needs the checkout above; without one it says there is no workflow directory and reports nothing. What it reports depends on where today sits in the window and on the `ImageOS` the runner exported:

| Phase | `ImageOS` | Reported as | Fails the job? |
| --- | --- | --- | --- |
| Before the window | - | `::notice`, the window and the countdown | within the threshold |
| Before the window | the new image | `::notice`, this runner moved ahead of the announced window | never |
| In the window | the old image | `::warning`, this runner has not moved yet and the diff is still ahead of you | yes |
| In the window | the new image | `::notice`, the migration has reached this runner | never |
| In the window | absent, or from another job | `::warning`, which of the two this job got cannot be told | yes |
| After the window | the new image | `::notice`, the move is done | never |
| After the window | the old image | `::error`, an anomaly rather than drift | no |
| Any phase | an image from neither end | `::error`, the label means something nobody announced | always |

The threshold counts the days to the *start* of the window, so it decides the first row only. Once the window is open the rows that fail are the ones where it is still ahead of this runner. A runner still serving Ubuntu 24.04 in December is flagged as an anomaly without failing the build (GitHub ran both previous `latest` moves late), while an image that is neither end of the window fails whatever the threshold says.

`ImageOS` counts as evidence about `ubuntu-latest` only when that job asked for `ubuntu-latest` (`GITHUB_JOB` and `GITHUB_WORKFLOW_REF` tie the runner to a `runs-on:` line; inside a reusable workflow the job id decides unless the caller has a job of that name too). Where the label is reached through a matrix, or with no `GITHUB_JOB` at all, the image is still attributed if it is one of the two the window names, giving way to a matrix leg or pinned job that names the observed image.

When `guard` finds real tool drift and the jump from the lock's image to the runner's image matches an announced move on a floating label, it explains it automatically without needing the flag:

```text
ubuntu-24.04 image 20260907.300.1 -> ubuntu-26.04 image 20260907.131.1
Explained by the scheduled ubuntu-latest migration ubuntu-24.04 -> ubuntu-26.04 (2026-10-19 to 2026-11-19); the tool versions below moved with the image.
  CMake 3.31.6 -> 4.4.3  MAJOR
```

Both labels are named and no commit link is emitted because no commit to `ubuntu-26.04` shipped a difference against `ubuntu-24.04`. Exit codes and `--fail-on` thresholds are untouched. `--json` gains a `migration` block and an `explains` key next to `diffs` (`null` when nothing announced explains the jump), and the step summary gains a table (Label, Status, Move, Window, This runner, Source). Adding `windows-latest` or `macos-latest` later is a data change in `MIGRATIONS`, nothing else.

</details>

<details>
<summary><strong>Self-hosted agent versions (<code>runner-drift runners</code>)</strong></summary>

GitHub requires each new `actions/runner` release to be installed within 30 days of publication, or [the GitHub Actions service stops queueing jobs to your runner](https://docs.github.com/en/actions/reference/runners/self-hosted-runners). On GitHub Enterprise Cloud brownouts began 2026-08-24 with full enforcement 2026-09-25; GHEC with Data Residency was enforced 2026-07-31 ([timeline](https://github.blog/changelog/2026-06-12-github-actions-minimum-version-enforcement-timeline-for-self-hosted-runners/)). GitHub Enterprise Server is not covered.

Because the rule is rolling, `runner-drift` queries [the API GitHub added on 2026-09-03](https://github.blog/changelog/2026-09-03-github-actions-early-september-2026-updates/): `GET /{scope}/actions/runners/deprecations/{version}`, once per distinct version, cached for the run. Live output from 2026-09-09:

```text
$ runner-drift runners --org acme --fail-on-deprecation 30
self-hosted runners - acme (3 runners, 2 versions)
  RUNTIME-DUE   2.335.1  x2  arc-linux-1, arc-linux-2
                runtime support ends 2026-09-24 (15 days) - jobs stop being queued
                update to 2.337.0, published 2026-08-26 - the newest stable actions/runner release
                ephemeral runners - change the actions-runner-controller image tag, not the host
  OK            2.337.0  x1  build-mac-1  (published 2026-08-26)
                no end date returned - this version is current
note: self-hosted runners auto-update by default - at risk are the ones registered with --disableupdate, baked into a VM or container image, or pinned by actions-runner-controller
note: enforcement covers github.com and GitHub Enterprise Cloud, not GitHub Enterprise Server
source: GET /orgs/acme/actions/runners/deprecations/2.335.1
source: GET /orgs/acme/actions/runners/deprecations/2.337.0
runner-drift: 2 self-hosted runner(s) on 2.335.1 lose runtime support on 2026-09-24 (15 days) and --fail-on-deprecation 30 is set.
```

Without `--fail-on-deprecation` the annotation becomes a `::warning` and exit code is `0` (`EXPIRED` always fails). Most repos have no self-hosted runners, which is a normal exit `0`:

```text
$ runner-drift runners --repo Booyaka101/runner-drift
self-hosted runners - Booyaka101/runner-drift (0 runners)
no self-hosted runners registered - nothing to check; GitHub-hosted runners are not affected
source: GET /repos/Booyaka101/runner-drift/actions/runners
```

**Statuses**

| Status | Means | Fails the job? |
| --- | --- | --- |
| `OK` | no end date returned, or both dates beyond the window | never |
| `RUNTIME-DUE` | `runtime_deprecates_at` inside the window. Jobs stop being queued | with `--fail-on-deprecation` |
| `REGISTRATION-DUE` | `registration_deprecates_at` inside the window. It keeps running what it has but cannot be re-created | with `--fail-on-deprecation` |
| `EXPIRED` | a date already past | always, whatever the threshold |
| `UNKNOWN-VERSION` | `version` is `null` (never connected), or the API does not recognise the string | never |
| `PERMISSION` | the endpoint was refused, plus the permission that would fix it | never (`::warning`, exit 0) |

Any row that is not `OK` gets an update target read from `actions/runner`'s own release list (drafts and prereleases excluded).

**Which jobs run there:** if a workflow directory is present, `runners` matches every `runs-on:` set against each runner's labels using GitHub's all-labels rule and emits `::error` annotations on the exact `runs-on:` lines:

```text
  RUNTIME-DUE   2.335.1  x2  arc-linux-1, arc-linux-2
                runtime support ends 2026-09-24 (15 days) - jobs stop being queued
                update to 2.337.0, published 2026-08-26 - the newest stable actions/runner release
                serves .github/workflows/bench.yml:9 (runs-on: self-hosted, linux, gpu) - arc-linux-1, arc-linux-2
                ephemeral runners - change the actions-runner-controller image tag, not the host
```

**As a lint job:**

```yaml
  runner-versions:
    runs-on: ubuntu-latest
    steps:
      - run: npx runner-drift runners --org acme --fail-on-deprecation 30
        env:
          GITHUB_TOKEN: ${{ secrets.RUNNER_ADMIN_TOKEN }}
```

**Required permissions:** the default `GITHUB_TOKEN` cannot read self-hosted runner endpoints.

| Scope | Fine-grained token | Classic token |
| --- | --- | --- |
| `--repo owner/repo` | "Administration" repository permission, read | `repo` |
| `--org name` | "Self-hosted runners" organization permission, read | `admin:org` |

Without one, `runner-drift` emits a `::warning` naming the missing permission and endpoint, then exits `0`:

```text
$ runner-drift runners --repo actions/runner --fail-on-deprecation 30
self-hosted runners - actions/runner
PERMISSION  GET /repos/actions/runner/actions/runners was refused (HTTP 403)
            A fine-grained token needs the "Administration" repository permission (read);
            a classic token needs the `repo` scope. The default GITHUB_TOKEN has neither.
```

Self-hosted runners auto-update by default; at risk are runners registered with `--disableupdate`, baked into VM or container images, or pinned by `actions-runner-controller`. `guard` uses the same lookup for `$RUNNER_NAME` when given a token with administration read.

</details>

<details>
<summary><strong>Node 20 action runtime removal (<code>runner-drift actions</code>)</strong></summary>

GitHub switched the hosted runners' default action runtime to Node 24 on 2026-06-16 and [removes Node 20 from the images on 2026-09-23](https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/). `runner-drift actions` resolves every `uses:` in the repository to the `runs.using` of the action it really names (`actions/checkout@v4` and `actions/upload-artifact@v4` were both `node20` on 2026-09-13):

```
$ npx runner-drift actions
scanned 1 workflow file, 3 action reference(s), 3 unique
Node 20 is removed from GitHub-hosted runners on 2026-09-23 (10 days)

WILL FAIL
  actions/checkout@v4          node20   -> actions/checkout@v7 (node24)
  actions/upload-artifact@v4   node20   -> actions/upload-artifact@v7 (node24)

ok
  actions/setup-node@v5        node24

2 of 3 action references stop working in 10 days.
```

What it reads:
- `.github/workflows/**/*.yml|yaml`, every composite `action.yml` under `.github/actions/**`, and the root `action.yml` if present.
- `owner/repo[/subdir]@ref` resolves to that exact ref's `action.yml` (falling back to `action.yaml`) on `raw.githubusercontent.com`.
- `runs.using: composite` and reusable workflows (`owner/repo/.github/workflows/x.yml@ref`) are followed five levels deep; cycles stop at the repeat.
- `./path` is read from the checkout; `docker://image` is reported as `docker` and never fetched.

Nested composites name the breaking leaf step directly:

```text
WILL FAIL
  acme/outer@v1                composite
    acme/inner@v2              composite
      acme/leaf@v3             node20   no published release declares node24
```

For each failing action it queries the latest release on `api.github.com`, resolves its major tag, and checks what that tag declares. A 404, private repo, or rate limit is reported as `unknown` with the reason (never a silent pass):

```text
unknown
  acme/private@v1   ?   no action.yml or action.yaml at acme/private@v1 - wrong ref, or a private repository (set GITHUB_TOKEN)
```

Exit `1` if anything will fail, `0` otherwise. `--warn-only` always exits `0`, `--fail-on-unknown` fails unresolved refs, and `--json` prints structured output. In a workflow:

```yaml
- uses: Booyaka101/runner-drift@v1
  with:
    mode: actions
```

</details>

<details>
<summary><strong>Xcode 27 inventory (<code>xcode-27</code>, <code>xcode-27-xlarge</code>)</strong></summary>

`xcode-27` and `xcode-27-xlarge` are the arm64 macOS 27 runner labels. Both read the same [public image manifest](https://github.com/actions/runner-images/blob/main/images/macos/xcode-27-arm64-Readme.md). Invoking `xcodebuild` or `xcrun` in a `run:` step selects the `Xcode` inventory; `--tools Xcode` selects it explicitly.

Detection recognizes quoted executable paths and environment assignments with spaces. Quoted text, shell comments and here-document bodies do not select tools, and YAML written inside a shell script does not add runner targets. The scanner does not evaluate shell expansions, dynamic commands or YAML expressions; use `--tools Xcode` and `--label` when detection is insufficient.

```yaml
jobs:
  build:
    runs-on: xcode-27-xlarge
    steps:
      - run: xcodebuild -version
```

Run `runner-drift init` locally, then **commit `runner-lock.json`**. Add the guard after checkout in that job, before the build:

```yaml
      - uses: Booyaka101/runner-drift@v1
        with:
          fail-on: minor
```

Real CLI output against the live manifest on 2026-10-26 (Windows path separator):

```text
$ runner-drift init
Scanned 1 workflow file(s) in .github\workflows
Runner label: xcode-27-xlarge (image 20261022.0305.3, macOS 27.0.1 (26A434))
Locked 1 tool(s): Xcode
Wrote runner-lock.json
Next: add the guard step to your workflow (see the README) and commit runner-lock.json.
```

That lock has `imageOS: "macos27"`, `source: "manifest"`, and the Xcode version set `27.0`, `27.1`, `27.2`. On a matching image, `guard --fail-on any --no-summary --no-update-lock` reports:

```text
No drift - xcode-27-xlarge image 20261022.0305.3 -> 20261022.0305.3, 1 tool(s) unchanged.
```

The guard transcript was verified locally with `ImageOS=macos27` and `ImageVersion=20261022.0305.3`. Runtime `macos27` resolves to `xcode-27` without a lock; with a lock it preserves either Xcode alias. Comparing the two aliases with `plan` uses one shared manifest snapshot. If workflows contain both aliases, pass `init --label xcode-27-xlarge` (or `xcode-27`) explicitly and use a separate lock file per chosen label.

```bash
runner-drift plan --from macos-15 --to xcode-27-xlarge
runner-drift plan --from macos-15 --to xcode-27 --tools Xcode
```

**This is installed inventory, not selected-toolchain verification.** Xcode has no probe recipe. The manifest does not establish the selected default, `DEVELOPER_DIR`, SDK contents, or whether optional Metal components exist. Missing Xcode inventory or an unreadable manifest is unobserved, not a removal: `guard` warns, lists `Xcode` under `notCompared` in JSON, and preserves the existing lock entry.

</details>

<details>
<summary><strong>Multi-runner matrix lockfiles (<code>init --all</code>, <code>schemaVersion: 2</code>) &amp; composite action scanning</strong></summary>

Matrix workflows targeting multiple operating systems can lock every concrete runner label into one `schemaVersion: 2` lockfile with `runner-drift init --all`. Floating labels (`ubuntu-latest`, etc.) and `self-hosted` are skipped with a clear note. Local composite actions referenced via `uses: ./.github/actions/<name>` have their `action.yml`/`action.yaml` `run:` steps scanned automatically for tools.

Real output on a `[ubuntu-24.04, macos-15, windows-2025]` matrix workflow whose `.github/actions/build/action.yml` invokes `cmake` (live manifests on 2026-12-25):

```text
$ runner-drift init --all
Scanned 1 workflow file(s) in .github/workflows
Runner label: macos-15 (image 20261215.0925.1, macOS 15.8.3 (24H241)) - locked 1 tool(s): CMake
Runner label: ubuntu-24.04 (image 20261129.29.1, 24.04.5 LTS) - locked 1 tool(s): CMake
Runner label: windows-2025 (image 20261213.363.1, 10.0.26100 Build 34034) - locked 1 tool(s): CMake
Wrote runner-lock.json (schemaVersion 2, 3 runner(s))
Heads up: macos-15 is fully unsupported on 2027-11-29 (https://github.com/actions/runner-images/issues/15456)
Preview the move:  runner-drift plan --from macos-15 --to macos-26
Next: add the guard step to your workflow (see the README) and commit runner-lock.json.
```

In CI, `runner-drift guard` resolves only the current job's runner label (`--label`, `ImageOS`, or `sameManifestFamily`), diffs only that runner's locked tools, and leaves every sibling runner entry untouched when updating. Single-label `runner-drift init` and existing `schemaVersion: 1` lockfiles remain fully supported.

</details>

<details>
<summary><strong>SARIF 2.1.0 Code Scanning output (<code>--sarif</code>, <code>sarif-file</code>)</strong></summary>

Pass `--sarif <path>` to `guard`, `actions`, or `runners` (or set `sarif-file` on the action) to write a zero-dependency SARIF 2.1.0 log ready for `github/codeql-action/upload-sarif@v3`.

```yaml
      - id: drift
        uses: Booyaka101/runner-drift@v1
        with:
          fail-on-retirement: 365
          sarif-file: drift.sarif
      - if: always()
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: ${{ steps.drift.outputs.sarif }}
```

Stable rule IDs registered in `runs[0].tool.driver.rules`:

| Rule ID | Default level | Lane |
| --- | --- | --- |
| `RD/tool-drift-major` | `error` | Major, added, or removed tool drift (anchored to lockfile line 1) |
| `RD/tool-drift-minor` | `warning` | Minor tool drift (anchored to lockfile line 1) |
| `RD/tool-drift-patch` | `note` | Patch tool drift (anchored to lockfile line 1) |
| `RD/runner-retirement` | `error` | Pinned runner image retirement or brownout (`runs-on:` line/col) |
| `RD/runner-migration` | `warning` | Floating runner label migration window (`runs-on:` line/col) |
| `RD/action-node20-removed` | `error` | Action runtime removed with Node 20 (`uses:` line/col) |
| `RD/self-hosted-deprecation` | `error` | Self-hosted runner agent deprecation (matched `runs-on:` line/col) |

Each result carries repo-relative POSIX URIs, 1-indexed `startLine`/`startColumn` regions, and deterministic `partialFingerprints.primaryLocationLineHash`. Clean runs emit valid SARIF 2.1.0 with `results: []`.

</details>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/divider-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/divider-light.svg" />
  <img alt="" src=".github/assets/divider-dark.svg" width="100%" />
</picture>

## Telemetry

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/metrics-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/metrics-light.svg" />
  <img alt="runner-drift measured telemetry: 504/504 offline tests, 0 deps, 17 ESM modules, 3.8s duration" src=".github/assets/metrics-dark.svg" width="100%" />
</picture>

Metrics above are verified locally on Node 22+ via `node --test` against recorded live fixtures in `test/fixtures/`. Release tags and weekly npm download counts refresh automatically via `.github/workflows/readme-telemetry.yml`.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/divider-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/divider-light.svg" />
  <img alt="" src=".github/assets/divider-dark.svg" width="100%" />
</picture>

## Reference

<details>
<summary><strong>CLI flags &amp; exit codes</strong></summary>

| Flag | Applies to | Default | Meaning |
| --- | --- | --- | --- |
| `--workflows <path>` | all | `.github/workflows` | Workflow directory **or** a single workflow file |
| `--lock-file <path>` | `init`, `guard` | `runner-lock.json` | Lock file location |
| `--tools <a,b,c>` | all | detected | Override detection. Aliases (`python`, `npx`, `clang++`, `g++`, `javac`, ...) resolve to manifest names; anything else is matched case-insensitively |
| `--label <label>` | `init`, `guard` | detected | Explicit runner label |
| `--all` | `init` | off | Snapshot every concrete runner label into one `schemaVersion: 2` lockfile |
| `--from` / `--to` | `plan` | - | Runner labels to compare. `--to` is required unless `--from` is a floating label with an announced migration |
| `--fail-on <level>` | `guard` | never fail | `major`, `minor` or `any` |
| `--fail-on-retirement <days>` | `guard` | off | Fail when a pinned label retires or browns out within N days |
| `--fail-on-migration <days>` | `guard` | off | Fail when a floating label's announced migration starts within N days, or this runner is on the wrong side of it |
| `--org <name>` | `runners` | - | Organization to survey. Mutually exclusive with `--repo` |
| `--repo <owner/repo>` | `runners` | `$GITHUB_REPOSITORY` | Repository to survey |
| `--fail-on-deprecation <days>` | `runners`, `guard` | report only, window 30 | Set the window **and** fail when a runner version's support ends inside it |
| `--warn-only` | `actions` | off | Report every failing `uses:` and still exit 0 |
| `--fail-on-unknown` | `actions` | off | Also fail when a `uses:` cannot be resolved to a runtime |
| `--sarif <path>` | `guard`, `actions`, `runners` | off | Write a SARIF 2.1.0 report for GitHub Code Scanning |
| `--json` | all | off | Machine-readable output |
| `--no-summary` | `guard`, `runners`, `actions` | on | Skip the `$GITHUB_STEP_SUMMARY` write |
| `--no-update-lock` | `guard` | on | Report drift but leave the lock file untouched |
| `--as-of <date>` | `guard`, `plan`, `runners`, `actions` | today | Measure every countdown from this date instead. ISO only (`2026-10-19`, `2026-10-19T09:00`), read as UTC when no zone is given |

Exit codes: `0` success (including "drift found" without `--fail-on`, a refused permission, and an empty fleet), `1` drift at or above the `--fail-on` threshold, a label inside the `--fail-on-retirement` window, a floating label inside the `--fail-on-migration` window, a runner version inside the `--fail-on-deprecation` window, an `EXPIRED` runner version at any threshold, an action reference that stops working when Node 20 is removed (`actions`, unless `--warn-only`), or an unresolved reference under `--fail-on-unknown`, `2` usage / configuration error.

</details>

<details>
<summary><strong>Action inputs &amp; outputs</strong></summary>

| Input | Default | Meaning |
| --- | --- | --- |
| `mode` | `guard` | Which command the action runs: `guard`, `actions` or `runners` |
| `fail-on` | `''` | `major`, `minor`, `any`; empty means report only |
| `fail-on-retirement` | `''` | Days ahead to fail on a label retirement or brownout; empty disables |
| `fail-on-migration` | `''` | Days ahead to fail on an announced floating-label migration; empty disables |
| `fail-on-deprecation` | `''` | Days ahead to fail on this self-hosted runner's own agent version; empty disables. Needs `github-token` to carry administration read |
| `warn-only` | `false` | `mode: actions` only. Annotate and summarise every failing reference, but never fail the job |
| `fail-on-unknown` | `false` | `mode: actions` only. Treat a reference that could not be resolved as a failure |
| `tools` | `''` | Comma-separated override |
| `lock-file` | `runner-lock.json` | Lock file path |
| `workflows` | `.github/workflows` | Scanned when there is no lock yet |
| `version` | `1.6.0` | npm version of `runner-drift` to run |
| `sarif-file` | `''` | Path to write a SARIF 2.1.0 report (`guard`, `actions`, `runners`); empty disables |
| `package` | `''` | Override the npm spec, e.g. a `.tgz` built in the same job. Only useful for testing the action before the version it requests is published |
| `github-token` | `${{ github.token }}` | Rate limit, plus the runner listing for `fail-on-deprecation` (which the default token cannot read) |

Outputs: `lock-file` is the lock path that was read or written (`mode: guard`); `will-fail-count` is how many action references stop working when Node 20 is removed (`mode: actions`); `sarif` is the SARIF report path when `sarif-file` is set.

`mode` defaults to `guard`. `mode: runners` surveys the repository the job is running in; for an org-wide survey, run `npx runner-drift runners --org ...` in a plain `run:` step.

</details>

<details>
<summary><strong>JSON schemas (<code>runners --json</code>, <code>actions --json</code>, <code>runner-lock.json</code>)</strong></summary>

#### `runners --json`

Same keys on every path: on a refusal `groups` is empty and `message` / `hint` carry the reason; on success `message` is `null` and `hint` is `[]`.

```json
{
  "scope": { "kind": "org", "name": "acme", "path": "/orgs/acme" },
  "runnersUrl": "https://api.github.com/orgs/acme/actions/runners",
  "windowDays": 30,
  "failOn": true,
  "checkedAt": "2026-09-09T00:00:00.000Z",
  "status": "OK",
  "message": null,
  "hint": [],
  "truncated": false,
  "surveyedCount": 3,
  "totalCount": 3,
  "failing": true,
  "ghesNote": "enforcement covers github.com and GitHub Enterprise Cloud, not GitHub Enterprise Server",
  "autoUpdateNote": "self-hosted runners auto-update by default - at risk are ...",
  "source": "https://github.blog/changelog/2026-06-12-github-actions-minimum-version-enforcement-timeline-for-self-hosted-runners/",
  "groups": [
    {
      "version": "2.335.1",
      "count": 2,
      "names": ["arc-linux-1", "arc-linux-2"],
      "online": 2,
      "busy": 1,
      "ephemeral": true,
      "labels": ["self-hosted", "Linux", "X64", "gpu"],
      "status": "RUNTIME-DUE",
      "runtime": { "at": "2026-09-24T15:30:55Z", "date": "2026-09-24", "days": 15, "past": false },
      "registration": null,
      "unknownVersion": false,
      "unparsedDates": [],
      "source": "GET /orgs/acme/actions/runners/deprecations/2.335.1",
      "publishedAt": null,
      "updateTo": { "version": "2.337.0", "publishedAt": "2026-08-26T14:33:29Z" },
      "imagePinned": true,
      "workflowSites": [
        {
          "labels": ["self-hosted", "linux", "gpu"],
          "expression": false,
          "file": ".github/workflows/bench.yml",
          "line": 9,
          "col": 13,
          "runners": ["arc-linux-1", "arc-linux-2"]
        }
      ]
    }
  ]
}
```

`surveyedCount` is what was actually classified and `totalCount` is what the API claims the fleet is. They differ when truncated at the page cap or when `total_count` disagrees with the objects returned.

#### `actions --json`

Failing first, then unknown, then ok (trimmed to one failing and one ok reference):

```json
{
  "removalDate": "2026-09-23",
  "defaultSwitchedAt": "2026-06-16",
  "source": "https://github.blog/changelog/2025-09-19-deprecation-of-node-20-on-github-actions-runners/",
  "checkedAt": "2026-09-13T00:00:00.000Z",
  "daysLeft": 10,
  "root": ".",
  "workflowPath": ".github/workflows",
  "actionsPath": ".github/actions",
  "files": [
    {
      "file": ".github/workflows/ci.yml",
      "kind": "workflow"
    }
  ],
  "missing": false,
  "workflowsMissing": false,
  "readErrors": [],
  "totalReferences": 3,
  "uniqueReferences": 3,
  "counts": {
    "fail": 2,
    "unknown": 0,
    "ok": 1
  },
  "references": [
    {
      "ref": "actions/checkout@v4",
      "kind": "remote",
      "using": "node20",
      "source": "https://raw.githubusercontent.com/actions/checkout/v4/action.yml",
      "children": [],
      "status": "fail",
      "where": [
        {
          "file": ".github/workflows/ci.yml",
          "line": 8,
          "col": 15
        }
      ],
      "upgrade": {
        "available": true,
        "checked": true,
        "ref": "actions/checkout@v7",
        "tag": "v7",
        "latestRelease": "v7.0.1",
        "using": "node24",
        "url": "https://raw.githubusercontent.com/actions/checkout/v7/action.yml"
      }
    },
    {
      "ref": "actions/setup-node@v5",
      "kind": "remote",
      "using": "node24",
      "source": "https://raw.githubusercontent.com/actions/setup-node/v5/action.yml",
      "children": [],
      "status": "ok",
      "where": [
        {
          "file": ".github/workflows/ci.yml",
          "line": 9,
          "col": 15
        }
      ]
    }
  ],
  "failing": true
}
```

#### `runner-lock.json`

Single-runner (`schemaVersion: 1`, backwards-compatible):

```json
{
  "schemaVersion": 1,
  "label": "ubuntu-22.04",
  "imageOS": "ubuntu22",
  "imageVersion": "20260623.199.1",
  "tools": {
    "Python": { "versions": ["3.10.12"], "source": "probe", "command": "python3 --version" },
    "Clang":  { "versions": ["13.0.1", "14.0.0", "15.0.7"], "source": "manifest" }
  },
  "updatedAt": "2026-08-05T02:52:15.070Z"
}
```

Multi-runner matrix (`schemaVersion: 2`, created by `runner-drift init --all`):

```json
{
  "schemaVersion": 2,
  "runners": {
    "ubuntu-24.04": {
      "imageOS": "ubuntu24",
      "imageVersion": "20261129.29.1",
      "tools": { "CMake": { "versions": ["3.31.6"], "source": "manifest" } },
      "updatedAt": "2026-12-25T11:20:59.655Z"
    },
    "macos-15": {
      "imageOS": "macos15",
      "imageVersion": "20261215.0925.1",
      "tools": { "CMake": { "versions": ["4.4.3"], "source": "manifest" } },
      "updatedAt": "2026-12-25T11:20:59.655Z"
    }
  },
  "updatedAt": "2026-12-25T11:20:59.655Z"
}
```

`guard` probes the tool directly (`python3 --version`, `clang --version`, `java -version`, ...) when it can, falling back to the manifest for that exact image version. A tool the manifest cannot answer for (unreadable manifest or missing heading with no probe recipe) is listed under `notCompared` in `--json`, warned on, and preserved in the lock. A tool with a probe recipe that is missing from both the machine and the manifest is reported as removed.

</details>

<details>
<summary><strong>Supported labels, deadlines &amp; migrations</strong></summary>

`ubuntu-22.04`, `ubuntu-24.04`, `ubuntu-26.04` (+ `-arm`), `windows-2022`, `windows-2025`, `macos-14`, `macos-15`, `macos-26` (+ `-arm64`), `xcode-27`, `xcode-27-xlarge` (both arm64, macOS 27).

Deadline data covers images with an announced retirement date: `ubuntu-22.04` (+ arm), `macos-14` (+ arm64, `-large`, `-xlarge`), and `macos-15` (+ `-intel`, `-arm64`, `-large`, `-xlarge`, deprecating 2027-08-02 and unsupported 2027-11-29 per [#15456](https://github.com/actions/runner-images/issues/15456)). The `-intel`, `-large`, and `-xlarge` macOS labels have no separate public manifest, so they get the retirement countdown and `--fail-on-retirement`, not the tool diff.

Migration data covers floating labels with an announced move: `ubuntu-latest` (`ubuntu-24.04` -> `ubuntu-26.04`, 2026-10-19 to 2026-11-19, [#14748](https://github.com/actions/runner-images/issues/14748)). That issue covers the x64 label only, so `ubuntu-latest-arm` has no entry. `MIGRATIONS` in `src/labels.mjs` is separate from `DEADLINES`.

</details>

<details>
<summary><strong>Limitations</strong></summary>

- **Floating labels are refused except where GitHub said otherwise.** `plan` refuses floating labels unless present in `MIGRATIONS` (and still refuses a floating `--to`). `guard` reads the real label from `ImageOS` at run time.
- **Migration windows are a hardcoded table** covering announced moves only; GitHub publishes no feed for these.
- **Image deadlines are a hardcoded table; runner-version deadlines are not.** `src/labels.mjs` transcribes [#14254](https://github.com/actions/runner-images/issues/14254), [#13518](https://github.com/actions/runner-images/issues/13518), and [#15456](https://github.com/actions/runner-images/issues/15456). Self-hosted runner agent dates are fetched live from `GET /{scope}/actions/runners/deprecations/{version}` on every run.
- **`registration_deprecates_at` is documented but not yet populated.** Checked 2026-09-09 against the [schema](https://docs.github.com/en/rest/actions/self-hosted-runners?apiVersion=2022-11-28) for `2.325.0` to `2.337.0`; `REGISTRATION-DUE` is implemented and tested, and versions below the `2.329.0` registration floor are called out on their own line.
- **Detection is a targeted line scan**, not a full YAML parse (zero dependencies). It handles inline, flow-sequence and block-sequence `runs-on:`, `group:`/`labels:` mappings, `runs-on: ${{ matrix.os }}`, and local composite actions (`uses: ./.github/actions/<name>`), skipping comments, block scalars and prose keys (`run`, `name`, `if`). Use `--tools` and `--label` to override.
- **Resolving `uses:` needs the network**, reporting 404, private repo, offline, or rate limits as `unknown` with the reason. Unauthenticated `api.github.com` allows 60 calls/hour, so set `GITHUB_TOKEN` when checking many failing actions.
- **A `${{ }}` reference is undecidable** and reported as `unknown`, same as a private action without a token.
- **Root `action.yml` steps are checked, not its own `runs.using:`**, unless a job references `uses: ./`.
- **Composites nest five levels deep, then stop.** Deeper chains or cycles report `unknown` with the reason; upgrade suggestions attach to the leaf row that declares a runtime.
- **Self-hosted runners have their own lane, not a skip.** Without a token carrying administration read, `guard` falls back to its `::notice` and exits `0`.
- **Repo and org scope only.** Checked 2026-09-09 against GitHub's [OpenAPI description](https://github.com/github/rest-api-description): `/orgs/` and `/repos/` are the only deprecations paths on `github.com` and GHEC (`--enterprise` is deliberately absent).
- **Source files are not scanned for pinned runner versions.** For scanning Dockerfiles/Helm/Terraform, see [`canblmz1/gh-runner-eol`](https://github.com/canblmz1/gh-runner-eol).
- **Fleets larger than 1000 runners are reported as a prefix** (ten pages of 100), explicitly noting how much was surveyed of `total_count`.
- **Azure DevOps is out of scope.**
- **No auto-fix.** `runner-drift` tells you what moved and who moved it; the migration is yours.
- **Multi-version probes report one version** (e.g. `clang --version` vs all three manifest versions); `source` records which observation mode was used.

</details>

<details>
<summary><strong>Development &amp; test fixtures</strong></summary>

```bash
git clone https://github.com/Booyaka101/runner-drift
cd runner-drift
node --test          # fully offline against recorded real fixtures
```

Tests run against real manifest snapshots in `test/fixtures/` (`Ubuntu2204` and `Ubuntu2404` at two image versions each, `Ubuntu2604`, `macos-15`, and `xcode-27-arm64`), deterministic golden `plan` output, verbatim live runner deprecation responses recorded 2026-09-09 in `test/fixtures/runners/deprecations-recorded.json`, and an actions fixture repo in `test/fixtures/actions-repo/`.

The Xcode snapshot is pinned to runner-images commit `dd1a667c2b8ff5a9fb907e6087544ec48f0bbc8b` (image `20261022.0305.3`); recorded path-specific commits retain API order while history tests assert numeric image-version order.

Runner tests stub `globalThis.fetch` so `src/runners.mjs` exercises `src/http.mjs` (401, 403, 404, rate limits). Action-runtime tests cover nested composites, cycles, private 404s, reusable workflows, `action.yaml`, and SHA pins with trailing version comments. Action runtime claims in this README were read from each ref's live `action.yml` on 2026-09-13.

</details>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/assets/divider-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset=".github/assets/divider-light.svg" />
  <img alt="" src=".github/assets/divider-dark.svg" width="100%" />
</picture>

## License

MIT. See [LICENSE](LICENSE).
