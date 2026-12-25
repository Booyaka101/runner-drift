/**
 * runner-lock.json — the baseline a later `guard` run diffs against.
 *
 * Schema v1 (single runner, backwards-compatible):
 * {
 *   "schemaVersion": 1,
 *   "label": "ubuntu-22.04",
 *   "imageOS": "ubuntu22",
 *   "imageVersion": "20260720.234.2",
 *   "tools": { "Python": { "versions": ["3.10.12"], "source": "probe" } },
 *   "updatedAt": "2026-08-05T09:41:12.000Z"
 * }
 *
 * Schema v2 (multi-runner matrix):
 * {
 *   "schemaVersion": 2,
 *   "runners": {
 *     "ubuntu-24.04": {
 *       "imageOS": "ubuntu24",
 *       "imageVersion": "20260907.300.1",
 *       "tools": { "CMake": { "versions": ["3.31.6"], "source": "manifest" } },
 *       "updatedAt": "2026-12-25T00:00:00.000Z"
 *     }
 *   },
 *   "updatedAt": "2026-12-25T00:00:00.000Z"
 * }
 */

import { readFile, writeFile } from 'node:fs/promises';
import { DriftError } from './http.mjs';
import { sameManifestFamily } from './labels.mjs';
import { lookup } from './tables.mjs';

export const LEGACY_SCHEMA_VERSION = 1;
export const SCHEMA_VERSION = 2;
const SUPPORTED_SCHEMA_VERSIONS = new Set([LEGACY_SCHEMA_VERSION, SCHEMA_VERSION]);
export const DEFAULT_LOCK_FILE = 'runner-lock.json';

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** True when a lock object uses the multi-runner v2 shape. */
export function isMatrixLock(lock) {
  if (!isPlainObject(lock)) return false;
  return lock.schemaVersion === SCHEMA_VERSION || isPlainObject(lock.runners);
}

export function emptyLock({ label = null, imageOS = null, imageVersion = null } = {}) {
  return {
    schemaVersion: LEGACY_SCHEMA_VERSION,
    label,
    imageOS,
    imageVersion,
    tools: {},
    updatedAt: null,
  };
}

export function emptyMatrixLock() {
  return {
    schemaVersion: SCHEMA_VERSION,
    runners: {},
    updatedAt: null,
  };
}

function normaliseEntry(entry, fallbackUpdatedAt) {
  return {
    imageOS: entry?.imageOS ?? null,
    imageVersion: entry?.imageVersion ?? null,
    tools: entry?.tools ?? {},
    updatedAt: entry?.updatedAt ?? fallbackUpdatedAt,
  };
}

/**
 * Resolve one runner's locked entry from either a v1 or v2 lockfile.
 *
 * When `label` is omitted on a v1 lock, returns the single entry directly so
 * cross-label migrations (`ubuntu-24.04` -> `ubuntu-26.04`) still diff against
 * the committed baseline. On a v2 lock, matches exact label first and falls
 * back to `sameManifestFamily` (e.g. `xcode-27` matching `xcode-27-xlarge`).
 */
export function getRunnerEntry(lock, label = null) {
  if (!isPlainObject(lock)) return null;
  if (!isMatrixLock(lock)) {
    const entry = {
      label: lock.label ?? null,
      imageOS: lock.imageOS ?? null,
      imageVersion: lock.imageVersion ?? null,
      tools: lock.tools ?? {},
      updatedAt: lock.updatedAt ?? null,
    };
    if (!label) return entry;
    if (!entry.label || entry.label === label || sameManifestFamily(label, entry.label)) {
      return entry;
    }
    return null;
  }

  if (!label) return null;
  const runners = lock.runners ?? {};
  const exact = lookup(runners, label);
  if (isPlainObject(exact)) {
    return { label, ...normaliseEntry(exact, lock.updatedAt ?? null) };
  }
  const familyKey = Object.keys(runners).find((k) => sameManifestFamily(label, k));
  if (familyKey && isPlainObject(runners[familyKey])) {
    return { label: familyKey, ...normaliseEntry(runners[familyKey], lock.updatedAt ?? null) };
  }
  return null;
}

function toPlainMap(entries) {
  const out = {};
  for (const [k, v] of entries) {
    Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true });
  }
  return out;
}

