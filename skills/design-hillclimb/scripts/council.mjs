#!/usr/bin/env node
// council.mjs: run and tally the design-hillclimb council.
//
//   judges                                                         list the judges this machine can reach
//   score   <council-dir> <round> <evidence-dir> --judges a,b,c    each judge scores one capture
//   compare <council-dir> <round> <kept-dir> <new-dir> --judges    each judge picks between the two, unlabelled
//   noise   <council-dir> <round-a> <round-b>                      how far scores moved between two runs
//   diff    <council-dir> <kept-round> <new-round> [--noise n]     score changes per judge between two rounds
//   collect <council-dir> <round> score|compare                    tally again from the saved replies
//
// <council-dir> holds brief.md and compare-brief.md. Results land in <council-dir>/round-<round>/.
// A judge is a delegate lane (delegate-skills) and runs read-only on a private copy of the evidence.
// With --manual, score and compare only prepare each judge's folder: hand the folders to any judges,
// save each reply as round-<round>/<mode>/results/<judge>/final.txt, then run collect.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

class CouncilError extends Error {
  constructor(message, code = 1) { super(message); this.code = code; }
}

// ---------- delegate-skills ----------

function skillRoots() {
  return [
    process.env.DELEGATE_SKILLS_DIR,
    path.join(os.homedir(), '.agents', 'skills'),
    path.join(os.homedir(), '.claude', 'skills'),
    path.join(os.homedir(), '.codex', 'skills'),
  ].filter(Boolean).filter(dir => fs.existsSync(dir));
}

