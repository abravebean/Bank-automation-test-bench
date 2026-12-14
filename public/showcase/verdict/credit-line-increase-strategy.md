# Credit Line Increase Strategy (sample)

**Version:** v3.2  
**Owner:** Credit risk team (business owner)  
**Status:** Waiting for sign-off

_Sample document for the Verdict demo. All rules and people are made up._

## 1. Purpose

This document sets the rules for deciding whether an existing cardholder gets a credit line increase, and how big it is. The decision engine and the QA tester both implement these rules. Every rule has an ID (BR-x.y) that test results and defects refer to.

## 2. Input variables

The engine receives these for each customer. Variable names are the API field names.

| Variable | Meaning | Unit | Source |
| --- | --- | --- | --- |
| `creditScore` | Credit score | points (300–850) | Credit bureau pull |
| `monthlyIncome` | Monthly income | $ per month | Stated on the application, verified |
| `monthlyDebt` | Monthly debt payments | $ per month | Credit bureau tradelines |
| `cardBalance` | Card balance | $ | Core card system |
| `currentLimit` | Current credit limit | $ | Core card system |
| `onTimeMonths` | On-time payment months | months | Payment history |
| `late6mo` | Late payments in last 6 months | count | Payment history |
| `accountMonths` | Account age | months | Core card system |

## 3. Calculated variables

| Rule | Formula | Notes |
| --- | --- | --- |
| BR-1.2 | `dti = monthlyDebt ÷ monthlyIncome` | Debt-to-income ratio. Not rounded. |
| BR-2.2 | `usage = cardBalance ÷ currentLimit` | Card usage (utilisation). Not rounded. |
| BR-2.5 | `points = scorePts + usagePts + onTimePts + incomePts` | Scorecard total, see BR-2. |
| BR-4.1 | `rawLimit = currentLimit × (1 + increasePct ÷ 100)` | Limit before the cap. |
| BR-4.2 | `cap = 3 × monthlyIncome` | Highest limit allowed for this income. |
| BR-4.3 | `newLimit = floor(min(rawLimit, cap) ÷ 100) × 100` | Always rounded DOWN to the nearest $100. |

## BR-1. Cutoffs (instant decline)

Checked in this order. The first one hit is the decline reason on the customer's notice.

| Rule | Decline when | Allowed at the edge |
| --- | --- | --- |
| BR-1.1 | creditScore < 600 | A score of exactly 600 is allowed |
| BR-1.2 | dti > 60% | DTI of exactly 60% is allowed |
| BR-1.3 | late6mo > 0 | 0 late payments allowed |
| BR-1.4 | accountMonths < 6 | An account of exactly 6 months is allowed |

## BR-2. Points scorecard

Add up the four scores. The customer needs at least 60 points (BR-2.5).

### BR-2.1 Credit score → scorePts

| Credit score | Points |
| --- | --- |
| 750 or more | 40 |
| 700–749 | 30 |
| 650–699 | 20 |
| 600–649 | 10 |
| Under 600 | 0 |

### BR-2.2 Card usage → usagePts

| usage | Points |
| --- | --- |
| Under 30% | 20 |
| 30% to 50% (both included) | 10 |
| Over 50% | 0 |

### BR-2.3 On-time months → onTimePts

| On-time months | Points |
| --- | --- |
| 24 or more | 20 |
| 12–23 | 10 |
| Under 12 | 0 |

### BR-2.4 Monthly income → incomePts

| Monthly income | Points |
| --- | --- |
| $5,000 or more | 20 |
| Under $5,000 | 10 |

## BR-3. Increase tier

The total points pick the size of the increase.

| Total points | increasePct |
| --- | --- |
| 90 pts or more | +30% |
| 75–89 pts | +20% |
| 60–74 pts | +10% |

## BR-4. New limit

rawLimit = currentLimit × (1 + increasePct ÷ 100). The new limit can't be more than cap = 3 × monthlyIncome. Take the lower of the two and round it DOWN to the nearest $100, even when the remainder is half or more.

## BR-5. Decision

Exactly one of these, checked in order:

1. Declined: <cutoff reason> (BR-1)
2. Declined: <points> points (needs 60) (BR-2.5)
3. No increase: at income cap, when newLimit ≤ currentLimit (BR-4.2)
4. Approved: <currentLimit> → <newLimit>

## A. Worked example: Dev Shah

Inputs: score 720, income $5,000/mo, debts $3,000/mo, balance $1,000, limit $4,000, 30 on-time months, 0 late, account 40 months.

| Variable | Math | Result |
| --- | --- | --- |
| dti | $3,000 ÷ $5,000 | 60% |
| usage | $1,000 ÷ $4,000 | 25% |
| Cutoff hit | BR-1 | None |
| points | 30 + 20 + 20 + 20 | 90 |
| increasePct | 90 points (BR-3) | +30% |
| rawLimit | $4,000 × 1.30 | $5,200 |
| cap | 3 × $5,000 | $15,000 |
| newLimit | floor(min($5,200, $15,000) ÷ 100) × 100 | $5,200 |
| Decision | BR-5 | Approved: $4,000 → $5,200 |
