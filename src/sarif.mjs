/**
 * Zero-dependency SARIF 2.1.0 output for GitHub Code Scanning.
 *
 * Maps every runner-drift lane (tool drift, runner retirement, floating-label
 * migration, Node 20 action runtime removal, and self-hosted agent deprecation)
 * to stable rule IDs with repo-relative POSIX URIs and deterministic
 * `partialFingerprints`.
 */

import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DriftError } from './http.mjs';
import { migrationFails } from './labels.mjs';
import { DEFAULT_LOCK_FILE } from './lock.mjs';
import {
  actionAnnotationDetail,
  annotationPath,
  driftMessage,
  dueSites,
  migrationMessage,
  retirementMessage,
  runnerGroupDetail,
} from './report.mjs';
import { REF_STATUS } from './runtimes.mjs';
import { RUNNER_STATUS, SURVEY_STATUS, statusFails } from './runners.mjs';

export const SARIF_VERSION = '2.1.0';
export const SARIF_SCHEMA = 'https://json.schemastore.org/sarif-2.1.0.json';
const TOOL_URI = 'https://github.com/Booyaka101/runner-drift';

export const RULE_IDS = {
  TOOL_DRIFT_MAJOR: 'RD/tool-drift-major',
  TOOL_DRIFT_MINOR: 'RD/tool-drift-minor',
  TOOL_DRIFT_PATCH: 'RD/tool-drift-patch',
  RUNNER_RETIREMENT: 'RD/runner-retirement',
  RUNNER_MIGRATION: 'RD/runner-migration',
  ACTION_NODE20_REMOVED: 'RD/action-node20-removed',
  SELF_HOSTED_DEPRECATION: 'RD/self-hosted-deprecation',
};

export const SARIF_RULES = [
  {
    id: RULE_IDS.TOOL_DRIFT_MAJOR,
    name: 'ToolDriftMajor',
    shortDescription: { text: 'Major runner-image tool version drift detected' },
    fullDescription: {
      text: 'A preinstalled tool on the GitHub-hosted runner changed major version or was added/removed relative to the committed runner-lock.json baseline.',
    },
    helpUri: `${TOOL_URI}#capabilities`,
    defaultConfiguration: { level: 'error' },
    properties: { tags: ['ci', 'github-actions', 'runner-drift'] },
  },
  {
    id: RULE_IDS.TOOL_DRIFT_MINOR,
    name: 'ToolDriftMinor',
    shortDescription: { text: 'Minor runner-image tool version drift detected' },
    fullDescription: {
      text: 'A preinstalled tool on the GitHub-hosted runner changed minor version relative to the committed runner-lock.json baseline.',
    },
    helpUri: `${TOOL_URI}#capabilities`,
    defaultConfiguration: { level: 'warning' },
    properties: { tags: ['ci', 'github-actions', 'runner-drift'] },
  },
  {
    id: RULE_IDS.TOOL_DRIFT_PATCH,
    name: 'ToolDriftPatch',
    shortDescription: { text: 'Patch runner-image tool version drift detected' },
    fullDescription: {
      text: 'A preinstalled tool on the GitHub-hosted runner changed patch version relative to the committed runner-lock.json baseline.',
    },
    helpUri: `${TOOL_URI}#capabilities`,
    defaultConfiguration: { level: 'note' },
    properties: { tags: ['ci', 'github-actions', 'runner-drift'] },
  },
  {
    id: RULE_IDS.RUNNER_RETIREMENT,
    name: 'RunnerRetirement',
    shortDescription: { text: 'Pinned GitHub-hosted runner image is deprecating or retiring' },
    fullDescription: {
      text: 'A workflow pins a GitHub-hosted runner image label with an announced brownout or retirement deadline.',
    },
    helpUri: `${TOOL_URI}#capabilities`,
    defaultConfiguration: { level: 'error' },
    properties: { tags: ['ci', 'github-actions', 'deprecation'] },
  },
  {
    id: RULE_IDS.RUNNER_MIGRATION,
    name: 'RunnerMigration',
    shortDescription: { text: 'Floating GitHub-hosted runner label has an active or upcoming migration' },
    fullDescription: {
      text: 'A workflow uses a floating runner label whose underlying OS image is scheduled to change or is mid-rollout.',
    },
    helpUri: `${TOOL_URI}#capabilities`,
    defaultConfiguration: { level: 'warning' },
    properties: { tags: ['ci', 'github-actions', 'migration'] },
  },
  {
    id: RULE_IDS.ACTION_NODE20_REMOVED,
    name: 'ActionNode20Removed',
    shortDescription: { text: 'Action depends on a Node runtime scheduled for removal' },
    fullDescription: {
      text: 'A workflow or composite action references an action whose runs.using targets Node 20 or older, which GitHub removes from hosted runners.',
    },
    helpUri: `${TOOL_URI}#capabilities`,
    defaultConfiguration: { level: 'error' },
    properties: { tags: ['ci', 'github-actions', 'node20'] },
  },
  {
    id: RULE_IDS.SELF_HOSTED_DEPRECATION,
    name: 'SelfHostedDeprecation',
    shortDescription: { text: 'Self-hosted runner agent version is approaching or past end of support' },
    fullDescription: {
      text: 'One or more self-hosted actions/runner agents are due to lose runtime or registration support under GitHub minimum-version enforcement.',
    },
    helpUri: `${TOOL_URI}#capabilities`,
    defaultConfiguration: { level: 'error' },
    properties: { tags: ['ci', 'github-actions', 'self-hosted'] },
  },
];

