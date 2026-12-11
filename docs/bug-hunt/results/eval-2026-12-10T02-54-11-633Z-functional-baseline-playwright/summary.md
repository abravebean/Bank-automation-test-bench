# Bug Hunt eval: functional / baseline-playwright

1 run(s), BUG_PROFILE=all, caps 40 steps / $0.5. Values are mean ± sample standard deviation.

| Metric | Value |
|---|---|
| Recall | 67% ± 0 |
| Precision | 44% ± 0 |
| False positives per run | 10 ± 0 |
| Cost per run | $0.0000 ± 0.0000 |
| Cost per true bug | $0.0000 ± 0.0000 |
| Wall-clock per run | 200.4 ± 0 s |

| Category | Recall |
|---|---|
| auth | 100% ± 0 |
| money | 75% ± 0 |
| validation | 50% ± 0 |
| accessibility | 0% ± 0 |
| ui | 0% ± 0 |

Bugs found (in how many runs): F01 (1/1), F02 (1/1), F03 (1/1), F04 (1/1), F06 (1/1), F07 (1/1), F08 (1/1), F09 (1/1)

False-positive examples:
- Test failed: Double submits and race conditions › reusing a key for a different transfer is a 409; a malformed key is a 400
- Test failed: Double submits and race conditions › 20 simultaneous $100 transfers from a $1,000 balance: exactly 10 succeed, never overdrawn
- Test failed: Transfers › a transfer shows a receipt and updates both balances and the history
- Test failed: Transfers › insufficient funds is explained and the amount field is flagged
- Test failed: Transfers › double-clicking Transfer moves the money once
