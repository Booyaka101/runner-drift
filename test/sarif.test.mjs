import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import {
  buildSarif,
  writeSarif,
  sarifUri,
  SARIF_VERSION,
  SARIF_SCHEMA,
  RULE_IDS,
  SARIF_RULES,
} from '../src/sarif.mjs';
import { diffTool } from '../src/diff.mjs';
import { retirementFindings } from '../src/report.mjs';
import { runGuard, runActions, runRunners, main, EXIT_OK, EXIT_DRIFT, EXIT_USAGE } from '../src/cli.mjs';
import { writeLock } from '../src/lock.mjs';
import {
  captureIO,
  FIXTURES,
  ACTIONS_REPO,
  actionRoutes,
  fixtureLoader,
  readRunnerFixtures,
  runnerRoutes,
  stubApi,
} from './helpers.mjs';

const REQUIRED_RULES = [
  'RD/tool-drift-major',
  'RD/tool-drift-minor',
  'RD/tool-drift-patch',
  'RD/runner-retirement',
  'RD/runner-migration',
  'RD/action-node20-removed',
  'RD/self-hosted-deprecation',
];

function assertValidSarif(doc) {
  assert.equal(doc.version, '2.1.0');
  assert.equal(doc.$schema, SARIF_SCHEMA);
  assert.ok(Array.isArray(doc.runs) && doc.runs.length === 1);
  const run = doc.runs[0];
  assert.equal(run.tool.driver.name, 'runner-drift');
  assert.ok(typeof run.tool.driver.version === 'string' && run.tool.driver.version.length > 0);
  const ruleIds = run.tool.driver.rules.map((r) => r.id);
  for (const id of REQUIRED_RULES) {
    assert.ok(ruleIds.includes(id), `rule ${id} registered`);
  }
  assert.ok(Array.isArray(run.results));
  for (const res of run.results) {
    assert.ok(ruleIds.includes(res.ruleId), `result ruleId ${res.ruleId} exists in rules`);
    assert.equal(run.tool.driver.rules[res.ruleIndex].id, res.ruleId);
    assert.ok(['error', 'warning', 'note', 'none'].includes(res.level));
    assert.ok(typeof res.message?.text === 'string' && res.message.text.length > 0);
    assert.ok(Array.isArray(res.locations) && res.locations.length >= 1);
    const phys = res.locations[0].physicalLocation;
    assert.ok(typeof phys.artifactLocation.uri === 'string' && phys.artifactLocation.uri.length > 0);
    assert.ok(!phys.artifactLocation.uri.includes('\\'), 'POSIX URI has no backslashes');
    assert.ok(!phys.artifactLocation.uri.startsWith('./'), 'POSIX URI has no leading ./');
    assert.ok(Number.isInteger(phys.region.startLine) && phys.region.startLine >= 1);
    assert.ok(Number.isInteger(phys.region.startColumn) && phys.region.startColumn >= 1);
    assert.match(res.partialFingerprints?.primaryLocationLineHash ?? '', /^[0-9a-f]{32}$/);
  }
}

test('clean buildSarif emits valid SARIF 2.1.0 with all 7 rules and results: []', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  const doc = buildSarif();
  assertValidSarif(doc);
  assert.equal(doc.runs[0].tool.driver.version, pkg.version, 'default SARIF toolVersion tracks package.json');
  assert.equal(doc.version, SARIF_VERSION);
  assert.equal(doc.runs[0].tool.driver.rules.length, SARIF_RULES.length);
  assert.deepEqual(doc.runs[0].results, []);
});

