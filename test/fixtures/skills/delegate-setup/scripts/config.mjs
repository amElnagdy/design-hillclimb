// Stand-in for delegate-setup's config.mjs: three lanes on a fake implementer, one on an implementer with no read-only mode.
import fs from 'node:fs';
const project = fs.existsSync('project.json') ? JSON.parse(fs.readFileSync('project.json', 'utf8')) : null;
console.log(JSON.stringify({
  version: 'delegate-fleet.v1',
  lanes: {
    ...(project && { 'project-review': { implementer: 'fake', model: project.model, effort: 'high', source: 'project' } }),
    'judge-a': { implementer: 'fake', model: 'model-a', effort: 'high' },
    'judge-b': { implementer: 'fake', model: 'model-b' },
    'judge-c': { implementer: 'fake', model: 'model-c' },
    writer: { implementer: 'writeonly' },
  },
}));
