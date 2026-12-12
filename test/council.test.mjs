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
  const out = spawnSync('node', [script, ...args], { encoding: 'utf8', cwd: root, env: { PATH: process.env.PATH, HOME: root, ...env } });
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
  const shots = evidence(root, 'baseline');
  const all = { layout: 7, clarity: 6, overall: 7 };
  for (const [round, replies] of [['0', { all }], ['0b', { all, 'judge-a': { layout: 5, clarity: 6, overall: 6 } }]]) {
    fs.writeFileSync(path.join(root, 'replies.json'), JSON.stringify(replies));
    const scored = run(root, ['score', council, round, shots, '--judges', JUDGES]);
    assert.equal(scored.code, 0, scored.stderr);
  }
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
  fs.writeFileSync(path.join(council, 'round-1', 'score', 'results', 'gemini', 'final.txt'), reply({ layout: 7.5, overall: 9 }));
  const tally = run(root, ['collect', council, '1', 'score'], {});
  assert.match(tally.stdout, /gpt: overall 9 \| layout 9 \| 0 findings/);
  assert.match(tally.stdout, /gemini: NO VERDICT \(score "layout" is not a whole number from 0 to 10\)/);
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

// A retry must count both original replies, even if its own vote goes the other way.
test('compare: retrying a missing judge preserves the majority and the blind assignments', () => {
  const { root, council } = setup();
  const kept = evidence(root, 'kept');
  const next = evidence(root, 'new');
  const compare = judges => run(root, ['compare', council, '1', kept, next, '--manual', '--judges', judges]);
  const collect = () => run(root, ['collect', council, '1', 'compare']);
  const dir = path.join(council, 'round-1', 'compare');
  const mapping = () => JSON.parse(fs.readFileSync(path.join(dir, 'mapping.json'), 'utf8'));
  function vote(judge, pick) {
    const side = mapping()[judge].A === pick ? 'A' : 'B';
    saveReply(dir, judge, { better: { layout: side, overall: side }, why: 'spacing', regressions: [] });
  }
  assert.equal(compare(JUDGES).code, 0);
  const original = mapping();
  vote('judge-a', 'kept');
  vote('judge-c', 'kept');
  collect();
  assert.equal(summaryOf(council, '1', 'compare').preferred, 'incomplete');
  assert.equal(compare('judge-b').code, 0);
  assert.deepEqual(mapping(), original);
  vote('judge-b', 'new');
  assert.equal(collect().code, 0);
  const summary = summaryOf(council, '1', 'compare');
  assert.deepEqual(summary.picks, { new: 1, kept: 2, same: 0 });
  assert.equal(summary.preferred, 'kept');
  fs.writeFileSync(path.join(next, 'shot.png'), 'changed');
  assert.notEqual(compare('judge-b').code, 0);
  assert.deepEqual(summaryOf(council, '1', 'compare'), summary);
});

function saveReply(dir, judge, doc) {
  fs.writeFileSync(path.join(dir, 'results', judge, 'final.txt'), '\x60\x60\x60json\n' + JSON.stringify(doc) + '\n\x60\x60\x60');
}

test('score: recollecting a broken reply cannot reuse a previously valid verdict', () => {
  const { root, council } = setup();
  const shots = evidence(root, 'evidence');
  for (const round of ['0', '1']) {
    const out = run(root, ['score', council, round, shots, '--judges', JUDGES]);
    assert.equal(out.code, 0, out.stderr);
  }
  const dir = path.join(council, 'round-1', 'score');
  saveReply(dir, 'judge-b', { scores: { layout: 15, overall: 7 } });
  run(root, ['collect', council, '1', 'score']);
  assert.ok(!fs.existsSync(path.join(dir, 'verdicts', 'judge-b.json')));
  for (const command of ['noise', 'diff']) {
    const out = run(root, [command, council, '0', '1']);
    assert.notEqual(out.code, 0);
    assert.match(out.stderr, /judge-b/);
  }
});