test('buildSarif maps major/minor/patch tool drift to lockfile line 1 with deterministic fingerprints', () => {
  const drift = {
    label: 'ubuntu-24.04',
    lockFile: '.\\runner-lock.json',
    diffs: [
      diffTool('Node.js', ['20.1.0'], ['22.1.0']),
      diffTool('Python', ['3.12.1'], ['3.13.0']),
      diffTool('CMake', ['3.31.5'], ['3.31.6']),
      diffTool('Git', ['2.45.0'], ['2.45.0']),
    ],
    attribution: {},
  };
  const a = buildSarif({ toolVersion: '1.6.0', drift });
  const b = buildSarif({ toolVersion: '1.6.0', drift });
  assertValidSarif(a);
  assert.equal(a.runs[0].results.length, 3, 'unchanged tools omitted');
  assert.deepEqual(
    a.runs[0].results.map((r) => [r.ruleId, r.level, r.locations[0].physicalLocation.artifactLocation.uri, r.locations[0].physicalLocation.region.startLine]),
    [
      [RULE_IDS.TOOL_DRIFT_MAJOR, 'error', 'runner-lock.json', 1],
      [RULE_IDS.TOOL_DRIFT_MINOR, 'warning', 'runner-lock.json', 1],
      [RULE_IDS.TOOL_DRIFT_PATCH, 'note', 'runner-lock.json', 1],
    ],
  );
  assert.deepEqual(
    a.runs[0].results.map((r) => r.partialFingerprints.primaryLocationLineHash),
    b.runs[0].results.map((r) => r.partialFingerprints.primaryLocationLineHash),
  );
});

test('partialFingerprints stay identical across different dates for the same retirement site', () => {
  const sites = [{ label: 'macos-15', file: '.github\\workflows\\ci.yml', line: 6, col: 14 }];
  const f1 = retirementFindings(sites, { now: new Date('2027-01-01T00:00:00Z'), days: 365 });
  const f2 = retirementFindings(sites, { now: new Date('2027-02-15T00:00:00Z'), days: 365 });
  const s1 = buildSarif({ retirement: { days: 365, findings: f1 } });
  const s2 = buildSarif({ retirement: { days: 365, findings: f2 } });
  assertValidSarif(s1);
  assertValidSarif(s2);
  assert.equal(
    s1.runs[0].results[0].partialFingerprints.primaryLocationLineHash,
    s2.runs[0].results[0].partialFingerprints.primaryLocationLineHash,
  );
});