function findScript(skill, script) {
  for (const root of skillRoots()) {
    const candidate = path.join(root, skill, 'scripts', script);
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function loadLanes() {
  const config = findScript('delegate-setup', 'config.mjs');
  if (!config) {
    throw new CouncilError('delegate-skills is not installed, so this machine has no judges to call. Install it and run delegate-setup, or run score and compare with --manual and bring the judges\' replies yourself.', 3);
  }
  const out = spawnSync('node', [config, 'load', '--cwd', process.cwd()], { encoding: 'utf8' });
  if (out.status !== 0) throw new CouncilError(`could not read the delegate lanes: ${out.stderr.trim()}`);
  return JSON.parse(out.stdout).lanes ?? {};
}

/** The relay script for a lane, or the reason the lane cannot judge. */
function relayFor(lane, lanes) {
  const entry = lanes[lane];
  if (!entry) return { reason: 'not configured; run delegate-setup or pick one from "council.mjs judges"' };
  const relay = findScript(`${entry.implementer}-delegate`, 'relay.mjs');
  if (!relay) return { reason: `${entry.implementer}-delegate is not installed` };
  const help = spawnSync('node', [relay, '--help'], { encoding: 'utf8' });
  if (!/--read-only/.test(`${help.stdout}${help.stderr}`)) return { reason: `${entry.implementer}-delegate has no read-only mode, and a judge must not be able to edit` };
  return { relay };
}

// ---------- files ----------

const roundDir = (council, round, mode) => path.join(council, `round-${round}`, mode);

function readJson(file, what) {
  if (!fs.existsSync(file)) throw new CouncilError(`${what} not found: ${file}`);
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { throw new CouncilError(`${what} is not valid JSON (${file}): ${error.message}`); }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function readBrief(council, name) {
  const file = path.join(council, name);
  if (!fs.existsSync(file)) throw new CouncilError(`${name} not found in ${council}. Write it from the skill's template first.`);
  const text = fs.readFileSync(file, 'utf8');
  // Template placeholders are prose in angle brackets; an HTML tag in a brief has no space or carries "=" or "/".
  const left = (text.match(/<[A-Za-z][^<>\n]*>/g) ?? []).find(tag => /^<(criterion-key|product|Screen)>$/.test(tag) || (tag.includes(' ') && !/[=/]/.test(tag)));
  if (left) throw new CouncilError(`${name} still has an unfilled template placeholder: ${left}`);
  return text;
}

/** A private directory for one judge: the evidence, the brief, and a git commit so the relay can detect writes. */
function prepare(workDir, sources, brief) {
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(workDir, { recursive: true });
  for (const { from, to } of sources) {
    if (!fs.existsSync(from)) throw new CouncilError(`evidence directory not found: ${from}`);
    fs.cpSync(from, path.join(workDir, to), { recursive: true });
  }
  fs.writeFileSync(path.join(workDir, 'BRIEF.md'), brief);
  for (const args of [['init', '-q'], ['add', '-A'], ['-c', 'user.name=council', '-c', 'user.email=council@local', 'commit', '-qm', 'evidence']]) {
    const git = spawnSync('git', args, { cwd: workDir, encoding: 'utf8' });
    if (git.status !== 0) throw new CouncilError(`git ${args[0]} failed in ${workDir}: ${git.stderr.trim()}`);
  }
}

// ---------- running judges ----------

function runJudge({ judge, relay, workDir, outDir, brief, timeout }) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const briefPath = path.join(outDir, 'brief.md');
  fs.writeFileSync(briefPath, brief);
  const log = fs.openSync(`${outDir}.log`, 'w');
  const args = [relay, '--brief', briefPath, '--cd', workDir, '--read-only', '--out-dir', outDir, '--timeout', timeout, '--lane', judge];
  const started = Date.now();
  return new Promise(resolve => {
    const child = spawn('node', args, { stdio: ['ignore', log, log] });
    child.on('error', () => resolve());
    child.on('close', code => {
      fs.closeSync(log);
      console.error(`${judge}: finished in ${Math.round((Date.now() - started) / 1000)}s (exit ${code})`);
      resolve();
    });
  });
}

/**
 * Give every judge its own copy and run them all at once. `sourcesFor(judge)` names what that judge is given.
 * Returns false when --manual only prepared the folders.
 */
async function runCouncil({ dir, judges, brief, sourcesFor, timeout, manual }) {
  let relays = {};
  if (!manual) {
    const lanes = loadLanes();
    for (const judge of judges) {
      const { relay, reason } = relayFor(judge, lanes);
      if (!relay) throw new CouncilError(`"${judge}" cannot judge: ${reason}.`);
      relays[judge] = relay;
    }
  }
  for (const judge of judges) prepare(path.join(dir, 'work', judge), sourcesFor(judge), brief);
  if (manual) {
    for (const judge of judges) {
      fs.mkdirSync(path.join(dir, 'results', judge), { recursive: true });
      console.log(`${judge}: give it ${path.join(dir, 'work', judge)} (BRIEF.md is inside), save its whole reply as ${path.join(dir, 'results', judge, 'final.txt')}`);
    }
    console.log('then run: council.mjs collect <council-dir> <round> score|compare');
    return false;
  }
  console.error(`council: ${judges.join(', ')} judging, each on a private copy`);
  await Promise.all(judges.map(judge => runJudge({
    judge, relay: relays[judge], brief, timeout,
    workDir: path.join(dir, 'work', judge),
    outDir: path.join(dir, 'results', judge),
  })));
  return true;
}

// ---------- reading replies ----------

function judgesWithResults(dir) {
  const results = path.join(dir, 'results');
  if (!fs.existsSync(results)) throw new CouncilError(`no results in ${dir}`);
  return fs.readdirSync(results, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
}

/**
 * The last JSON block of one judge's reply that has `key`, or the reason there is no verdict.
 * A relay can report a run as unfinished after the judge already wrote its whole reply (a connection
 * dropped at the end), so a closed, parseable verdict block counts whatever status the relay gave.
 */
function readReply(dir, judge, key) {
  const out = path.join(dir, 'results', judge);
  const resultPath = path.join(out, 'result.json');
  const finalPath = path.join(out, 'final.txt');
  const result = fs.existsSync(resultPath) ? JSON.parse(fs.readFileSync(resultPath, 'utf8')) : null;
  const text = (fs.existsSync(finalPath) ? fs.readFileSync(finalPath, 'utf8') : '') || result?.finalMessage || '';
  const unfinished = result?.status && result.status !== 'completed' ? result.status : null;
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/g)].map(match => match[1]).reverse();
  for (const block of blocks) {
    let doc;
    try { doc = JSON.parse(block); } catch { continue; }
    if (!doc || typeof doc !== 'object' || !(key in doc)) continue;
    const warnings = [
      result?.readOnlyViolation === true && 'EDITED FILES',
      unfinished && `(its relay reported "${unfinished}" after the reply was whole)`,
    ].filter(Boolean);
    return { doc, warning: warnings.join(' ') || null };
  }
  if (unfinished) {
    const tail = [].concat(result.stderrTail ?? []).join('\n').split('\n').map(line => line.trim()).filter(Boolean);
    const said = tail.find(line => /error|quota|limit|denied|auth/i.test(line)) ?? tail.at(-1);
    return { reason: `the judge did not finish (status "${unfinished}")${said ? `: ${said.slice(0, 240)}` : ''}` };
  }
  if (!text) return { reason: 'no reply' };
  return { reason: `no json block with "${key}" in the reply` };
}

const isScore = value => typeof value === 'number' && value >= 0 && value <= 10;

// ---------- tallies ----------

function collectScore(council, round) {
  const dir = roundDir(council, round, 'score');
  const summary = { mode: 'score', round, criteria: [], judges: {}, noVerdict: {} };
  for (const judge of judgesWithResults(dir)) {
    const { doc, reason, warning } = readReply(dir, judge, 'scores');
    const bad = doc && (!isScore(doc.scores?.overall) ? 'no overall score from 0 to 10' : Object.entries(doc.scores).find(([, value]) => !isScore(value))?.[0]);
    if (!doc || bad) {
      summary.noVerdict[judge] = reason ?? (bad === 'no overall score from 0 to 10' ? bad : `score "${bad}" is not a number from 0 to 10`);
      console.log(`${judge}: NO VERDICT (${summary.noVerdict[judge]})`);
      continue;
    }
    const findings = doc.findings ?? [];
    const high = findings.filter(finding => finding.severity === 'high').length;
    summary.judges[judge] = { scores: doc.scores, verdict: doc.verdict ?? '', findings: findings.length, high };
    writeJson(path.join(dir, 'verdicts', `${judge}.json`), doc);
    const criteria = Object.entries(doc.scores).filter(([name]) => name !== 'overall').map(([name, value]) => `${name} ${value}`).join(', ');
    console.log(`${judge}: overall ${doc.scores.overall} | ${criteria} | ${findings.length} findings (${high} high)${warning ? ` ${warning}` : ''}`);
    if (doc.verdict) console.log(`  "${doc.verdict}"`);
    const odd = [...new Set(findings.map(finding => String(finding.severity)).filter(severity => !['high', 'medium', 'low'].includes(severity)))];
    if (odd.length) console.log(`  warning: ${judge} marked findings "${odd.join('", "')}" instead of high, medium or low, so its count of high findings is unreliable; keep the template's Output block in brief.md`);
  }
  const keySets = Object.values(summary.judges).map(entry => Object.keys(entry.scores).filter(name => name !== 'overall').sort());
  summary.criteria = [...new Set(keySets.flat())].sort();
  for (const [judge, entry] of Object.entries(summary.judges)) {
    const missing = summary.criteria.filter(name => !(name in entry.scores));
    if (missing.length) console.log(`  warning: ${judge} gave no score for ${missing.join(', ')}; check the keys in brief.md`);
  }
  writeJson(path.join(dir, 'summary.json'), summary);
  return summary;
}

function collectCompare(council, round) {
  const dir = roundDir(council, round, 'compare');
  const mapping = readJson(path.join(dir, 'mapping.json'), 'mapping.json');
  const judges = Object.keys(mapping).sort();
  const summary = { mode: 'compare', round, judges: {}, noVerdict: {}, regressionsInNew: [] };
  const picks = { new: 0, kept: 0, same: 0 };
  for (const judge of judges) {
    const { doc, reason, warning } = readReply(dir, judge, 'better');
    const side = label => (label === 'same' ? 'same' : mapping[judge][label]);
    const overall = doc ? side(doc.better?.overall) : undefined;
    if (!doc || !(overall in picks)) {
      summary.noVerdict[judge] = reason ?? `overall was "${doc.better?.overall}"`;
      console.log(`${judge}: NO VERDICT (${summary.noVerdict[judge]})`);
      continue;
    }
    picks[overall] += 1;
    const better = Object.fromEntries(Object.entries(doc.better).map(([name, label]) => [name, side(label)]));
    const regressions = (doc.regressions ?? []).filter(regression => mapping[judge][regression.worse_in] === 'new');
    summary.judges[judge] = { better, why: doc.why ?? '', saw: mapping[judge], regressionsInNew: regressions.length };
    for (const regression of regressions) summary.regressionsInNew.push({ judge, evidence: regression.evidence, what: regression.what });
    writeJson(path.join(dir, 'verdicts', `${judge}.json`), { ...doc, mapping: mapping[judge] });
    console.log(`${judge}: prefers ${overall}${regressions.length ? `, names ${regressions.length} regression(s) in new` : ''}${warning ? ` ${warning}` : ''}`);
    if (doc.why) console.log(`  "${doc.why}" (for this judge A was ${mapping[judge].A}, B was ${mapping[judge].B})`);
  }
  summary.picks = picks;
  summary.preferred = picks.new > judges.length / 2 ? 'new' : picks.kept > judges.length / 2 ? 'kept' : 'no majority';
  writeJson(path.join(dir, 'summary.json'), summary);
  console.log(`blind pick: ${summary.preferred} (new ${picks.new}, kept ${picks.kept}, same ${picks.same}, of ${judges.length} judges)`);
  for (const regression of summary.regressionsInNew) console.log(`  check: ${regression.judge} says new is worse at ${regression.evidence}: ${regression.what}`);
  return summary;
}

/** judge -> scores, from a round's saved score verdicts. */
function scoreMaps(council, round) {
  const dir = path.join(roundDir(council, round, 'score'), 'verdicts');
  if (!fs.existsSync(dir)) throw new CouncilError(`round ${round} has no scores (${dir}). Run "score" for it first.`);
  return Object.fromEntries(fs.readdirSync(dir).filter(name => name.endsWith('.json')).map(name =>
    [name.slice(0, -5), JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')).scores]));
}

/** For each judge in both rounds: every score present in both, with its change from a to b. */
function scoreChanges(council, roundA, roundB) {
  const [a, b] = [scoreMaps(council, roundA), scoreMaps(council, roundB)];
  const judges = Object.keys(a).filter(judge => judge in b).sort();
  if (judges.length === 0) throw new CouncilError('the two rounds share no judge.');
  return judges.map(judge => ({
    judge,
    changes: Object.keys(a[judge]).filter(name => name in b[judge]).map(name => ({ name, from: a[judge][name], to: b[judge][name], delta: b[judge][name] - a[judge][name] })),
  }));
}

const signed = value => (value > 0 ? `+${value}` : `${value}`);

function noise(council, roundA, roundB) {
  let [worst, worstOverall] = [0, 0];
  for (const { judge, changes } of scoreChanges(council, roundA, roundB)) {
    const moved = changes.filter(change => change.delta !== 0);
    for (const change of changes) {
      worst = Math.max(worst, Math.abs(change.delta));
      if (change.name === 'overall') worstOverall = Math.max(worstOverall, Math.abs(change.delta));
    }
    console.log(`${judge}: ${moved.length ? moved.map(change => `${change.name} ${change.from} to ${change.to}`).join(', ') : 'no score moved'}`);
  }
  console.log(`noise: ${worst} (the furthest any score moved on unchanged evidence; overall moved at most ${worstOverall})`);
}

function diff(council, keptRound, newRound, noiseLevel) {
  const fell = [];
  for (const { judge, changes } of scoreChanges(council, keptRound, newRound)) {
    const overall = changes.find(change => change.name === 'overall');
    const rest = changes.filter(change => change.name !== 'overall' && change.delta !== 0).map(change => `${change.name} ${signed(change.delta)}`);
    console.log(`${judge}: overall ${overall.from} to ${overall.to} (${signed(overall.delta)})${rest.length ? ` | ${rest.join(', ')}` : ''}`);
    for (const change of changes) if (change.delta < -noiseLevel) fell.push(`${judge} ${change.name} ${signed(change.delta)}`);
  }
  console.log(fell.length ? `fell by more than the noise (${noiseLevel}): ${fell.join('; ')}` : `no score fell by more than the noise (${noiseLevel})`);
}

// ---------- commands ----------

function parse(argv) {
  const positional = [];
  const flags = { timeout: '45m', noise: '0' };
  for (let i = 0; i < argv.length; i += 1) {
    if (['--judges', '--timeout', '--noise'].includes(argv[i])) { flags[argv[i].slice(2)] = argv[i + 1]; i += 1; }
    else if (argv[i] === '--manual') flags.manual = true;
    else if (argv[i].startsWith('--')) throw new CouncilError(`unknown option ${argv[i]}`, 2);
    else positional.push(argv[i]);
  }
  return { positional, flags };
}

function judgeList(flags) {
  const judges = (flags.judges ?? '').split(',').map(judge => judge.trim()).filter(Boolean);
  if (judges.length === 0) throw new CouncilError('name the judges: --judges <a,b,c>', 2);
  const bad = judges.find(judge => !/^[\w.-]+$/.test(judge));
  if (bad) throw new CouncilError(`"${bad}" is not a judge name (letters, digits, dot, dash, underscore).`, 2);
  if (new Set(judges).size !== judges.length) throw new CouncilError('a judge can sit once only.', 2);
  return judges;
}

/** Positionals for one command; `dirs` are the indexes that are directories, made absolute. */
function need(positional, count, usage, dirs = [0]) {
  if (positional.length !== count) throw new CouncilError(`usage: council.mjs ${usage}`, 2);
  return positional.map((value, index) => (dirs.includes(index) ? path.resolve(value) : value));
}

const commands = {
  judges() {
    const lanes = loadLanes();
    const names = Object.keys(lanes).sort();
    if (names.length === 0) { console.log('no lanes configured. Run delegate-setup.'); return; }
    for (const name of names) {
      const { implementer, model, effort, variant } = lanes[name];
      const { reason } = relayFor(name, lanes);
      console.log(`${name}: ${implementer}${model ? ` ${model}` : ''}${effort ? ` effort=${effort}` : ''}${variant ? ` variant=${variant}` : ''}${reason ? ` (cannot judge: ${reason})` : ''}`);
    }
  },

  async score({ positional, flags }) {
    const [council, round, evidence] = need(positional, 3, 'score <council-dir> <round> <evidence-dir> --judges a,b,c', [0, 2]);
    const ran = await runCouncil({
      dir: roundDir(council, round, 'score'),
      judges: judgeList(flags),
      brief: readBrief(council, 'brief.md'),
      sourcesFor: () => [{ from: evidence, to: '.' }],
      timeout: flags.timeout,
      manual: flags.manual,
    });
    if (ran) collectScore(council, round);
  },

  async compare({ positional, flags }) {
    const [council, round, kept, next] = need(positional, 4, 'compare <council-dir> <round> <kept-evidence-dir> <new-evidence-dir> --judges a,b,c', [0, 2, 3]);
    const judges = judgeList(flags);
    const dir = roundDir(council, round, 'compare');
    const brief = readBrief(council, 'compare-brief.md');
    const mapping = Object.fromEntries(judges.map(judge => [judge, Math.random() < 0.5 ? { A: 'kept', B: 'new' } : { A: 'new', B: 'kept' }]));
    writeJson(path.join(dir, 'mapping.json'), mapping);
    const from = { kept, new: next };
    const ran = await runCouncil({
      dir, judges, brief,
      sourcesFor: judge => [{ from: from[mapping[judge].A], to: 'A' }, { from: from[mapping[judge].B], to: 'B' }],
      timeout: flags.timeout,
      manual: flags.manual,
    });
    if (ran) collectCompare(council, round);
  },

  noise({ positional }) {
    const [council, a, b] = need(positional, 3, 'noise <council-dir> <round-a> <round-b>');
    noise(council, a, b);
  },

  diff({ positional, flags }) {
    const [council, kept, next] = need(positional, 3, 'diff <council-dir> <kept-round> <new-round> [--noise n]');
    const level = Number(flags.noise);
    if (!Number.isFinite(level) || level < 0) throw new CouncilError('--noise takes the number "noise" printed.', 2);
    diff(council, kept, next, level);
  },

  collect({ positional }) {
    const [council, round, mode] = need(positional, 3, 'collect <council-dir> <round> score|compare');
    if (mode === 'score') collectScore(council, round);
    else if (mode === 'compare') collectCompare(council, round);
    else throw new CouncilError('collect takes score or compare.', 2);
  },
};

const [name, ...rest] = process.argv.slice(2);
try {
  if (!commands[name]) throw new CouncilError(`usage: council.mjs ${Object.keys(commands).join(' | ')} ... (see the header of this file)`, 2);
  await commands[name](parse(rest));
} catch (error) {
  if (!(error instanceof CouncilError)) throw error;
  console.error(`council: ${error.message}`);
  process.exit(error.code);
}