for (const [reason, altered] of [
  ['one judge skips layout', { 'judge-b': { clarity: 6, overall: 7 } }],
  ['every judge skips layout', { all: { clarity: 6, overall: 7 } }],
]) {
  test(`diff and noise cannot clear a regression when ${reason}`, () => {
    const { root, council } = setup();
    const all = { clarity: 6, layout: 8, overall: 7 };
    for (const [round, scores] of [['0', { all }], ['1', { all, ...altered }]]) {
      const shots = evidence(root, 'shots' + round, { 'scores.json': scores });
      run(root, ['score', council, round, shots, '--judges', JUDGES]);
    }
    for (const command of ['diff', 'noise']) {
      const out = run(root, [command, council, '0', '1']);
      assert.notEqual(out.code, 0);
      assert.match(out.stderr, /layout/);
    }
  });
}


test('trusted project judge uses its own model and effort, even with a shadowed global lane', () => {
  const { root, council } = setup();
  const config = path.join(root, 'project.json');
  const shots = evidence(root, 'shots');
  const score = round => run(root, ['score', council, round, shots, '--judges', 'project-review']);
  fs.writeFileSync(config, JSON.stringify({ trusted: true, model: 'project-model' }));
  const first = score('0');
  assert.equal(first.code, 0, first.stderr);
  const dispatch = path.join(council, 'round-0/score/results/project-review/dispatch.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(dispatch, 'utf8')), { model: 'project-model', effort: 'high', readOnly: true });
  fs.writeFileSync(config, JSON.stringify({ trusted: true, model: 'changed-model' }));
  assert.notEqual(score('0b').code, 0);
  assert.ok(!fs.existsSync(path.join(council, 'round-0b')));
});

test('untrusted project lanes cannot fall back to global judges', () => {
  const { root, council } = setup();
  fs.writeFileSync(path.join(root, 'project.json'), JSON.stringify({ model: 'project-model', trusted: false }));
  const out = run(root, ['score', council, '1', evidence(root, 'shots'), '--judges', 'project-review']);
  assert.notEqual(out.code, 0);
  assert.match(out.stderr, /not trusted/);
  assert.ok(!fs.existsSync(path.join(council, 'round-1')));
});

test('noise rejects changed evidence even with identical scores', () => {
  const { root, council } = setup();
  for (const round of ['0', '0b']) {
    const shots = evidence(root, round, { 'shot.png': round });
    const out = run(root, ['score', council, round, shots, '--judges', 'judge-a']);
    assert.equal(out.code, 0, out.stderr);
  }
  const out = run(root, ['noise', council, '0', '0b']);
  assert.notEqual(out.code, 0);
  assert.match(out.stderr, /identical evidence/);
});

test('a blind vote must match both scored captures', () => {
  const { root, council } = setup();
  const a = evidence(root, 'a');
  const b = evidence(root, 'b', { 'better.txt': 'yes' });
  const c = evidence(root, 'c', { 'shot.png': 'unrelated' });
  for (const [round, shots] of [['0', a], ['1', b]]) {
    const out = run(root, ['score', council, round, shots, '--judges', 'judge-a']);
    assert.equal(out.code, 0, out.stderr);
  }
  const compare = (kept, next) => run(root, ['compare', council, '1', kept, next, '--judges', 'judge-a']);
  assert.notEqual(compare(a, c).code, 0);
  assert.notEqual(compare(c, b).code, 0);
  const other = run(root, ['score', council, '2', c, '--judges', 'judge-a']);
  assert.equal(other.code, 0, other.stderr);
  assert.equal(compare(c, b).code, 0);
  assert.equal(run(root, ['diff', council, '2', '1', '--noise', '1']).code, 0);
  const diff = run(root, ['diff', council, '0', '1', '--noise', '1']);
  assert.notEqual(diff.code, 0);
  assert.match(diff.stderr, /scored evidence/);
});

test('manual review with a frozen rubric cannot accept a missing key or a malformed findings list', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, 'review', evidence(root, 'shots'), '--manual', '--judges', 'a,b', '--criteria', 'clarity,layout']);
  assert.equal(out.code, 0, out.stderr);
  const dir = path.join(council, 'round-review', 'score');
  saveReply(dir, 'a', { scores: { clarity: 9, overall: 9 } });
  saveReply(dir, 'b', { scores: { clarity: 9, layout: 9, overall: 9 }, findings: 'none' });
  assert.equal(run(root, ['collect', council, 'review', 'score']).code, 0);
  const summary = summaryOf(council, 'review', 'score');
  assert.equal(summary.complete, false);
  assert.deepEqual(Object.keys(summary.noVerdict).sort(), ['a', 'b']);
});

