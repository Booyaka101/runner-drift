import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises';
import {
  SCHEMA_VERSION,
  LEGACY_SCHEMA_VERSION,
  readLock,
  writeLock,
  emptyMatrixLock,
  getRunnerEntry,
  setRunnerEntry,
  isMatrixLock,
} from '../src/lock.mjs';
import { deadlineFor, nextBrownout, pathForLabel, retirementStatus } from '../src/labels.mjs';
import { detect } from '../src/detect.mjs';
import { runInit, runGuard, main, EXIT_OK, EXIT_DRIFT, EXIT_USAGE } from '../src/cli.mjs';
import { captureIO, jsonOf, loadFixtureManifest, readFixture, stubApi } from './helpers.mjs';

async function tmp(prefix = 'runner-drift-matrix-') {
  return mkdtemp(path.join(os.tmpdir(), prefix));
}

async function makeRepo({ workflows = {}, actions = {} }) {
  const dir = await tmp();
  const wfDir = path.join(dir, '.github', 'workflows');
  await mkdir(wfDir, { recursive: true });
  for (const [name, body] of Object.entries(workflows)) {
    await writeFile(path.join(wfDir, name), body, 'utf8');
  }
  for (const [rel, body] of Object.entries(actions)) {
    const target = path.join(dir, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, body, 'utf8');
  }
  return { dir, workflows: wfDir };
}

/* ----------------------------------------------------------- v1 & v2 lock */

