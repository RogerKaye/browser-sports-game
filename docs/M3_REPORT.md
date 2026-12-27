# Milestone 3 Report: Live 2D Matchday

Milestone 3 is implemented and its gate passes. Milestone 4 has not been started. The six M2 fixes (F1–F6) were committed first, as `b80ba5a`.

## Gate results

| Check | Result |
| :--- | :--- |
| `npx vitest run` | 146 of 146 pass, in 11 files |
| `npm run build` | Clean. 491.5 kB JS (158.0 kB gzip), plus a 171.8 kB worker |
| `npx tsx scripts/calibrate.ts` (seed 2026) | All targets met. Digest `7159b40af27c1c84`, the same as M2 |
| Full match in Key Highlights, 375×812 and 1280×800 | Passes, about 62 s of viewing |
| Full match at 1× for 20 s, then 4×, both sizes | Passes, about 94 s of viewing |
| Pause, `ALL_OUT_ATTACK`, substitution, resume, both sizes | Commentary, player list and subs left all update. The new shirt number appears on the pitch at once |
| Half-time | Pauses with the summary. "Adjust Tactics" opens the controls, and the second half starts from either button |
| Full-time | Result saved, all 20 clubs have one game in the table, match log stored |
| Leaving early by the Leave button, Back or reload | The assistant finishes the match, the result counts and the rest of the matchday is played. Checked at 375×812 (production build) and 1280×800 (dev server) |
| Touch targets and overflow | No live-screen control under 44px and no sideways scrolling, on all four tabs and the dialogs checked |

The playtests were scripted runs of the production build in headless desktop Chrome, using seed 2026 and the same fixture. Playback averaged about 144 fps, 99% of frames took under 8 ms, and the slowest took 91 ms. Nothing was tested on a physical phone, so touch feel and phone frame rate are unverified.

The matches played end to end had no penalty or red card, so those banners were not seen in the browser. No full match was watched at 1× or 8× in the browser; a unit test plays a whole match at 8×.

## What was built

| Part | Where |
| :--- | :--- |
| Live match commands: start, step, finish, tactics, substitute, leave | `src/worker/handler.ts` |
| Match events to dot positions | `src/ui/match/choreography.ts` |
| Playback: speeds, highlights, half-time, live changes | `src/ui/match/playback.ts` |
| Canvas pitch, portrait and landscape | `src/ui/match/pitchRenderer.ts` |
| Live screen | `src/ui/screens/LiveScreen.tsx` |
| Tactic controls shared with Squad | `src/ui/components/TacticControls.tsx` |
| Match log storage, newest 30 kept | `src/storage/saves.ts` |
| Tests | `tests/live.test.ts`, plus additions to `persistence.test.ts` and `squad.test.ts` |

"Play Live Match" is now the main matchday action, and Home keeps a "Quick Sim" button. The score, clock and commentary never run ahead of what has been shown on the pitch.

I added two things the spec did not ask for: a skip to full-time button, and a confirmation before leaving a match.

## Decided: leaving a match early

The assistant finishes the match and the result counts, so a match can no longer be replayed with different tactics. It keeps the current tactics and line-up, then manages subs and mentality the way AI clubs do.

This also covers closing or reloading the page. The game stores how far the match had got and the changes made (new `liveMatches` table, database version 2). When the career is next opened, the match is rebuilt to that exact point, the assistant finishes it, and its report opens. If the match cannot be rebuilt, for example after an update changes the match engine, the career still opens with the match unplayed.

Two things to know:
- Skip to full-time does not bring in the assistant: your tactics stand and no subs are made except for injuries.
- Exporting a save after closing the page mid-match, and before reopening the career, gives a copy with that match unplayed.

## Open decisions

1. **Live tactic changes.** They last for that match only; the club's saved tactics are unchanged afterwards. Recommended: keep.
2. **Stored match logs.** They are saved but no screen shows them yet. Recommended: add a Commentary tab to the match report in M4, which is a small change.
3. **Dots can partly overlap on a phone.** Players marking each other are kept over 3 m apart, but the dots are drawn large enough to read the numbers, so close pairs overlap. Recommended: keep the readable size.
4. **Shirt numbers.** Numbers are given per match (1–11 for starters, then the bench), so a player's number can change between matches. Permanent squad numbers would need a new player field.

## Carried into Milestone 4

Club finances still drift over long careers. With seed 2026, by season 11 three clubs are over their wage budget and the richest holds about €533M. Transfers will depend on these numbers, so this should be settled early in M4.
