# Bug Hunt eval: functional / baseline-dashboard

1 run(s), BUG_PROFILE=all, caps 40 steps / $0.5. Values are mean ± sample standard deviation.

| Metric | Value |
|---|---|
| Recall | 8% ± 0 |
| Precision | 50% ± 0 |
| False positives per run | 1 ± 0 |
| Cost per run | $0.0000 ± 0.0000 |
| Cost per true bug | $0.0000 ± 0.0000 |
| Wall-clock per run | 23 ± 0 s |

| Category | Recall |
|---|---|
| auth | 0% ± 0 |
| money | 0% ± 0 |
| validation | 0% ± 0 |
| accessibility | 0% ± 0 |
| ui | 100% ± 0 |

Bugs found (in how many runs): F12 (1/1)

False-positive examples:
- Test failed: overdraft-blocked-playwright: Tries to transfer more than the checking balance and confirms Ledgerline refuses it and nothing moves.