/**
 * Return a new lock with `label` updated to `entry`, preserving the schema
 * version and leaving every sibling runner in a v2 lockfile untouched.
 */
export function setRunnerEntry(lock, label, entry) {
  const now = entry?.updatedAt ?? new Date().toISOString();
  const next = normaliseEntry(entry, now);
  if (isMatrixLock(lock)) {
    const runners = toPlainMap(Object.entries(lock.runners ?? {}));
    Object.defineProperty(runners, label, { value: next, enumerable: true, writable: true, configurable: true });
    return {
      schemaVersion: SCHEMA_VERSION,
      runners,
      updatedAt: now,
    };
  }
  return {
    schemaVersion: LEGACY_SCHEMA_VERSION,
    label,
    ...next,
  };
}

/** @returns {Promise<object|null>} null when the file does not exist. */
export async function readLock(file = DEFAULT_LOCK_FILE) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw new DriftError(`Cannot read lock file ${file}: ${err.message}`, { code: 'LOCK_READ' });
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch (err) {
    throw new DriftError(`Lock file ${file} is not valid JSON: ${err.message}`, {
      code: 'LOCK_PARSE',
      hint: `Delete ${file} and re-run to record a fresh baseline.`,
    });
  }
  if (!isPlainObject(json)) {
    throw new DriftError(`Lock file ${file} is not a JSON object.`, { code: 'LOCK_SHAPE' });
  }
  if (!SUPPORTED_SCHEMA_VERSIONS.has(json.schemaVersion)) {
    throw new DriftError(
      `Lock file ${file} has schemaVersion ${json.schemaVersion ?? '(missing)'}, expected ${LEGACY_SCHEMA_VERSION} or ${SCHEMA_VERSION}.`,
      { code: 'LOCK_VERSION', hint: `Delete ${file} and re-run to record a fresh baseline.` },
    );
  }
  if (json.schemaVersion === SCHEMA_VERSION) {
    if (!isPlainObject(json.runners)) {
      throw new DriftError(`Lock file ${file} (schemaVersion ${SCHEMA_VERSION}) is missing a runners object.`, {
        code: 'LOCK_SHAPE',
        hint: `Delete ${file} and re-run to record a fresh baseline.`,
      });
    }
    for (const [label, entry] of Object.entries(json.runners)) {
      if (!isPlainObject(entry)) {
        throw new DriftError(`Lock file ${file} runner "${label}" is not a JSON object.`, {
          code: 'LOCK_SHAPE',
        });
      }
      entry.tools ??= {};
    }
    return json;
  }
  json.tools ??= {};
  return json;
}

/** The lock file's on-disk shape, built without writing it. */
export function lockPayload(lock) {
  const now = lock?.updatedAt ?? new Date().toISOString();
  if (isMatrixLock(lock)) {
    const runners = toPlainMap(
      Object.entries(lock.runners ?? {}).map(([label, entry]) => [label, normaliseEntry(entry, now)]),
    );
    return {
      schemaVersion: SCHEMA_VERSION,
      runners,
      updatedAt: now,
    };
  }
  return {
    schemaVersion: LEGACY_SCHEMA_VERSION,
    label: lock.label ?? null,
    imageOS: lock.imageOS ?? null,
    imageVersion: lock.imageVersion ?? null,
    tools: lock.tools ?? {},
    updatedAt: now,
  };
}

export async function writeLock(lock, file = DEFAULT_LOCK_FILE) {
  const out = lockPayload(lock);
  try {
    await writeFile(file, `${JSON.stringify(out, null, 2)}\n`, 'utf8');
  } catch (err) {
    throw new DriftError(`Cannot write lock file ${file}: ${err.message}`, {
      code: 'LOCK_WRITE',
      hint: 'Check the path exists and the process can write to it.',
    });
  }
  return out;
}

/** Build a `tools` map from resolved observations. */
export function toolsEntry(versions, source, extra = {}) {
  return { versions: [...versions], source, ...extra };
}

/** `{Tool: {versions, source}}` -> `{Tool: versions[]}`, keyed without a prototype. */
export function toVersionMap(tools) {
  const out = Object.create(null);
  for (const [k, v] of Object.entries(tools ?? {})) {
    out[k] = Array.isArray(v) ? v : (v?.versions ?? []);
  }
  return out;
}