const RULE_INDEX = new Map(SARIF_RULES.map((rule, i) => [rule.id, i]));

/** Repo-relative POSIX URI suitable for GitHub Code Scanning `artifactLocation.uri`. */
export function sarifUri(file, env = process.env) {
  const normalised = annotationPath(file || DEFAULT_LOCK_FILE, env).replace(/^(?:\.\/)+/, '');
  return normalised || DEFAULT_LOCK_FILE;
}

function positiveInt(value) {
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function fingerprint(parts) {
  return createHash('sha256').update(parts.map((p) => String(p ?? '')).join('\0')).digest('hex').slice(0, 32);
}

function makeResult({ ruleId, level, text, uri, startLine = 1, startColumn = 1, key = [] }) {
  const line = positiveInt(startLine);
  const col = positiveInt(startColumn);
  return {
    ruleId,
    ruleIndex: RULE_INDEX.get(ruleId),
    level,
    message: { text },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri },
          region: { startLine: line, startColumn: col },
        },
      },
    ],
    partialFingerprints: {
      primaryLocationLineHash: fingerprint([ruleId, uri, line, col, ...key]),
    },
  };
}

function driftRule(severity) {
  if (severity === 'major') return { ruleId: RULE_IDS.TOOL_DRIFT_MAJOR, level: 'error' };
  if (severity === 'minor') return { ruleId: RULE_IDS.TOOL_DRIFT_MINOR, level: 'warning' };
  return { ruleId: RULE_IDS.TOOL_DRIFT_PATCH, level: 'note' };
}

/**
 * Build a SARIF 2.1.0 log object from any combination of runner-drift lane results.
 * Clean runs emit all registered rules and `results: []`.
 */