test('SCHEMA_VERSION is 2 and v2 lockfile round-trips cleanly', async () => {
  assert.equal(SCHEMA_VERSION, 2);
  assert.equal(LEGACY_SCHEMA_VERSION, 1);

  const dir = await tmp();
  const file = path.join(dir, 'runner-lock.json');
  try {
    const input = {
      schemaVersion: 2,
      runners: {
        'ubuntu-24.04': {
          imageOS: 'ubuntu24',
          imageVersion: '20260720.247.2',
          tools: { CMake: { versions: ['3.31.6'], source: 'manifest' } },
          updatedAt: '2026-12-25T00:00:00.000Z',
        },
        'macos-15': {
          imageOS: 'macos15',
          imageVersion: '20260720.0353.1',
          tools: { CMake: { versions: ['3.31.6'], source: 'manifest' } },
          updatedAt: '2026-12-25T00:00:00.000Z',
        },
      },
      updatedAt: '2026-12-25T00:00:00.000Z',
    };
    const written = await writeLock(input, file);
    const read = await readLock(file);
    assert.deepEqual(read, written);
    assert.equal(read.schemaVersion, 2);
    assert.equal(isMatrixLock(read), true);
    assert.deepEqual(Object.keys(read.runners).sort(), ['macos-15', 'ubuntu-24.04']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readLock accepts v1 and v2 and rejects unknown versions or bad v2 shapes', async () => {
  const dir = await tmp();
  try {
    const v1File = path.join(dir, 'v1.json');
    await writeFile(
      v1File,
      JSON.stringify({
        schemaVersion: 1,
        label: 'ubuntu-24.04',
        imageOS: 'ubuntu24',
        imageVersion: '20260720.247.2',
        tools: { CMake: { versions: ['3.31.6'], source: 'manifest' } },
      }),
      'utf8',
    );
    const v1 = await readLock(v1File);
    assert.equal(v1.schemaVersion, 1);
    assert.equal(isMatrixLock(v1), false);

    for (const badVersion of [0, 3, 99, '2', null]) {
      const f = path.join(dir, `bad-${String(badVersion)}.json`);
      await writeFile(f, JSON.stringify({ schemaVersion: badVersion, runners: {} }), 'utf8');
      await assert.rejects(() => readLock(f), (err) => err.code === 'LOCK_VERSION');
    }

    const noRunners = path.join(dir, 'no-runners.json');
    await writeFile(noRunners, JSON.stringify({ schemaVersion: 2 }), 'utf8');
    await assert.rejects(() => readLock(noRunners), (err) => err.code === 'LOCK_SHAPE');

    const badRunner = path.join(dir, 'bad-runner.json');
    await writeFile(badRunner, JSON.stringify({ schemaVersion: 2, runners: { 'ubuntu-24.04': 'nope' } }), 'utf8');
    await assert.rejects(() => readLock(badRunner), (err) => err.code === 'LOCK_SHAPE');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('getRunnerEntry and setRunnerEntry work transparently across v1 and v2 without clobbering siblings', () => {
  const v1 = {
    schemaVersion: 1,
    label: 'xcode-27-xlarge',
    imageOS: 'macos27',
    imageVersion: '20261022.0305.3',
    tools: { Xcode: { versions: ['27.0'], source: 'manifest' } },
    updatedAt: '2026-10-26T00:00:00.000Z',
  };
  assert.equal(getRunnerEntry(v1, 'xcode-27-xlarge').label, 'xcode-27-xlarge');
  assert.equal(getRunnerEntry(v1, 'xcode-27').label, 'xcode-27-xlarge');
  assert.equal(getRunnerEntry(v1, 'ubuntu-24.04'), null);
  assert.equal(getRunnerEntry(v1).label, 'xcode-27-xlarge');

  const updatedV1 = setRunnerEntry(v1, 'xcode-27-xlarge', {
    imageOS: 'macos27',
    imageVersion: '20261029.1.1',
    tools: { Xcode: { versions: ['27.1'], source: 'manifest' } },
    updatedAt: '2026-10-29T00:00:00.000Z',
  });
  assert.equal(updatedV1.schemaVersion, 1);
  assert.equal(updatedV1.imageVersion, '20261029.1.1');

  const v2 = {
    ...emptyMatrixLock(),
    runners: {
      'ubuntu-24.04': {
        imageOS: 'ubuntu24',
        imageVersion: '20260720.247.2',
        tools: { 'Node.js': { versions: ['20.0.0'], source: 'probe' } },
        updatedAt: '2026-08-01T00:00:00.000Z',
      },
      'xcode-27-xlarge': {
        imageOS: 'macos27',
        imageVersion: '20261022.0305.3',
        tools: { Xcode: { versions: ['27.0'], source: 'manifest' } },
        updatedAt: '2026-10-26T00:00:00.000Z',
      },
    },
    updatedAt: '2026-10-26T00:00:00.000Z',
  };

  assert.equal(getRunnerEntry(v2, 'ubuntu-24.04').imageVersion, '20260720.247.2');
  assert.equal(getRunnerEntry(v2, 'xcode-27').label, 'xcode-27-xlarge');
  assert.equal(getRunnerEntry(v2, 'constructor'), null);
  assert.equal(getRunnerEntry(v2, 'windows-2025'), null);

  const updatedV2 = setRunnerEntry(v2, 'ubuntu-24.04', {
    imageOS: 'ubuntu24',
    imageVersion: '20260907.300.1',
    tools: { 'Node.js': { versions: ['22.18.0'], source: 'probe' } },
    updatedAt: '2026-12-25T00:00:00.000Z',
  });
  assert.equal(updatedV2.schemaVersion, 2);
  assert.equal(updatedV2.runners['ubuntu-24.04'].imageVersion, '20260907.300.1');
  assert.deepEqual(updatedV2.runners['xcode-27-xlarge'], v2.runners['xcode-27-xlarge']);
});

/* ------------------------------------------- local composite action detect */

test('detect() scans local composite actions (.yml and .yaml), nested chains, and stays cycle-safe', async () => {
  const { dir, workflows } = await makeRepo({
    workflows: {
      'ci.yml': [
        'jobs:',
        '  build:',
        '    strategy:',
        '      matrix:',
        '        os: [ubuntu-24.04, macos-15, windows-2025]',
        '    runs-on: ${{ matrix.os }}',
        '    steps:',
        '      - uses: actions/checkout@v7',
        '      - uses: ./.github/actions/build',
        '      - uses: ./.github/actions/missing-action',
        '      - uses: ./.github/actions/node-action',
        '      - uses: ../outside-repo',
      ].join('\n'),
    },
    actions: {
      '.github/actions/build/action.yml': [
        'name: build',
        'runs:',
        '  using: composite',
        '  steps:',
        '    - shell: bash',
        '      run: |',
        '        cmake -S . -B build',
        '        cmake --build build',
        '    - uses: ./.github/actions/nested',
      ].join('\n'),
      '.github/actions/nested/action.yaml': [
        'name: nested',
        'runs:',
        '  using: composite',
        '  steps:',
        '    - uses: actions/setup-go@v5',
        '    - uses: ./.github/actions/build',
      ].join('\n'),
      '.github/actions/node-action/action.yml': [
        'name: js',
        'runs:',
        '  using: node24',
        '  main: dist/index.js',
        '  # run: clang --version',
      ].join('\n'),
    },
  });
  try {
    const d = await detect(workflows);
    assert.equal(d.missing, false);
    assert.deepEqual(d.labels, ['macos-15', 'ubuntu-24.04', 'windows-2025']);
    assert.deepEqual(d.tools, ['CMake', 'Go']);
    assert.equal(d.files.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/* ----------------------------------------------------------- init --all */

const WINDOWS_2025_MANIFEST = [
  '# Windows Server 2025',
  '- OS Version: Microsoft Windows Server 2025 Datacenter',
  '- Image Version: 20261201.1.0',
  '### Installed Software',
  '- CMake 3.31.6',
  '- Node 22.20.0',
].join('\n');

async function matrixManifestLoader(label) {
  if (label === 'windows-2025') {
    const { parseManifest } = await import('../src/manifest.mjs');
    return { ...parseManifest(WINDOWS_2025_MANIFEST, label), skipped: false, url: 'fixture:windows-2025', ref: 'fixture' };
  }
  return loadFixtureManifest(label);
}

test('init --all snapshots every concrete matrix runner + composite tools into one v2 lockfile', async () => {
  const { dir, workflows } = await makeRepo({
    workflows: {
      'ci.yml': [
        'jobs:',
        '  build:',
        '    strategy:',
        '      matrix:',
        '        os: [ubuntu-24.04, macos-15, windows-2025]',
        '    runs-on: ${{ matrix.os }}',
        '    steps:',
        '      - uses: actions/checkout@v7',
        '      - uses: ./.github/actions/build',
        '  lint:',
        '    runs-on: ubuntu-latest',
        '    steps:',
        '      - run: echo ok',
        '  gpu:',
        '    runs-on: [self-hosted, linux]',
        '    steps:',
        '      - run: echo ok',
      ].join('\n'),
    },
    actions: {
      '.github/actions/build/action.yml': [
        'name: build',
        'runs:',
        '  using: composite',
        '  steps:',
        '    - shell: bash',
        '      run: cmake -S . -B build',
      ].join('\n'),
    },
  });
  const lockFile = path.join(dir, 'runner-lock.json');
  try {
    const cap = captureIO();
    const code = await runInit(
      { all: true, workflows, 'lock-file': lockFile },
      cap.io,
      { loadManifest: matrixManifestLoader, now: new Date('2026-12-25T00:00:00Z') },
    );
    assert.equal(code, EXIT_OK, cap.stderr);
    assert.match(cap.stdout, /Skipped floating label\(s\): ubuntu-latest/);
    assert.match(cap.stdout, /Skipped self-hosted label/);
    assert.match(cap.stdout, /schemaVersion 2, 3 runner\(s\)/);
    assert.match(cap.stdout, /Heads up: macos-15 is fully unsupported on 2027-11-29/);

    const lock = await readLock(lockFile);
    assert.equal(lock.schemaVersion, 2);
    assert.deepEqual(Object.keys(lock.runners).sort(), ['macos-15', 'ubuntu-24.04', 'windows-2025']);
    for (const label of ['ubuntu-24.04', 'macos-15', 'windows-2025']) {
      assert.ok(lock.runners[label].tools.CMake.versions.length >= 1, `${label} locked CMake`);
      assert.equal(lock.runners[label].tools.CMake.source, 'manifest');
      assert.ok(lock.runners[label].imageVersion);
    }
    assert.equal(lock.runners['ubuntu-24.04'].imageOS, 'ubuntu24');
    assert.equal(lock.runners['macos-15'].imageOS, 'macos15');
    assert.equal(lock.runners['windows-2025'].imageOS, 'win25');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('init --all rejects --label together and handles floating-only / self-hosted-only repos', async () => {
  const { dir, workflows } = await makeRepo({
    workflows: {
      'a.yml': 'jobs:\n  a:\n    runs-on: ubuntu-latest\n    steps:\n      - run: python x.py\n',
    },
  });
  try {
    const both = captureIO();
    assert.equal(await runInit({ all: true, label: 'ubuntu-24.04', workflows }, both.io), EXIT_USAGE);
    assert.match(both.stderr, /mutually exclusive/);

    const floatOnly = captureIO();
    assert.equal(await runInit({ all: true, workflows }, floatOnly.io), EXIT_USAGE);
    assert.match(floatOnly.stderr, /Only floating label\(s\) found/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  const sh = await makeRepo({
    workflows: {
      's.yml': 'jobs:\n  s:\n    runs-on: [self-hosted, linux]\n    steps:\n      - run: python x.py\n',
    },
  });
  try {
    const cap = captureIO();
    assert.equal(await runInit({ all: true, workflows: sh.workflows }, cap.io), EXIT_OK);
    assert.match(cap.stdout, /Only self-hosted runners found/);
  } finally {
    await rm(sh.dir, { recursive: true, force: true });
  }
});

/* ----------------------------------------------------- guard on v2 lock */

test('guard on a v2 lockfile diffs only the current runner and preserves siblings untouched', async () => {
  const dir = await tmp();
  const lockFile = path.join(dir, 'runner-lock.json');
  const siblingMac = {
    imageOS: 'macos15',
    imageVersion: '20260720.0353.1',
    tools: { CMake: { versions: ['3.31.6'], source: 'manifest' } },
    updatedAt: '2026-08-01T00:00:00.000Z',
  };
  const siblingWin = {
    imageOS: 'win25',
    imageVersion: '20261201.1.0',
    tools: { 'Node.js': { versions: ['22.10.0'], source: 'probe' } },
    updatedAt: '2026-08-02T00:00:00.000Z',
  };
  try {
    await writeLock(
      {
        schemaVersion: 2,
        runners: {
          'ubuntu-24.04': {
            imageOS: 'ubuntu24',
            imageVersion: '20260720.247.2',
            tools: { 'Node.js': { versions: ['18.0.0'], source: 'probe' } },
            updatedAt: '2026-08-01T00:00:00.000Z',
          },
          'macos-15': siblingMac,
          'windows-2025': siblingWin,
        },
        updatedAt: '2026-08-02T00:00:00.000Z',
      },
      lockFile,
    );

    const cap = captureIO();
    const code = await runGuard(
      { 'lock-file': lockFile, 'fail-on': 'major', json: true, summary: false },
      cap.io,
      { ImageOS: 'ubuntu24', ImageVersion: '20260720.247.2' },
    );
    assert.equal(code, EXIT_DRIFT);
    const j = jsonOf(cap.stdout);
    assert.equal(j.label, 'ubuntu-24.04');
    assert.equal(j.diffs.length, 1);
    assert.equal(j.diffs[0].tool, 'Node.js');
    assert.equal(j.diffs[0].severity, 'major');

    const after = await readLock(lockFile);
    assert.equal(after.schemaVersion, 2);
    assert.equal(after.runners['ubuntu-24.04'].tools['Node.js'].versions[0], process.versions.node);
    assert.deepEqual(after.runners['macos-15'], siblingMac, 'macos-15 sibling untouched');
    assert.deepEqual(after.runners['windows-2025'], siblingWin, 'windows-2025 sibling untouched');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('guard on a v2 lockfile supports --label and sameManifestFamily alias preservation', async () => {
  const dir = await tmp();
  const lockFile = path.join(dir, 'runner-lock.json');
  const body = await readFixture('xcode-27');
  const api = stubApi((url) => ({ status: 200, body: url.startsWith('https://api.github.com/') ? [] : body }));
  try {
    const ubuntuSibling = {
      imageOS: 'ubuntu24',
      imageVersion: '20260720.247.2',
      tools: { 'Node.js': { versions: ['22.0.0'], source: 'probe' } },
      updatedAt: '2026-08-01T00:00:00.000Z',
    };
    await writeLock(
      {
        schemaVersion: 2,
        runners: {
          'ubuntu-24.04': ubuntuSibling,
          'xcode-27-xlarge': {
            imageOS: 'macos27',
            imageVersion: '20261022.0305.3',
            tools: { Xcode: { versions: ['27.0', '27.1', '27.2'], source: 'manifest' } },
            updatedAt: '2026-10-22T00:00:00.000Z',
          },
        },
        updatedAt: '2026-10-22T00:00:00.000Z',
      },
      lockFile,
    );

    const cap = captureIO();
    const code = await runGuard(
      { 'lock-file': lockFile, json: true, summary: false },
      cap.io,
      { ImageOS: 'macos27', ImageVersion: '20261022.0305.3' },
    );
    assert.equal(code, EXIT_OK);
    const j = jsonOf(cap.stdout);
    assert.equal(j.label, 'xcode-27-xlarge');
    assert.equal(j.diffs[0].changed, false);

    const after = await readLock(lockFile);
    assert.deepEqual(Object.keys(after.runners).sort(), ['ubuntu-24.04', 'xcode-27-xlarge']);
    assert.deepEqual(after.runners['ubuntu-24.04'], ubuntuSibling);

    // Explicit --label selects the named runner directly.
    const cap2 = captureIO();
    const code2 = await runGuard(
      { 'lock-file': lockFile, label: 'ubuntu-24.04', tools: 'node', 'update-lock': false, json: true, summary: false },
      cap2.io,
      { ImageOS: 'macos27', ImageVersion: '20260720.247.2' },
    );
    assert.equal(code2, EXIT_OK);
    assert.equal(jsonOf(cap2.stdout).label, 'ubuntu-24.04');
  } finally {
    api.restore();
    await rm(dir, { recursive: true, force: true });
  }
});

test('guard adds a missing runner leg to an existing v2 lockfile without clobbering siblings', async () => {
  const dir = await tmp();
  const lockFile = path.join(dir, 'runner-lock.json');
  const existingMac = {
    imageOS: 'macos15',
    imageVersion: '20260720.0353.1',
    tools: { CMake: { versions: ['3.31.6'], source: 'manifest' } },
    updatedAt: '2026-08-01T00:00:00.000Z',
  };
  try {
    await writeLock(
      { schemaVersion: 2, runners: { 'macos-15': existingMac }, updatedAt: '2026-08-01T00:00:00.000Z' },
      lockFile,
    );
    const cap = captureIO();
    const code = await runGuard(
      { 'lock-file': lockFile, tools: 'node', summary: false },
      cap.io,
      { ImageOS: 'ubuntu24', ImageVersion: '20260720.247.2' },
    );
    assert.equal(code, EXIT_OK);
    assert.match(cap.stdout, /baseline recorded/);
    const after = await readLock(lockFile);
    assert.equal(after.schemaVersion, 2);
    assert.deepEqual(after.runners['macos-15'], existingMac);
    assert.equal(after.runners['ubuntu-24.04'].tools['Node.js'].versions[0], process.versions.node);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/* ----------------------------------------------------- macos-15 deadlines */

test('macos-15 deadline entries match actions/runner-images#15456', () => {
  const expectedLabels = ['macos-15', 'macos-15-intel', 'macos-15-arm64', 'macos-15-large', 'macos-15-xlarge'];
  const expectedBrownouts = [
    '2027-11-01',
    '2027-11-08',
    '2027-11-12',
    '2027-11-15',
    '2027-11-19',
    '2027-11-22',
    '2027-11-23',
    '2027-11-24',
  ];
  const now = new Date('2027-01-01T00:00:00Z');
  for (const label of expectedLabels) {
    const dl = deadlineFor(label);
    assert.ok(dl, `${label} in DEADLINES`);
    assert.equal(dl.deprecationStart, '2027-08-02');
    assert.equal(dl.fullyUnsupported, '2027-11-29');
    assert.deepEqual(dl.brownouts, expectedBrownouts);
    assert.equal(dl.source, 'https://github.com/actions/runner-images/issues/15456');
    assert.equal(dl.sourceRef, 'actions/runner-images#15456');
    assert.ok(dl.migrateTo.length >= 1);
    const status = retirementStatus(label, now);
    assert.equal(status.daysToUnsupported, 332);
    assert.equal(nextBrownout(label, now), '2027-11-01');
  }
  assert.equal(pathForLabel('macos-15-intel'), null);
  assert.equal(pathForLabel('macos-15-large'), null);
  assert.equal(pathForLabel('macos-15-xlarge'), null);
  assert.ok(pathForLabel('macos-15'));
  assert.ok(pathForLabel('macos-15-arm64'));
});

test('detect() handles CRLF composite action.yml with quoted using and comments', async () => {
  const { dir, workflows } = await makeRepo({
    workflows: {
      'ci.yml': 'jobs:\n  build:\n    runs-on: ubuntu-24.04\n    steps:\n      - uses: ./.github/actions/win-crlf\n',
    },
    actions: {
      '.github/actions/win-crlf/action.yml': [
        'name: crlf-composite',
        'inputs:',
        '  using:',
        '    description: not the runs key',
        'runs:',
        '  using: "composite"  # inline comment',
        '  steps:',
        '    - shell: bash',
        '      run: cmake --version',
      ].join('\r\n') + '\r\n',
    },
  });
  try {
    const d = await detect(workflows);
    assert.deepEqual(d.tools, ['CMake']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('guard on a v2 lockfile with unknown ImageOS and multi-runner workflow skips instead of guessing', async () => {
  const { dir, workflows } = await makeRepo({
    workflows: {
      'ci.yml': [
        'jobs:',
        '  build:',
        '    strategy:',
        '      matrix:',
        '        os: [ubuntu-24.04, macos-15]',
        '    runs-on: ${{ matrix.os }}',
        '    steps:',
        '      - run: node -v',
      ].join('\n'),
    },
  });
  const lockFile = path.join(dir, 'runner-lock.json');
  try {
    await writeLock(
      {
        schemaVersion: 2,
        runners: {
          'ubuntu-24.04': { imageOS: 'ubuntu24', imageVersion: '20260720.247.2', tools: { 'Node.js': { versions: ['20.0.0'], source: 'probe' } } },
          'macos-15': { imageOS: 'macos15', imageVersion: '20260720.0353.1', tools: { 'Node.js': { versions: ['20.0.0'], source: 'probe' } } },
        },
      },
      lockFile,
    );
    const cap = captureIO();
    const code = await runGuard(
      { 'lock-file': lockFile, workflows, summary: false },
      cap.io,
      { ImageOS: 'plan9', ImageVersion: '20260720.247.2' },
    );
    assert.equal(code, EXIT_OK);
    assert.match(cap.stdout, /Unknown runner label/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('init --all skips known deadline-only labels without a public manifest while still warning', async () => {
  const { dir, workflows } = await makeRepo({
    workflows: {
      'ci.yml': [
        'jobs:',
        '  build:',
        '    strategy:',
        '      matrix:',
        '        os: [ubuntu-24.04, macos-15-xlarge]',
        '    runs-on: ${{ matrix.os }}',
        '    steps:',
        '      - run: cmake --version',
      ].join('\n'),
    },
  });
  const lockFile = path.join(dir, 'runner-lock.json');
  try {
    const cap = captureIO();
    const code = await runInit(
      { all: true, workflows, 'lock-file': lockFile },
      cap.io,
      { loadManifest: matrixManifestLoader, now: new Date('2026-12-25T00:00:00Z') },
    );
    assert.equal(code, EXIT_OK, cap.stderr);
    assert.match(cap.stdout, /Skipped label\(s\) without a public manifest: macos-15-xlarge/);
    assert.match(cap.stdout, /Heads up: macos-15-xlarge is fully unsupported on 2027-11-29/);
    const lock = await readLock(lockFile);
    assert.deepEqual(Object.keys(lock.runners), ['ubuntu-24.04']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('main() parses init --all through real CLI argv', async () => {
  const { dir, workflows } = await makeRepo({
    workflows: {
      'ci.yml': 'jobs:\n  a:\n    runs-on: [self-hosted, linux]\n    steps:\n      - run: python x.py\n',
    },
  });
  const cap = captureIO();
  try {
    const code = await main(['init', '--all', '--workflows', workflows, '--lock-file', path.join(dir, 'lock.json')], cap.io);
    assert.equal(code, EXIT_OK);
    assert.match(cap.stdout, /Only self-hosted runners found/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
