---
name: design-hillclimb
description: Improve a UI screen by hill climbing with a council of other AI models. They score screenshots of the screen and say what is wrong, you fix it, and the loop repeats until the scores stop rising. Use this whenever the user asks to hillclimb, polish, or iterate on a page, screen, or component, wants a design council or other models to judge, review, or score their UI, or asks to keep improving a screen until the judges are happy, even if they never say "hillclimb".
---

# Design hillclimb

You build and fix. A council of other models judges. Each judge sees only screenshots and a brief, never another judge's scores, and never your reasoning. You are never a judge: a model grading its own work mostly agrees with itself, which is the reason the council exists.

One round is: capture the screen, look at it yourself, have the council score it, fix what they found. The user follows along through a short report after every round and can step in at any point.

## Before you start

Ask the user what only they can answer, then wait for the answers. Starting to capture or judge before this wastes rounds on the wrong screen or reopens choices the user already made.

1. **Screen.** Which page, screen, or component, and what is out of scope.
2. **Complaint.** What bothers them about it today, if anything. Their own words go into the judge brief.
3. **Criteria.** What the judges score. Propose three to five criteria that fit this screen and the complaint, each with one line saying what a good score means, and let the user confirm or edit them. A settings page might be scored on clarity, layout, interaction, language, and robustness; a landing page on message, hierarchy, trust, and call to action; a data table on scannability and density. Whatever is agreed is frozen for the whole climb: changing what is scored between rounds makes round 3 incomparable with round 1, and the noise figure stops meaning anything. Every climb also has an overall score and a one-sentence verdict, so there is always one number and one sentence to follow.
4. **Council.** Which models judge. Run `node scripts/council.mjs judges` to list the ones this machine can reach, and let the user pick three, from different model makers when possible, since models from one maker tend to share blind spots. Leave out any that runs the same model as you, which would be you in a judge's seat, and any that cannot read images. If none are reachable, offer the manual route (`--manual`, below), where the user carries each judge's folder to a model of their choice and brings the reply back. If there is no way to get other judges, or the user rules them out, there is no hillclimb: say so in plain words, do not take a seat yourself or score the screen, and do not swap in a model they did not choose. Skip the list of machine judges for a user who has already said they want none, and name the manual route once. When they asked you to improve the screen, you can still do the obvious fixes from step 1, named as what they are: your own cleanup, with no scores.
5. **Coverage.** Which languages, themes, and window sizes the screenshots must show.
6. **Settled decisions.** Choices the judges must not reopen. Only what the user states in words counts. Something merely visible in the current design is not a decision.
7. **Budget.** Do not ask for a number of rounds cold: nobody can know in advance how many a screen needs. State a default instead and let them change it. Say what one round costs here (roughly how many minutes, and how many judge calls against their subscriptions), then propose up to four rounds with a report after each and no pause between them. Say that the climb ends early by itself when the judges are satisfied, pauses for them after two lost rounds, and that when the four are spent you will show where the screen stands and ask whether to go on. They answer only if they want something else.

Save the council and coverage answers to `.hillclimb/config.md` in the project so the next climb only asks about the screen, the complaint, the criteria, settled decisions, and budget. Keep this climb's budget and a line per round (what changed, kept or reverted) in `.hillclimb/rounds.md`, so a session that picks the climb up later knows where it stands.

## Steps

### 1. Capture the baseline and fix the obvious

Write a capture script with the browser tooling the project or the user already uses (Playwright if there is none) that saves, into one evidence folder, a screenshot of every state of the screen across the agreed coverage plus a `manifest.json` saying what each image shows. Open every image yourself.

Then fix what needs no judge. A clipped label, text that fails contrast, a control too small to hit, a typo: anything a person sees at a glance or a script can measure is a bug, and spending a council round to be told about it buys nothing. Fix these, capture again, and only then involve the council, so the judges spend their attention on what takes judgment. When a fix depends on a product fact you do not have, such as what a price covers, ask instead of guessing.

Done when one capture runs clean and you have opened every image in it.

### 2. Write the judge brief

Copy `assets/brief-template.md` and fill in the product, the evidence layout, the user's complaint, the agreed criteria, and the settled decisions. Write each criterion as the template shows: a name, what a judge looks at, and what earns a high score. The overall score and the one-sentence verdict stay in every brief. Keep each template's Output block as it is apart from the criterion keys: the script reads those field names, and a judge left to choose its own will label severity its own way. Copy `assets/compare-template.md` and give it the same product paragraph, criteria, and settled decisions.

### 3. Score the baseline twice

```
node scripts/council.mjs score <council-dir> 0  <evidence-dir> --judges <a,b,c>
node scripts/council.mjs score <council-dir> 0b <evidence-dir> --judges <a,b,c>
node scripts/council.mjs noise <council-dir> 0 0b
```

`<council-dir>` is a working folder such as `.hillclimb/council` that holds `brief.md` and `compare-brief.md`; keep `.hillclimb/` out of version control. Each judge gets a private read-only copy of the evidence. Judging takes minutes per judge, so run these in the background.

The second run is on the same screenshots. However far a judge's scores move between the two runs is noise: the one number `noise` prints. A later score change no larger than that means nothing by itself. Two runs are too few to show that a judge never moves, so when `noise` prints 0, use 1.

