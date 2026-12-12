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

Then ask your agent:

```text
Use $design-hillclimb on the pricing page.
Hillclimb the settings screen until the judges are happy.
```

```mermaid
flowchart LR
  I["Intake<br/>screen, criteria, council, budget"] --> C["Capture<br/>screenshots + manifest"]
  C --> S["Council scores<br/>each judge alone"]
  S --> F["Agent fixes<br/>one commit per fix"]
  F --> B["Blind pick<br/>kept vs new, unlabelled"]
  B -->|"new wins, no score fell"| K["Keep"]
  B -->|"otherwise"| R["Revert the losing commits"]
  K --> C
  R --> C
```

## How a round is judged

| Step | What happens |
| --- | --- |
| Criteria | You agree three to five criteria for this screen before the first capture. They stay fixed for the whole climb, with an overall score and a one-sentence verdict from every judge. |
| Noise | The council scores the unchanged baseline twice. A later score change no larger than what moved between those two runs does not count. |
| Blind pick | Each round, every judge gets the last kept version and the new one, unlabelled and in random order, and picks the better. |
| Keep or revert | A round is kept when most judges pick the new version and no judge's score on any criterion fell by more than the noise. Otherwise the commits that lost are reverted, never patched forward. |
| Stop or pause | The climb stops when every judge's overall score is 9 or higher with no high-severity finding, or when the round budget is spent. It pauses for you after two rounds in a row with nothing kept. |
| Behavior | Keyboard paths, hover and focus, resizing and zoom are checked after the climb, because a still image cannot show them. |

After every round you get a short report: each judge's verdict in words, the score table, the blind
pick, what changed, and what is still open.

## What it never does

- The agent never takes a judge's seat, scores its own work, or swaps in a model you did not choose.
- Judges never reopen a decision you stated as settled.
- A round is never scored by fewer judges than the baseline had.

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

```text
node scripts/council.mjs judges                                              list the judges this machine can reach
node scripts/council.mjs score   <council-dir> <round> <evidence-dir> --judges a,b,c
node scripts/council.mjs noise   <council-dir> <round-a> <round-b>
node scripts/council.mjs compare <council-dir> <round> <kept-dir> <new-dir> --judges a,b,c
node scripts/council.mjs diff    <council-dir> <kept-round> <new-round> --noise <n>
node scripts/council.mjs collect <council-dir> <round> score|compare
```

`<council-dir>` holds `brief.md` and `compare-brief.md`. Results land in `<council-dir>/round-<round>/`.

## Files

| File | Holds |
| --- | --- |
| [`SKILL.md`](skills/design-hillclimb/SKILL.md) | The loop: intake, baseline, rounds, stop or pause, behavior check, final report. |
| [`assets/brief-template.md`](skills/design-hillclimb/assets/brief-template.md) | The brief each judge scores from. |
| [`assets/compare-template.md`](skills/design-hillclimb/assets/compare-template.md) | The brief for the blind pick between two versions. |
| [`references/behavior-pass.md`](skills/design-hillclimb/references/behavior-pass.md) | What to check that screenshots cannot show. |
| [`scripts/council.mjs`](skills/design-hillclimb/scripts/council.mjs) | Runs the judges and tallies their replies. |
| [`evals/`](skills/design-hillclimb/evals) | Test cases for the skill's behavior. |

## Tests

```bash
node --test test/*.test.mjs
```

## License

[MIT](LICENSE)