test('acceptance: matrix workflow + macos-15 guard --fail-on-retirement 365 --sarif --as-of 2027-01-01', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runner-drift-sarif-'));
  const wfDir = path.join(dir, '.github', 'workflows');
  const sarifPath = path.join(dir, 'out', 'drift.sarif');
  await mkdir(wfDir, { recursive: true });
  await writeFile(
    path.join(wfDir, 'matrix.yml'),
    [
      'name: ci',
      'jobs:',
      '  build:',
      '    strategy:',
      '      matrix:',
      '        os: [ubuntu-24.04, macos-15, windows-2025]',
      '    runs-on: ${{ matrix.os }}',
      '    steps:',
      '      - uses: ./.github/actions/build',
    ].join('\n'),
    'utf8',
  );
  try {
    const cap = captureIO();
    const code = await runGuard(
      {
        workflows: wfDir,
        'fail-on-retirement': '365',
        sarif: sarifPath,
        summary: false,
      },
      cap.io,
      { GITHUB_WORKSPACE: dir },
      { now: new Date('2027-01-01T00:00:00Z') },
    );
    assert.equal(code, EXIT_DRIFT);
    const sarif = JSON.parse(await readFile(sarifPath, 'utf8'));
    assertValidSarif(sarif);
    assert.equal(sarif.runs[0].results.length, 1);
    const res = sarif.runs[0].results[0];
    assert.equal(res.ruleId, RULE_IDS.RUNNER_RETIREMENT);
    assert.equal(res.level, 'error');
    assert.equal(res.locations[0].physicalLocation.artifactLocation.uri, '.github/workflows/matrix.yml');
    assert.equal(res.locations[0].physicalLocation.region.startLine, 6);
    assert.equal(res.locations[0].physicalLocation.region.startColumn, 28);
    assert.match(res.message.text, /macos-15/);
    assert.match(res.message.text, /issues\/15456/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('guard --sarif emits tool drift and migration findings, and clean runs emit results: []', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runner-drift-sarif-guard-'));
  const lockFile = path.join(dir, 'runner-lock.json');
  const sarifPath = path.join(dir, 'drift.sarif');
  const cleanSarifPath = path.join(dir, 'clean.sarif');
  try {
    await writeLock(
      {
        label: 'ubuntu-24.04',
        imageOS: 'ubuntu24',
        imageVersion: '20260720.247.2',
        tools: { 'Node.js': { versions: ['18.0.0'], source: 'probe' } },
      },
      lockFile,
    );
    const cap = captureIO();
    const code = await runGuard(
      {
        'lock-file': lockFile,
        workflows: path.join(FIXTURES, 'workflows-migration'),
        tools: 'node',
        'fail-on': 'major',
        'fail-on-migration': '30',
        sarif: sarifPath,
        'update-lock': false,
        summary: false,
      },
      cap.io,
      { ImageOS: 'ubuntu24', ImageVersion: '20260720.247.2', GITHUB_WORKSPACE: dir },
      {
        now: new Date('2026-10-01T00:00:00Z'),
        loadManifest: fixtureLoader({ 'ubuntu-24.04': 'ubuntu-24.04@2026-09' }),
      },
    );
    assert.equal(code, EXIT_DRIFT);
    const sarif = JSON.parse(await readFile(sarifPath, 'utf8'));
    assertValidSarif(sarif);
    const ids = sarif.runs[0].results.map((r) => r.ruleId);
    assert.ok(ids.includes(RULE_IDS.TOOL_DRIFT_MAJOR));
    assert.ok(ids.includes(RULE_IDS.RUNNER_MIGRATION));

    // Clean run (matching Node.js version, no retirement/migration).
    await writeLock(
      {
        label: 'ubuntu-24.04',
        imageOS: 'ubuntu24',
        imageVersion: '20260720.247.2',
        tools: { 'Node.js': { versions: [process.versions.node], source: 'probe' } },
      },
      lockFile,
    );
    const cleanCap = captureIO();
    const cleanCode = await runGuard(
      { 'lock-file': lockFile, tools: 'node', sarif: cleanSarifPath, 'update-lock': false, summary: false },
      cleanCap.io,
      { ImageOS: 'ubuntu24', ImageVersion: '20260720.247.2' },
    );
    assert.equal(cleanCode, EXIT_OK);
    const cleanSarif = JSON.parse(await readFile(cleanSarifPath, 'utf8'));
    assertValidSarif(cleanSarif);
    assert.deepEqual(cleanSarif.runs[0].results, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('actions --sarif emits RD/action-node20-removed at exact uses: coordinates', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runner-drift-sarif-actions-'));
  const sarifPath = path.join(dir, 'actions.sarif');
  const api = stubApi(actionRoutes());
  try {
    const cap = captureIO();
    const code = await runActions(
      { sarif: sarifPath, summary: false },
      cap.io,
      { root: ACTIONS_REPO, now: new Date('2026-09-13T00:00:00Z') },
    );
    assert.equal(code, EXIT_DRIFT);
    const sarif = JSON.parse(await readFile(sarifPath, 'utf8'));
    assertValidSarif(sarif);
    assert.ok(sarif.runs[0].results.length >= 4);
    for (const r of sarif.runs[0].results) {
      assert.equal(r.ruleId, RULE_IDS.ACTION_NODE20_REMOVED);
      assert.equal(r.level, 'error');
    }
  } finally {
    api.restore();
    await rm(dir, { recursive: true, force: true });
  }
});

test('runners --sarif emits RD/self-hosted-deprecation with workflow sites and clean fallback', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runner-drift-sarif-runners-'));
  const wfDir = path.join(dir, '.github', 'workflows');
  const sarifPath = path.join(dir, 'runners.sarif');
  const noWfSarifPath = path.join(dir, 'runners-nowf.sarif');
  await mkdir(wfDir, { recursive: true });
  await writeFile(
    path.join(wfDir, 'gpu.yml'),
    'jobs:\n  bench:\n    runs-on: [self-hosted, linux, gpu]\n    steps:\n      - run: echo ok\n',
    'utf8',
  );
  const { recorded, fleets, releases } = await readRunnerFixtures();
  const api = stubApi(runnerRoutes({ scopePath: '/orgs/acme', fleet: fleets.arc, recorded, releases }));
  try {
    const cap = captureIO();
    const code = await runRunners(
      { org: 'acme', 'fail-on-deprecation': '30', workflows: wfDir, sarif: sarifPath, summary: false },
      cap.io,
      { GITHUB_WORKSPACE: dir },
      { now: new Date('2026-09-09T00:00:00Z') },
    );
    assert.equal(code, EXIT_DRIFT);
    const sarif = JSON.parse(await readFile(sarifPath, 'utf8'));
    assertValidSarif(sarif);
    assert.ok(sarif.runs[0].results.length >= 1);
    const first = sarif.runs[0].results[0];
    assert.equal(first.ruleId, RULE_IDS.SELF_HOSTED_DEPRECATION);
    assert.equal(first.locations[0].physicalLocation.artifactLocation.uri, '.github/workflows/gpu.yml');
    assert.equal(first.locations[0].physicalLocation.region.startLine, 3);

    // Without matching workflows, findings anchor cleanly to runner-lock.json line 1.
    const cap2 = captureIO();
    await runRunners(
      { org: 'acme', 'fail-on-deprecation': '30', workflows: path.join(dir, 'missing'), sarif: noWfSarifPath, summary: false },
      cap2.io,
      { GITHUB_WORKSPACE: dir },
      { now: new Date('2026-09-09T00:00:00Z') },
    );
    const sarif2 = JSON.parse(await readFile(noWfSarifPath, 'utf8'));
    assertValidSarif(sarif2);
    assert.equal(sarif2.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri, 'runner-lock.json');
    assert.equal(sarif2.runs[0].results[0].locations[0].physicalLocation.region.startLine, 1);
  } finally {
    api.restore();
    await rm(dir, { recursive: true, force: true });
  }
});

test('--sarif rejects an empty path cleanly and action.yml wires sarif-file and sarif output', async () => {
  const cap = captureIO();
  assert.equal(await main(['guard', '--sarif', ''], cap.io), EXIT_USAGE);
  assert.match(cap.stderr, /--sarif needs a file path/);

  assert.equal(sarifUri('.\\a\\b.yml'), 'a/b.yml');
  assert.equal(sarifUri('././a/b.yml'), 'a/b.yml');

  const yml = await readFile(new URL('../action.yml', import.meta.url), 'utf8');
  assert.match(yml, /^ {2}sarif-file:$/m);
  assert.match(yml, /sarif:\n {4}description: .*\n {4}value: \$\{\{ steps\.drift\.outputs\.sarif \}\}/);
  assert.match(yml, /RD_SARIF_FILE: \$\{\{ inputs\.sarif-file \}\}/);
  assert.match(yml, /args\+=\(--sarif "\$SARIF_ABS"\)/);
  assert.ok(
    yml.indexOf("printf 'sarif=%s\\n'") < yml.indexOf('npx --yes'),
    'sarif output must be written before invoking runner-drift so exit 1 still populates the step output',
  );
});

test('writeSarif reports unwritable paths cleanly with SARIF_WRITE', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'runner-drift-sarif-err-'));
  const blocker = path.join(dir, 'file');
  await writeFile(blocker, 'x', 'utf8');
  try {
    await assert.rejects(
      () => writeSarif(buildSarif(), path.join(blocker, 'nested', 'out.sarif')),
      (err) => err.code === 'SARIF_WRITE',
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
