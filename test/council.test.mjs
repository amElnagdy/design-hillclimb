// Drives council.mjs end to end against a fake delegate relay (test/fixtures/skills).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '..', 'skills', 'design-hillclimb', 'scripts', 'council.mjs');
const fixtures = path.join(here, 'fixtures', 'skills');
const JUDGES = 'judge-a,judge-b,judge-c';

/** A council directory with both briefs, and an empty home so only the fixtures are found. */
function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'council-test-'));
  const council = path.join(root, 'council');
  fs.mkdirSync(council);
  fs.writeFileSync(path.join(council, 'brief.md'), '# Pricing page design review\n\nScore it. Reply with "scores".\n');
  fs.writeFileSync(path.join(council, 'compare-brief.md'), '# Pricing page: which version is better?\n');
  return { root, council };
}

function evidence(root, name, files = {}) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'shot.png'), 'png');
  for (const [file, value] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), typeof value === 'string' ? value : JSON.stringify(value));
  return dir;
}

function run(root, args, env = { DELEGATE_SKILLS_DIR: fixtures }) {
  const out = spawnSync('node', [script, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, ...env } });
  return { code: out.status, stdout: out.stdout, stderr: out.stderr };
}

const summaryOf = (council, round, mode) => JSON.parse(fs.readFileSync(path.join(council, `round-${round}`, mode, 'summary.json'), 'utf8'));

test('judges: lists every lane and says which cannot judge', () => {
  const { root } = setup();
  const out = run(root, ['judges']);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /judge-a: fake model-a effort=high\n/);
  assert.match(out.stdout, /writer: writeonly \(cannot judge: writeonly-delegate has no read-only mode/);
});

test('judges: without delegate-skills it says so and points at --manual', () => {
  const { root } = setup();
  const out = run(root, ['judges'], {});
  assert.equal(out.code, 3);
  assert.match(out.stderr, /delegate-skills is not installed.*--manual/);
});

test('score: each judge is tallied from its own reply, with its verdict sentence', () => {
  const { root, council } = setup();
  const scores = { 'judge-a': { layout: 6, clarity: 5, overall: 6 }, all: { layout: 8, clarity: 7, overall: 8 } };
  const out = run(root, ['score', council, '1', evidence(root, 'e1', { 'scores.json': scores }), '--judges', JUDGES]);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /judge-a: overall 6 \| layout 6, clarity 5 \| 1 findings \(1 high\)/);
  assert.match(out.stdout, /"judge-b thinks it is fine"/);
  const summary = summaryOf(council, '1', 'score');
  assert.deepEqual(summary.criteria, ['clarity', 'layout']);
  assert.equal(summary.judges['judge-c'].scores.overall, 8);
  assert.ok(fs.existsSync(path.join(council, 'round-1', 'score', 'work', 'judge-b', 'BRIEF.md')));
});

test('score: a judge that returns nothing has no verdict and no score', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, '1', evidence(root, 'e1', { 'silent.txt': 'judge-b' }), '--judges', JUDGES]);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /judge-b: NO VERDICT \(no reply\)/);
  assert.equal(summaryOf(council, '1', 'score').judges['judge-b'], undefined);
});

test('score: a lane with no read-only mode is refused before anything runs', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, '1', evidence(root, 'e1'), '--judges', 'judge-a,writer']);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /"writer" cannot judge: writeonly-delegate has no read-only mode/);
  assert.ok(!fs.existsSync(path.join(council, 'round-1')));
});

test('score: a brief with an unfilled placeholder is refused', () => {
  const { root, council } = setup();
  fs.writeFileSync(path.join(council, 'brief.md'), '# Review of <product>\n\nUse `<button>` and <a href="x">links</a> freely.\n');
  const out = run(root, ['score', council, '1', evidence(root, 'e1'), '--judges', JUDGES]);
  assert.equal(out.code, 1);
  assert.match(out.stderr, /unfilled template placeholder: <product>/);
});

test('noise: reports the furthest any score moved between two runs', () => {
  const { root, council } = setup();
  run(root, ['score', council, '0', evidence(root, 'e0', { 'scores.json': { all: { layout: 7, clarity: 6, overall: 7 } } }), '--judges', JUDGES]);
  run(root, ['score', council, '0b', evidence(root, 'e0b', { 'scores.json': { 'judge-a': { layout: 5, clarity: 6, overall: 6 }, all: { layout: 7, clarity: 6, overall: 7 } } }), '--judges', JUDGES]);
  const out = run(root, ['noise', council, '0', '0b']);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /judge-a: layout 7 to 5, overall 7 to 6/);
  assert.match(out.stdout, /judge-b: no score moved/);
  assert.match(out.stdout, /noise: 2 \(.*overall moved at most 1\)/);
});

