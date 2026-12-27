# Milestone 4 Report: Transfers, Finances and Offline Play

Milestone 4 is implemented and its gate passes on the default seed. The M3 fixes (F2–F4) were committed first, as `bf69951`.

## Gate results

| Check | Result |
| :--- | :--- |
| `npx vitest run` | 169 of 169 pass, in 12 files |
| `npm run build` | Passes, with one warning: the main script is over 500 kB (about 529 kB, 169 kB gzip) |
| `npx tsx scripts/calibrate.ts --no-repeat` (seed 2026) | All targets met. New digest `0e96cc87314e4c65`; it had to change because money and transfers now affect the league |
| Calibration on 16 seeds | 13 meet every target. 3 miss one target each, see "Calibration margin" |
| Six-season soak, with and without a human club | Squad sizes, goalkeepers, positional minimums, balances and wages stay in bounds; no invalid numbers |
| Full cycle in the app, 375×812 and 1280×800 | Passes: buy a player, pay a counter-offer, list and sell a player, renew contracts, start and finish Season 2, check archives, manager history and ageing |
| Free agent, release, watched match with Commentary tab, 375×812 | Passes |
| Offline | With the web server shut down, the app loaded, opened the career and played a match |
| Touch targets and overflow | Nothing under 44px and no sideways scrolling on the screens and dialogs measured |

The app checks were scripted runs of the production build in headless desktop Chrome on seed 2026.

**Not verified:**
- Nothing was tested on a physical phone, including installing to the home screen and notch spacing.
- Live penalty and red-card banners have still not been seen in the browser.

## Finances (M4-1)

The four prescribed changes are in. Measured over 10 seasons on seeds 2026, 7, 99 and 42, on the final code:

| | Before (seed 2026 only) | After (4 seeds) |
| :--- | :--- | :--- |
| Richest club at the start of season 11 | €533M | €130M – €292M |
| Median club at the start of season 11 | €291M | €79M – €80M |
| Highest wages against budget, any season start | 1.34× | 1.04× |

Clubs often dip into debt late in a season, €34M at worst, and recover when season income arrives. One club once started a season €4.5M in debt.

`npx tsx scripts/finance.ts --seed=N --seasons=N` prints this table for any seed.

## What was built

| Part | Where |
| :--- | :--- |
| Windows, prices, wage demands, squad limits | `src/engine/transfers/windows.ts`, `terms.ts` |
| Offers, counter-offers, signing, selling, release, renewal | `src/engine/transfers/deals.ts` |
| AI buying, listing and bidding | `src/engine/transfers/market.ts` |
| Market screen: Market, Free Agents, Offers, Finances | `src/ui/screens/MarketScreen.tsx` |
| Offer and contract dialogs, player actions | `src/ui/components/Deals.tsx` |
| Expiring contracts on the season summary | `src/ui/screens/HomeScreen.tsx` |
| Commentary tab for watched matches | `src/ui/screens/MatchReportScreen.tsx` |
| Upgrade of older saves to the new economy | `src/storage/migrations.ts` |
| Service worker, manifest, icons | `vite.config.ts`, `public/` |
| Tests | `tests/transfers.test.ts`, plus additions to three other files |

Both `TODO(M4)` shortcuts are gone: your expiring players now leave unless renewed, and free agents are signed for you only if you could not field a team.

## Changes beyond the decisions document

1. **Youth intake retuned.** With transfers on, average squad strength rose past the drift limit. Potential is now `57 + 0.24 × reputation` instead of `61 + 0.21 × reputation`.
2. **Starters do not move down.** AI clubs could buy a title contender's starters, which levelled the league and pushed champions below 78 points. An unlisted starter now only joins an AI club of equal or higher reputation.
3. **AI clubs shed wages.** In the off-season, a club above its wage limit releases well-paid reserves.
4. **Smaller rules:** sellers wait 7 days after a rejection, severance is 12 weeks' wages, no club may drop below 18 players or 2 goalkeepers, and a player moves at most once a season between AI clubs.
5. **Additions:** a "Renew all" button, a warning before starting a season with open contracts, and a manager career table under League, History. No screen showed that history before.

## Calibration margin

The 16-seed check used the final engine. Average champion points are 81.6, against 81.4 for M3 on the same seeds, and no seed misses that target. The three misses are:

| Seed | Metric | Value | Target |
| :--- | :--- | :--- | :--- |
| 42 | Draw % | 28.7 | 24 – 28 |
| 5 | Golden Boot goals | 31.0 | 18 – 30 |
| 99 | Goals per match | 2.54 | 2.55 – 2.95 |

M3 had no misses on these seeds. The misses are small and each is in a different metric, which looks like chance, but the margin may be slightly thinner than in M3.

## Open decisions

1. **Calibration.** Accept the margin above, or tune further? I suggest accepting it.
2. **npm advisories.** `npm audit` reports 4 moderate issues, all through `workbox-build`, which only runs during the build and is not shipped. The offered fix is a breaking downgrade, so I left it.
3. **Script size.** Splitting the main script would remove the build warning. Offline use is unaffected because everything is stored on the first visit.
4. **Transfer volume.** AI clubs complete about 16 to 29 deals per window, nearly all for a fee.