export function buildSarif({
  toolVersion = '1.6.0',
  drift = null,
  retirement = null,
  migration = null,
  actions = null,
  runners = null,
  lockFile = DEFAULT_LOCK_FILE,
  env = process.env,
} = {}) {
  const results = [];

  if (drift?.diffs?.length) {
    const uri = sarifUri(drift.lockFile ?? lockFile, env);
    for (const d of drift.diffs) {
      if (!d.changed) continue;
      const { ruleId, level } = driftRule(d.severity);
      results.push(
        makeResult({
          ruleId,
          level,
          text: driftMessage(d, drift.attribution ?? {}, drift.label ?? ''),
          uri,
          startLine: 1,
          startColumn: 1,
          key: [drift.label ?? '', d.tool],
        }),
      );
    }
  }

  const retirementList = Array.isArray(retirement) ? retirement : (retirement?.findings ?? []);
  for (const f of retirementList) {
    const uri = sarifUri(f.file ?? lockFile, env);
    const level = f.status.retired || f.trigger === 'retirement' ? 'error' : 'warning';
    results.push(
      makeResult({
        ruleId: RULE_IDS.RUNNER_RETIREMENT,
        level,
        text: retirementMessage(f.status),
        uri,
        startLine: f.line,
        startColumn: f.col,
        key: [f.status.label],
      }),
    );
  }

  const migrationSurveys = Array.isArray(migration) ? migration : (migration?.surveys ?? []);
  const migrationDays = migration?.days;
  for (const s of migrationSurveys) {
    const active = migrationDays !== undefined ? migrationFails(s, migrationDays) || s.anomaly : !s.done;
    if (!active) continue;
    const level = s.anomaly ? 'error' : 'warning';
    const text = `${migrationMessage(s)} See ${s.source}`;
    const sites = s.sites?.length ? s.sites : [{ file: lockFile, line: 1, col: 1 }];
    for (const site of sites) {
      results.push(
        makeResult({
          ruleId: RULE_IDS.RUNNER_MIGRATION,
          level,
          text,
          uri: sarifUri(site.file ?? lockFile, env),
          startLine: site.line,
          startColumn: site.col,
          key: [s.label, s.from, s.to],
        }),
      );
    }
  }

  if (actions?.references?.length) {
    for (const ref of actions.references) {
      if (ref.status !== REF_STATUS.FAIL) continue;
      const { message } = actionAnnotationDetail(ref, actions);
      const sites = ref.where?.length ? ref.where : [{ file: lockFile, line: 1, col: 1 }];
      for (const site of sites) {
        results.push(
          makeResult({
            ruleId: RULE_IDS.ACTION_NODE20_REMOVED,
            level: 'error',
            text: message,
            uri: sarifUri(site.file ?? lockFile, env),
            startLine: site.line,
            startColumn: site.col,
            key: [ref.ref],
          }),
        );
      }
    }
  }

  if (runners?.status === SURVEY_STATUS.OK) {
    for (const g of runners.groups ?? []) {
      const actionable =
        g.status === RUNNER_STATUS.EXPIRED ||
        g.status === RUNNER_STATUS.RUNTIME_DUE ||
        g.status === RUNNER_STATUS.REGISTRATION_DUE;
      if (!actionable) continue;
      const level =
        g.status === RUNNER_STATUS.EXPIRED || statusFails(g.status, { failOn: runners.failOn })
          ? 'error'
          : 'warning';
      const sites = dueSites(g);
      if (sites.length) {
        const detail = runnerGroupDetail(g, { windowDays: runners.windowDays, sites: false }).join('; ');
        for (const site of sites) {
          results.push(
            makeResult({
              ruleId: RULE_IDS.SELF_HOSTED_DEPRECATION,
              level,
              text: `${g.count} self-hosted runner(s) on ${g.version} serve this job (${site.runners.join(', ')}): ${detail}.`,
              uri: sarifUri(site.file ?? lockFile, env),
              startLine: site.line,
              startColumn: site.col,
              key: [g.version ?? 'unknown', site.labels.join(',')],
            }),
          );
        }
      } else {
        const detail = runnerGroupDetail(g, { windowDays: runners.windowDays }).join('; ');
        results.push(
          makeResult({
            ruleId: RULE_IDS.SELF_HOSTED_DEPRECATION,
            level,
            text: `${g.count} self-hosted runner(s) on ${g.version ?? '(no version)'} (${g.names.join(', ')}): ${detail}.`,
            uri: sarifUri(lockFile, env),
            startLine: 1,
            startColumn: 1,
            key: [g.version ?? 'unknown', runners.scope?.name ?? ''],
          }),
        );
      }
    }
  }

  return {
    $schema: SARIF_SCHEMA,
    version: SARIF_VERSION,
    runs: [
      {
        tool: {
          driver: {
            name: 'runner-drift',
            version: String(toolVersion),
            informationUri: TOOL_URI,
            rules: SARIF_RULES,
          },
        },
        results,
      },
    ],
  };
}

/** Write a SARIF 2.1.0 log to disk, creating parent directories if needed. */
export async function writeSarif(sarif, file) {
  try {
    const dir = path.dirname(path.resolve(file));
    await mkdir(dir, { recursive: true });
    await writeFile(file, `${JSON.stringify(sarif, null, 2)}\n`, 'utf8');
  } catch (err) {
    throw new DriftError(`Cannot write SARIF file ${file}: ${err.message}`, {
      code: 'SARIF_WRITE',
      hint: 'Check the path is writable.',
    });
  }
  return sarif;
}