test('diff: shows each judge\'s change and names scores that fell by more than the noise', () => {
  const { root, council } = setup();
  run(root, ['score', council, '1', evidence(root, 'e1', { 'scores.json': { all: { layout: 7, clarity: 6, overall: 7 } } }), '--judges', JUDGES]);
  run(root, ['score', council, '2', evidence(root, 'e2', { 'scores.json': { 'judge-a': { layout: 5, clarity: 8, overall: 8 }, all: { layout: 6, clarity: 8, overall: 8 } } }), '--judges', JUDGES]);
  const out = run(root, ['diff', council, '1', '2', '--noise', '1']);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /judge-a: overall 7 to 8 \(\+1\) \| layout -2, clarity \+2/);
  assert.match(out.stdout, /fell by more than the noise \(1\): judge-a layout -2\n/);
});

test('compare: judges see unlabelled folders and the tally maps their picks back', () => {
  const { root, council } = setup();
  const kept = evidence(root, 'kept');
  const next = evidence(root, 'next', { 'better.txt': 'yes' });
  const out = run(root, ['compare', council, '2', kept, next, '--judges', JUDGES]);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /blind pick: new \(new 3, kept 0, same 0, of 3 judges\)/);
  const work = path.join(council, 'round-2', 'compare', 'work', 'judge-a');
  assert.deepEqual(fs.readdirSync(work).filter(name => !name.startsWith('.')).sort(), ['A', 'B', 'BRIEF.md']);
  const summary = summaryOf(council, '2', 'compare');
  assert.equal(summary.judges['judge-b'].better.layout, 'new');
  assert.equal(summary.regressionsInNew.length, 0);
});

test('compare: a regression named in the new capture is listed for checking', () => {
  const { root, council } = setup();
  const kept = evidence(root, 'kept', { 'better.txt': 'yes' });
  const next = evidence(root, 'next');
  const out = run(root, ['compare', council, '2', kept, next, '--judges', JUDGES]);
  assert.match(out.stdout, /blind pick: kept/);
  assert.match(out.stdout, /check: judge-a says new is worse at shot\.png: clipped label/);
});

test('manual: prepares a folder per judge, then collect tallies the replies brought back', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, '1', evidence(root, 'e1'), '--judges', 'gpt,gemini', '--manual'], {});
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /gpt: give it .*work\/gpt/);
  const reply = scores => `Here.\n\n\`\`\`json\n${JSON.stringify({ verdict: 'ok', scores, findings: [] })}\n\`\`\`\n`;
  fs.writeFileSync(path.join(council, 'round-1', 'score', 'results', 'gpt', 'final.txt'), reply({ layout: 9, overall: 9 }));
  fs.writeFileSync(path.join(council, 'round-1', 'score', 'results', 'gemini', 'final.txt'), reply({ layout: 11, overall: 9 }));
  const tally = run(root, ['collect', council, '1', 'score'], {});
  assert.match(tally.stdout, /gpt: overall 9 \| layout 9 \| 0 findings/);
  assert.match(tally.stdout, /gemini: NO VERDICT \(score "layout" is not a number from 0 to 10\)/);
});

test('score: a judge that failed is reported with the reason its relay gave', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, '1', evidence(root, 'e1', { 'failed.txt': 'judge-b' }), '--judges', JUDGES]);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /judge-b: NO VERDICT \(the judge did not finish \(status "failed"\): error: Individual quota reached/);
  assert.deepEqual(Object.keys(summaryOf(council, '1', 'score').judges), ['judge-a', 'judge-c']);
});

test('score: a whole reply counts even when its relay reports the run as failed', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, '1', evidence(root, 'e1', { 'cut.txt': 'judge-b:end' }), '--judges', JUDGES]);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /judge-b: overall 7 \| layout 7 \| 1 findings \(1 high\) \(its relay reported "failed" after the reply was whole\)/);
  assert.equal(summaryOf(council, '1', 'score').judges['judge-b'].scores.overall, 7);
});

test('score: a reply cut off inside its verdict has no verdict', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, '1', evidence(root, 'e1', { 'cut.txt': 'judge-b:middle' }), '--judges', JUDGES]);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /judge-b: NO VERDICT \(the judge did not finish \(status "failed"\): error: stream disconnected before completion/);
  assert.equal(summaryOf(council, '1', 'score').judges['judge-b'], undefined);
});

test('score: severities the brief does not define are called out', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, '1', evidence(root, 'e1', { 'severity.txt': 'critical' }), '--judges', JUDGES]);
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /warning: judge-a marked findings "critical" instead of high, medium or low/);
});
