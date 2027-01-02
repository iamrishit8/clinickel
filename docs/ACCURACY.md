# Accuracy

Written by `node apps/server/src/accuracy/scorecard.ts`; do not edit by hand. How to run it and what the columns mean: TESTING "Accuracy scorecard".

**No reader has been measured on real handwriting or real speech.** Where the reader is `recorded`, its answers were written by hand, with mistakes put in on purpose. Those figures show what Clinickel does with a mistake: whether it puts it right, leaves a blank, casts doubt on it or lets it through. They say nothing about how often a real reader makes one. The test sets are invented and use the demonstration medicine catalogue. Speech to text is not measured (the speech bake-off has not been run).

A value "shown as sure" is wrong with nothing on the screen to say so: only the doctor's tick, which every part of a medicine needs, stands between it and the record. No software check can catch a confident misreading of one plain figure for another. A medicine the reader skips without saying so has nothing to tick, so before adding from a page, or from a dictation in which at least one medicine was found, the doctor must also tick that they have counted the medicines. That asks them to look; it does not find the missing one.

## Latest

### Paper, with what was learnt from the doctor: recorded

2027-01-02, set `e11988c2e374`: 19 cases, 22 medicines. Missed altogether: 2 (1 without saying so). Made up: 1.

| Part | Right | Left blank | Wrong | Wrong, shown as sure | Wrong, needing no tick |
| --- | --- | --- | --- | --- | --- |
| medicine | 12 | 4 | 4 | 0 | 0 |
| name | 17 | 2 | 2 | 0 | 0 |
| strength | 12 | 0 | 4 | 1 | 0 |
| dose | 2 | 0 | 1 | 0 | 0 |
| frequency | 19 | 0 | 2 | 2 | 0 |
| duration | 17 | 0 | 2 | 2 | 0 |
| instructions | 1 | 0 | 0 | 0 | 0 |

### Paper, with nothing learnt: recorded

2027-01-02, set `e11988c2e374`: 19 cases, 22 medicines. Missed altogether: 2 (1 without saying so). Made up: 1.

| Part | Right | Left blank | Wrong | Wrong, shown as sure | Wrong, needing no tick |
| --- | --- | --- | --- | --- | --- |
| medicine | 11 | 5 | 4 | 0 | 0 |
| name | 17 | 2 | 2 | 0 | 0 |
| strength | 12 | 0 | 4 | 1 | 0 |
| dose | 2 | 0 | 1 | 0 | 0 |
| frequency | 19 | 0 | 2 | 2 | 0 |
| duration | 16 | 0 | 3 | 3 | 0 |
| instructions | 1 | 0 | 0 | 0 | 0 |

### Medicines from dictation: recorded

2027-01-02, set `0bef01b62ae4`: 9 cases, 10 medicines. Missed altogether: 1 (1 without saying so). Made up: 1.

| Part | Right | Left blank | Wrong | Wrong, shown as sure | Wrong, needing no tick |
| --- | --- | --- | --- | --- | --- |
| medicine | 6 | 2 | 2 | 1 | 0 |
| name | 6 | 1 | 3 | 1 | 0 |
| strength | 7 | 0 | 2 | 1 | 0 |
| dose | 1 | 0 | 0 | 0 | 0 |
| frequency | 9 | 0 | 1 | 0 | 0 |
| duration | 5 | 0 | 1 | 1 | 0 |
| instructions | 2 | 0 | 0 | 0 | 0 |

## Over time

| Date | Suite | Reader | Set | Medicines | Wrong | Shown as sure | No tick | Missed silently |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2027-01-02 | paper | recorded | `e11988c2e374` | 22 | 15 | 5 | 0 | 1 |
| 2027-01-02 | paper-without-learning | recorded | `e11988c2e374` | 22 | 16 | 6 | 0 | 1 |
| 2027-01-02 | dictation | recorded | `0bef01b62ae4` | 10 | 9 | 4 | 0 | 1 |
