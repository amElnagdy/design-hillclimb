// Stand-in judge. It reads the brief and the evidence the way a relay's model would, then answers:
//   score brief:   the scores in the evidence's scores.json, under its own lane name or under "all"
//                  ("silent.txt" names lanes that return nothing, "failed.txt" lanes that fail,
//                  "severity.txt" holds the severity label to use in place of "high")
//   compare brief: prefers whichever of A/ and B/ holds better.txt, and names a regression in the other
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.includes('--help')) { console.log('  --read-only   review only'); process.exit(0); }
const flag = name => args[args.indexOf(name) + 1];
const [brief, cwd, out, lane] = [fs.readFileSync(flag('--brief'), 'utf8'), flag('--cd'), flag('--out-dir'), flag('--lane')];
const read = file => (fs.existsSync(path.join(cwd, file)) ? fs.readFileSync(path.join(cwd, file), 'utf8') : '');

let doc;
if (brief.includes('which version is better')) {
  const better = fs.existsSync(path.join(cwd, 'A', 'better.txt')) ? 'A' : 'B';
  const worse = better === 'A' ? 'B' : 'A';
  doc = { better: { layout: better, overall: better }, why: 'fixture', regressions: [{ worse_in: worse, evidence: 'shot.png', what: 'clipped label' }] };
} else {
  const table = JSON.parse(read('scores.json') || '{}');
  const scores = table[lane] ?? table.all ?? { layout: 7, overall: 7 };
  doc = { verdict: `${lane} thinks it is fine`, scores, findings: [{ criterion: 'layout', severity: read('severity.txt').trim() || 'high', evidence: 'shot.png', defect: 'clipped label', fix: 'widen it' }], strengths: [] };
}

if (read('failed.txt').split(/\s+/).includes(lane)) {
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ status: 'failed', lane, finalMessage: '', stderrTail: ['starting', 'error: Individual quota reached. Resets in 55h.'] }));
  process.exit(3);
}

const silent = read('silent.txt').split(/\s+/).includes(lane);
const finalMessage = silent ? '' : `Looked at everything.\n\n\`\`\`json\n${JSON.stringify(doc, null, 2)}\n\`\`\`\n`;
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ status: 'completed', lane, finalMessage, touchedFiles: [] }));
if (!silent) fs.writeFileSync(path.join(out, 'final.txt'), finalMessage);