A judge that returns no verdict is printed as `NO VERDICT` with the reason, often a spent quota or a login that lapsed. Retry once if the reason looks passing. Otherwise tell the user and let them choose: wait, or name another judge, who then needs its own two baseline runs. Do not carry on with fewer judges than the baseline had or fill the seat yourself, because rounds scored by different councils cannot be compared.

Send the user the baseline report (format below) and the key screenshots. If they disagree with a judge, that is useful: record it in the brief as a settled decision or a rubric change before round 1.

### 4. Run rounds

Each round:

1. **Choose what to fix.** Check every finding against the screenshots before acting on it; judges are sometimes wrong about small glyphs, contrast, and mirroring. Take findings two or more judges share first, then high severity. When an element keeps drawing findings, ask whether it should exist at all before polishing it again.
2. **Fix**, one commit per fix, so a fix that loses can be taken out alone. If the project is not under version control, ask before setting it up.
3. **Capture and look** at every changed image. Send visible breakage back to the fix step before paying for a council round.
4. **Score and compare.**
   ```
   node scripts/council.mjs score   <council-dir> <n> <new-evidence> --judges <a,b,c>
   node scripts/council.mjs compare <council-dir> <n> <kept-evidence> <new-evidence> --judges <a,b,c>
   node scripts/council.mjs diff    <council-dir> <kept-round> <n> --noise <noise>
   ```
   `compare` shows each judge the last kept version and the new one, unlabelled and in random order, and asks which is better. `diff` lists each judge's score changes since the last kept round and names any that fell by more than the noise.
5. **Keep or revert.** Keep the round when most judges pick the new version and no judge's score on any criterion fell by more than the noise. Both must hold: a majority that likes the new version does not outvote a score that fell, because that fall is one judge telling you something broke. Otherwise the round is not kept as judged. Use the regressions and findings the judges named to find the commits that lost and revert those. If other commits survive, capture again and put the survivors through step 4 once more, as round `<n>r` so the first judging stays on disk; if they pass, the round is kept with only the survivors. If they fail too, or the round had one commit, or you cannot tell which commit lost, revert the whole round. A fix that loses is taken out, not patched forward with a follow-up fix, because patching forward is how a climb ends up worse than where it started without anyone noticing. The idea behind a reverted fix can come back in a later round in a different form.
6. **Report** to the user in the format below, with the key before and after screenshots.

### 5. Stop or pause

Stop when either of these holds:

- every judge's overall score is 9 or higher and no judge reports a high-severity finding;
- the round budget is spent. Report where the screen stands and what is still open, and ask whether to extend.

Pause and ask when two rounds in a row ended with nothing kept, even if the user said to keep going without asking. Two losses in a row mean your changes have stopped improving the screen, and each further round spends the user's judges on a guess, so the choice to go on is theirs. Run no further round until they answer. Tell them what the two rounds tried and why each lost, what is still open, what you would try next and why it differs from what lost (a finding several judges share and no round has touched yet is the strongest case), and how much budget is left. If they say stop, go to step 6.

Scores are whole numbers, so they are too coarse to say whether one round helped; the blind pick decides that, and the scores say where the screen stands. Do not chase a perfect 10 from every judge. One judge often never converges and finds something new each round, and a climb that waits for that judge never ends.

### 6. Check behavior

Screenshots are still images. Before shipping, follow `references/behavior-pass.md` to check what they cannot show: keyboard paths, hover and focus changes, resizing, zoom, and anything that moves or floats.

### 7. Finish

Give the user a final report: baseline and final scores per judge, the rounds kept and reverted, each kept fix in one line, the findings you declined and why, and what you would try next. Ship through the project's normal process.

## Judges without delegate-skills

`score` and `compare` call judges through delegate-skills lanes. When the user has none, add `--manual` and any judge names: the script prepares one folder per judge with the evidence and `BRIEF.md` and prints where each reply goes. The user gives each folder to a model of their choice, saves the whole reply as the `final.txt` the script named, and `node scripts/council.mjs collect <council-dir> <round> score|compare` tallies them as usual.

## Round report

The user reads this instead of the raw judge output, so write it for someone who has not seen the scores. Lead with what the judges think, in words; numbers come after. The table's columns are this climb's criteria, then Overall, then the change in Overall since the last kept round.

```
Round <n>: <kept | reverted | part reverted, the rest goes back to the judges>

What the judges think
- <Judge>: "<their one-sentence verdict>"
- <Judge>: "..."
- <Judge>: "..."

Scores (noise ±<x>)
| Judge | <criterion> | <criterion> | <criterion> | Overall | Change |
| ...   |             |             |             |         | +1     |

Blind pick: <new n, kept n, same n>. <one line on why, from the judges' reasons>

Changed this round
- <change, one line each, and whether it stays or is reverted>

Still open
- <finding>: <which judges>, <severity>

Next
- <what round n+1 will fix, why the climb stops here, or the question you are pausing on>
```

## Files

| File | Use it when |
| --- | --- |
| `assets/brief-template.md` | Writing the judge brief (step 2) |
| `assets/compare-template.md` | `compare` uses it; edit only to change what judges compare |
| `references/behavior-pass.md` | Checking behavior before shipping (step 6) |
| `scripts/council.mjs` | Every council call: `judges`, `score`, `noise`, `compare`, `diff`, `collect` |
