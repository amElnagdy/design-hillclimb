# design-hillclimb

[![tests](https://img.shields.io/github/actions/workflow/status/amElnagdy/design-hillclimb/tests.yml?branch=master&label=tests)](https://github.com/amElnagdy/design-hillclimb/actions/workflows/tests.yml)
[![skills.sh](https://www.skills.sh/b/amElnagdy/design-hillclimb)](https://www.skills.sh/amElnagdy/design-hillclimb)
[![License](https://img.shields.io/github/license/amElnagdy/design-hillclimb)](LICENSE)

**A council of other AI models scores your screen from screenshots. Your agent fixes what they find. A fix that loses is reverted.**

`design-hillclimb` improves one UI screen in rounds. Your coding agent captures the screen, a
**council** of models from other makers scores the screenshots and says what is wrong, and the agent
fixes it. Each judge sees only the screenshots and a brief, never another judge's scores and never
the agent's reasoning. The agent is never a judge: a model grading its own work mostly agrees with
itself. It runs through whatever coding agent you already drive and the model subscriptions you
already pay for.

```bash
npx skills add amElnagdy/design-hillclimb
```

## Choose a mode

| Mode | Example request | What happens |
| --- | --- | --- |
| Full climb | “Use `$design-hillclimb` to hillclimb the settings screen.” | Score a baseline twice, then improve the screen in reversible rounds. The default budget is four rounds. |
| Council review | “Have a council review pricing. Report only.” | Each judge scores the unchanged screen once. You get findings and suggested fixes without edits. |
| Resume | “What’s the call on round 3?” | Read saved results and pick up from the last decision. Asking for a report alone runs no judges and changes no files. |

With three judges, one review costs three calls. A climb uses six for the baseline and six per round, plus retries and any survivor checks.

## Full climb

```mermaid
flowchart LR
  I["Agree on scope, criteria, council and budget"] --> C["Capture and score the baseline twice"]
  C --> F["Try reversible changes"]
  F --> B["Capture, score and compare blind"]
  B -->|"majority for new, no drop beyond noise"| K["Keep"]
  B -->|"incomplete"| P["Recover missing evidence"]
  P --> B
  B -->|"lost"| R["Revert losing changes"]
  R -->|"survivors, once"| B
  R -->|"nothing kept"| D["Check budget and consecutive losses"]
  K --> D
  D -->|"continue"| F
  D -->|"stop or pause"| E["Report"]
```

## How a round is judged

| Step | What happens |
| --- | --- |
| Criteria | You agree three to five criteria for this screen before the first capture. They stay fixed for the whole climb, with an overall score and a one-sentence verdict from every judge. |
| Noise | The council scores the unchanged baseline twice. Use the largest movement across all scores, with a minimum allowance of one point. |
| Blind pick | Each round, every judge gets the last kept version and the new one, unlabelled and in random order, and picks the better. |
| Keep or revert | A round is kept when most judges pick the new version and no score, including overall, fell by more than the noise. Otherwise the commits that lost are reverted, never patched forward. |
| Stop or pause | The climb stops when every judge's overall score is 9 or higher with no high-severity finding, or when the round budget is spent. It pauses for you after two rounds in a row with nothing kept. |
| Behavior | Keyboard paths, hover and focus, resizing and zoom are checked after the climb, because a still image cannot show them. |

After every round you get a short report: each judge's verdict in words, the score table, the blind
pick, what changed, and what is still open.

## What it never does

- The agent never takes a judge's seat, scores its own work, or swaps in a model you did not choose.
- Judges never reopen a decision you stated as settled.
- Incomplete results leave the decision pending. Retrying a missing judge preserves the other votes.

## Requirements

- Node 18 or newer, and git. The tests run on Node 22.
- Judges that can read images. Three from different model makers works best.
- [delegate-skills](https://github.com/amElnagdy/delegate-skills) to call the judges. A judge is a
  delegate lane that runs read-only on a private copy of the screenshots.
- No delegate-skills? Add `--manual`: the script prepares one folder per judge, you hand each folder
  to a model of your choice, and it tallies the replies you save.
- A way to capture your screen. The skill writes the capture script with you, using the browser
  tooling your project already has, or Playwright if there is none.

## The council script

Run from the target project. Set `cli` to the absolute path of the installed skill’s `scripts/council.mjs`.
Use a fresh council directory with a completed `brief.md` and, for climbs, `compare-brief.md`.
Replace the example names and criterion keys with your choices.

```text
node "$cli" judges
node "$cli" score   <council-dir> <round> <evidence-dir> --judges a,b,c --criteria clarity,layout,trust
node "$cli" noise   <council-dir> <round-a> <round-b>
node "$cli" compare <council-dir> <round> <kept-dir> <new-dir> --judges a,b,c
node "$cli" diff    <council-dir> <kept-round> <new-round> --noise <n>
node "$cli" collect <council-dir> <round> score|compare
```

The first score or comparison saves the council in `council.json`. Supply `--criteria` on the first score to catch missing keys even when every judge omits the same one. If omitted, the first complete scoring pass with matching keys establishes the criteria. Use separate evidence folders for each version. The script checks file contents, including manifests, across retries, baseline runs and comparisons.

Results land in `<council-dir>/round-<round>/`. Check `summary.json` in each mode for `complete`. A command can finish successfully with missing replies. Retry only the affected judges with the same round and inputs. A changed brief or judge configuration needs a fresh directory and baseline. Saved summaries from older versions remain readable, without capture verification.

## Files

| File | Holds |
| --- | --- |
| [`SKILL.md`](skills/design-hillclimb/SKILL.md) | The loop: intake, baseline, rounds, stop or pause, behavior check, final report. |
| [`assets/brief-template.md`](skills/design-hillclimb/assets/brief-template.md) | The brief each judge scores from. |
| [`assets/compare-template.md`](skills/design-hillclimb/assets/compare-template.md) | The brief for the blind pick between two versions. |
| [`references/council-operations.md`](skills/design-hillclimb/references/council-operations.md) | Commands, project settings, retries and manual judging. |
| [`references/reporting.md`](skills/design-hillclimb/references/reporting.md) | What to report in each mode. |
| [`references/behavior-pass.md`](skills/design-hillclimb/references/behavior-pass.md) | What to check that screenshots cannot show. |
| [`scripts/council.mjs`](skills/design-hillclimb/scripts/council.mjs) | Runs the judges and tallies their replies. |
| [`evals/`](skills/design-hillclimb/evals) | Test cases for the skill's behavior. |

## Tests

```bash
node --test test/*.test.mjs
```

## License

[MIT](LICENSE)
