// Stand-in for delegate-setup's config.mjs: three lanes on a fake implementer, one on an implementer with no read-only mode.
console.log(JSON.stringify({
  version: 'delegate-fleet.v1',
  lanes: {
    'judge-a': { implementer: 'fake', model: 'model-a', effort: 'high' },
    'judge-b': { implementer: 'fake', model: 'model-b' },
    'judge-c': { implementer: 'fake', model: 'model-c' },
    writer: { implementer: 'writeonly' },
  },
}));
