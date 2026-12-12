// Stand-in judge. It reads the brief and the evidence the way a relay's model would, then answers:
//   score brief:   the scores in the evidence's scores.json, under its own lane name or under "all"
//                  ("silent.txt" names lanes that return nothing, "failed.txt" lanes that fail,
//                  "cut.txt" holds "<lane>:end" or "<lane>:middle" for a lane whose relay fails after
//                  or partway through the reply, "severity.txt" holds the severity label to use in place of "high")
//   compare brief: prefers whichever of A/ and B/ holds better.txt, and names a regression in the other
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
if (args.includes('--help')) { console.log('  --read-only   review only, --model --effort'); process.exit(0); }
const flag = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const brief = fs.readFileSync(flag('--brief'), 'utf8');
const cwd = flag('--cd');
const out = flag('--out-dir');
const lane = flag('--lane') ?? path.basename(cwd);
if (args.includes('--model') || lane === 'project-review') {
  const model = args.includes('--lane') ? 'shadowed-global' : flag('--model');
  fs.writeFileSync(path.join(out, 'dispatch.json'), JSON.stringify({ model, effort: flag('--effort'), readOnly: args.includes('--read-only') }));
}
const read = file => (fs.existsSync(path.join(cwd, file)) ? fs.readFileSync(path.join(cwd, file), 'utf8') : '');

let doc;
if (brief.includes('which version is better')) {
  const better = fs.existsSync(path.join(cwd, 'A', 'better.txt')) ? 'A' : 'B';
  const worse = better === 'A' ? 'B' : 'A';
  doc = { better: { layout: better, overall: better }, why: 'fixture', regressions: [{ worse_in: worse, evidence: 'shot.png', what: 'clipped label' }] };
} else {
  const replies = path.join(process.env.HOME, 'replies.json');
  const table = JSON.parse(fs.existsSync(replies) ? fs.readFileSync(replies, 'utf8') : read('scores.json') || '{}');
  const scores = table[lane] ?? table.all ?? { layout: 7, overall: 7 };
  doc = { verdict: `${lane} thinks it is fine`, scores, findings: [{ criterion: 'layout', severity: read('severity.txt').trim() || 'high', evidence: 'shot.png', defect: 'clipped label', fix: 'widen it' }], strengths: [] };
}

if (read('failed.txt').split(/\s+/).includes(lane)) {
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ status: 'failed', lane, finalMessage: '', stderrTail: ['starting', 'error: Individual quota reached. Resets in 55h.'] }));
  process.exit(3);
}

const silent = read('silent.txt').split(/\s+/).includes(lane);
const finalMessage = silent ? '' : `Looked at everything.\n\n\`\`\`json\n${JSON.stringify(doc, null, 2)}\n\`\`\`\n`;

const cutAt = (read('cut.txt').match(new RegExp(`${lane}:(\\w+)`)) ?? [])[1];
if (cutAt) {
  // The connection dropped: "end" after the whole reply was written, "middle" partway through the verdict block.
  const written = cutAt === 'end' ? finalMessage : finalMessage.slice(0, finalMessage.indexOf('"scores"') + 12);
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ status: 'failed', lane, finalMessage: written, stderrTail: ['error: stream disconnected before completion'] }));
  fs.writeFileSync(path.join(out, 'final.txt'), written);
  process.exit(3);
}
fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify({ status: 'completed', lane, finalMessage, touchedFiles: [] }));
if (!silent) fs.writeFileSync(path.join(out, 'final.txt'), finalMessage);
