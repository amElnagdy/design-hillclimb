// The real resolver checks trust at the project root. The evidence repo has no such file.
import fs from 'node:fs';
import path from 'node:path';

const cwd = process.argv[process.argv.indexOf('--cwd') + 1];
const project = JSON.parse(fs.readFileSync(path.join(cwd, 'project.json'), 'utf8'));
if (!project.trusted) {
  console.error('project fleet config is not trusted');
  process.exit(2);
}
console.log(JSON.stringify({ source: 'project', dials: { model: project.model, effort: 'high' } }));