test('a complete reply from a judge that edited files is disqualified', () => {
  const { root, council } = setup();
  const out = run(root, ['score', council, '0', evidence(root, 'shots'), '--judges', 'judge-a']);
  assert.equal(out.code, 0, out.stderr);
  const result = path.join(council, 'round-0/score/results/judge-a/result.json');
  fs.writeFileSync(result, JSON.stringify({ status: 'completed', readOnlyViolation: true }));
  const collected = run(root, ['collect', council, '0', 'score']);
  assert.equal(collected.code, 0, collected.stderr);
  assert.match(summaryOf(council, '0', 'score').noVerdict['judge-a'], /edited files/);
});

test('a changed scoring brief requires a new baseline', () => {
  const { root, council } = setup();
  const shots = evidence(root, 'shots');
  const score = round => run(root, ['score', council, round, shots, '--judges', 'judge-a']);
  assert.equal(score('0').code, 0);
  fs.appendFileSync(path.join(council, 'brief.md'), 'Change how layout is scored.');
  const repeated = score('0b');
  assert.notEqual(repeated.code, 0);
  assert.match(repeated.stderr, /brief changed/i);
  assert.ok(!fs.existsSync(path.join(council, 'round-0b')));
});

test('files the operating system adds to an evidence folder are not evidence', () => {
  const { root, council } = setup();
  const kept = evidence(root, 'kept');
  const next = evidence(root, 'next', { 'better.txt': 'yes' });
  for (const [round, shots] of [['0', kept], ['1', next]]) {
    const out = run(root, ['score', council, round, shots, '--judges', 'judge-a']);
    assert.equal(out.code, 0, out.stderr);
  }
  fs.writeFileSync(path.join(kept, '.DS_Store'), 'written by Finder after the capture was scored');
  const out = run(root, ['compare', council, '1', kept, next, '--judges', 'judge-a']);
  assert.equal(out.code, 0, out.stderr);
  const work = path.join(council, 'round-1', 'compare', 'work', 'judge-a');
  for (const side of ['A', 'B']) assert.deepEqual(fs.readdirSync(path.join(work, side)).filter(name => name.startsWith('.')), []);
  assert.equal(run(root, ['diff', council, '0', '1', '--noise', '1']).code, 0);
});

test('criteria can still be named on a retry until a scoring pass has set them', () => {
  const { root, council } = setup();
  const shots = evidence(root, 'shots', { 'failed.txt': 'judge-b' });
  const first = run(root, ['score', council, '0', shots, '--judges', JUDGES]);
  assert.equal(first.code, 0, first.stderr);
  const retry = run(root, ['score', council, '0', shots, '--judges', 'judge-b', '--criteria', 'layout']);
  assert.equal(retry.code, 0, retry.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(council, 'council.json'), 'utf8')).criteria, ['layout']);
  const changed = run(root, ['score', council, '0', shots, '--judges', 'judge-b', '--criteria', 'clarity']);
  assert.notEqual(changed.code, 0);
  assert.match(changed.stderr, /criteria changed/);
});
