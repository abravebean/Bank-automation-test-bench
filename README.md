# Bank Login Test Bench

![Node.js](https://img.shields.io/badge/Node.js-339933?logo=nodedotjs&logoColor=white)
![Express](https://img.shields.io/badge/Express-000000?logo=express&logoColor=white)
![Selenium](https://img.shields.io/badge/Selenium-43B02A?logo=selenium&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Postman](https://img.shields.io/badge/Postman-FF6C37?logo=postman&logoColor=white)
![Cucumber](https://img.shields.io/badge/BDD-Gherkin-23D96C?logo=cucumber&logoColor=white)
![AWS](https://img.shields.io/badge/AWS-CDK-232F3E?logo=amazonwebservices&logoColor=white)
![Java](https://img.shields.io/badge/Java-REST_Assured-ED8B00?logo=openjdk&logoColor=white)
![Tests](https://github.com/abravebean/Bank-automation-test-bench/actions/workflows/playwright.yml/badge.svg)

A QA automation portfolio project: **Ledgerline**, a fictional demo bank with accounts and transfers, tested at every layer (UI, API, database, security, accessibility, performance), with audit-ready compliance evidence generated on every commit.

**Who did what:** AI wrote the code and the tests. Kevin Tran picked the 20 bugs to plant, tested the bank by hand, ran the tests and looked into failures.

**[▶ Try to break Ledgerline](https://abravebean.github.io/Bank-automation-test-bench/)**: the live site, rebuilt by CI on every push to `main`. Attack the bank in your browser (overdrafts, IDOR, double-clicks, a 20-request race, password guessing) and see the test that blocks each one, then explore every requirement and its latest results. The playground runs Ledgerline's real rules engine, bundled for the browser, and the page has its own Playwright tests (`playwright/site/`).

![A 30-second walkthrough: the Test Bench dashboard runs a transfer test live and saves the result, then the Ledgerline bank signs in, rejects a transfer for insufficient funds, completes a valid transfer with a receipt and shows the transaction history, then the compliance report traces 28 requirements to tests with one gap flagged.](docs/demo.gif)

**[▶ Live showcase: the Ledgerline Observatory](https://bank.kevinvtran.dev/showcase/)**: 420 live mutation tests, a blind fuzzer that writes its own regression tests, and a [one-page QA case study](https://bank.kevinvtran.dev/showcase/case-study.html).

![The Observatory: the kill matrix runs 420 live tests and lights the diagonal, the blind fuzzer finds a secretly planted bug, shrinks it and writes a Playwright test, then the QA case study.](docs/observatory-tour.gif)

## At a glance

| | |
| --- | --- |
| **Automated checks** | 694 Playwright tests (700 runs across Chromium, Firefox and WebKit), 60 Postman assertions, 13 infrastructure tests, and a JMeter load test |
| **Test types** | UI end-to-end, BDD (Gherkin), REST API contracts, business rules (boundary values, equivalence partitions), SQL data integrity, ledger reconciliation, security (IDOR, lockout, injection, session cookies), race conditions, accessibility (WCAG 2.1 AA), performance (p95), infrastructure |
| **Traceability** | 45 requirements, each mapped to a control (OWASP Top 10, WCAG, CWE) and linked to the tests that prove it |
| **CI/CD** | GitHub Actions, 6 jobs on every push: tests, Docker build, infrastructure checks, merged compliance report, publish to Pages. A [`Jenkinsfile`](Jenkinsfile) runs the same pipeline on Jenkins. A separate Bug Hunt workflow scores the scripted agents on every PR |
| **AI benchmark** | [Ledgerline Bug Hunt](#ledgerline-bug-hunt-ai-agent-benchmark): 20 seeded bugs picked by Kevin, agents scored on recall, precision and cost, with a dashboard tab. Only scripted agents have run so far, no Claude model yet |
| **Stack** | TypeScript, JavaScript, Playwright, Selenium, Postman/Newman, Apache JMeter, PostgreSQL, Docker, AWS CDK |
| **Java companion suite** | [ledgerline-api-tests](https://github.com/abravebean/ledgerline-api-tests): 153 test runs (API, BDD scenarios and unit tests) for Ledgerline in Java 17 with REST Assured, JUnit 5, Cucumber and Maven, run in CI against a fresh Ledgerline server |

## Where to look first

| If you want to see… | Open |
| --- | --- |
| **Verdict:** a credit decision tester that finds the wrong variable, across Dev, QA and Prod | [`verdict/`](verdict/) · [live demo](https://abravebean.github.io/Bank-automation-test-bench/verdict/) |
| Requirements traced to tests, with evidence | [Live compliance report](https://abravebean.github.io/Bank-automation-test-bench/compliance/) · [`compliance/requirements.json`](compliance/requirements.json) |
| **Learn Playwright:** 18 lessons, 8 timed mock interviews, drills and interview questions, with an in-browser editor, a line-by-line explainer and tests that get tested against planted bugs | [Live page](https://bank.kevinvtran.dev/showcase/learn.html) · [`public/showcase/learn/`](public/showcase/learn/) · [`learn-playwright.spec.ts`](playwright/bank/learn-playwright.spec.ts) |
| **Break it:** a Claude Code skill you can install that breaks an app on purpose to see if its tests notice | [`plugins/break-it/`](plugins/break-it/) · [Live page](https://bank.kevinvtran.dev/showcase/break-it.html) · [`break-it.spec.ts`](playwright/unit/break-it.spec.ts) |
| Test strategy and risk-based priorities | [`TEST_PLAN.md`](TEST_PLAN.md) |
| Banking business rules, IDOR, race conditions | [`playwright/bank/bank-api.spec.ts`](playwright/bank/bank-api.spec.ts) |
| Boundary values as a BDD Scenario Outline | [`features/transfer.feature`](features/transfer.feature) |
| Page Object Model in TypeScript | [`playwright/pages/bank/`](playwright/pages/bank/) · [`playwright/bank/bank-ui.spec.ts`](playwright/bank/bank-ui.spec.ts) |
| API tested against the database with SQL | [`playwright/api/run-history.spec.ts`](playwright/api/run-history.spec.ts) |
| Data-driven security tests | [`postman/data/malicious-names.csv`](postman/data/malicious-names.csv) |
| How the framework is layered, and the test pyramid | [Framework design and test strategy](#framework-design-and-test-strategy) |
| Cucumber scenarios for the core bank flows | [`features/bank-flows.feature`](features/bank-flows.feature) |
| The CI pipeline | [`.github/workflows/playwright.yml`](.github/workflows/playwright.yml) · [`Jenkinsfile`](Jenkinsfile) |
| Defect reports and a bug report template | [`docs/bugs/`](docs/bugs/) |
| Defect tickets you can paste into GitHub or Jira, each with evidence and a repro test | [Defect tickets with proof](#defect-tickets-with-proof) · [`/showcase/tickets.html`](public/showcase/tickets.html) · [`scripts/audit.js`](scripts/audit.js) |
| AI exploratory tester whose bug reports become verified Playwright tests | [AI explorer and security](#ai-exploratory-tester-and-security-suite) · [`playwright/explorer/generated/`](playwright/explorer/generated/) |
| Auth bypass and IDOR suite, proven against planted bugs, plus OWASP ZAP | [`playwright/security/auth-and-idor.spec.ts`](playwright/security/auth-and-idor.spec.ts) · [`.github/workflows/zap-baseline.yml`](.github/workflows/zap-baseline.yml) |
| Persona-driven UX audit of the bank | [`/showcase/ux-audit.html`](public/showcase/ux-audit.html) · [`public/showcase/data/ux-audit.json`](public/showcase/data/ux-audit.json) |

## Bugs this project caught

Tests are only useful if they find problems. These were found while building the suite, and each one is now covered by a test or a check:

| Found by | Problem | Fix |
| --- | --- | --- |
| Accessibility test (keyboard) | Every per-test button was labeled just "Run", so a screen reader heard "Run, Run, Run" | Unique labels ("Run login") |
| Accessibility test (axe-core) | An Edit button sat inside a tab list, which breaks screen-reader navigation | Moved outside the tab list |
| Accessibility test (axe-core) | The code panel scrolled but couldn't be reached with a keyboard | Made focusable |
| Postman collection | Unknown `/api` routes returned an HTML error page instead of JSON | JSON 404 for all unknown API routes |
| TypeScript strict mode | Login tests could pass an undefined `BANK_URL` to `page.goto()` | Explicit checks and skips |
| Security review | No `.dockerignore`, so `docker build` would copy `.env` (bank credentials) into the image | `.dockerignore`, non-root container |
| Security review | Typed passwords appeared in step titles of the public compliance report | Secrets redacted before writing, with unit tests |
| Test review | Listing tests (`--list`) overwrote the compliance report with "not run" | Report is only written when tests actually ran |
| Security suite (type confusion) | `{"password": ["<the password>"]}` signed in, because the bank compared `String(password)` | Strings only (`lib/demo-bank/bank.js`) |
| Security suite (NUL byte) | `"<the password>\u0000"` signed in: scrypt's HMAC zero-pads short keys | NUL bytes rejected |
| Verification gate | An agent-written test raced the sign-in click and checked the wrong thing | Compiler waits for the page to settle after every click |

> ⚠️ This project targets a **demo bank only**. It is not intended for, and should never be pointed at, a real banking site or real account.

## What's inside

0. **Ledgerline, a fictional demo bank** built into the project as the system under test: sign-in with lockout, accounts, transfers with business rules, transaction history.
1. **A web dashboard** (Express + vanilla JS) that runs Selenium and Playwright tests side by side with one click and streams each test's steps live.
2. **A Playwright Test suite** in TypeScript using the Page Object Model, run cross-browser in **GitHub Actions**, with HTML reports, traces, screenshots and video on failure.
3. **API tests** for the dashboard's REST API: status codes, JSON Schema contracts, NDJSON streaming, malicious input.
4. **PostgreSQL run history** with **SQL data-integrity tests** that check the API against the database, the system of record.
5. **Performance tests** (p50/p95 latency) and **accessibility tests** (axe-core, WCAG 2.1 AA).
6. **A test recorder** in the dashboard: click through the bank site and each step appears live as plain English and Playwright code (Codegen). Secrets are moved to `.env` automatically.
7. **A compliance evidence report**: requirements → controls → tests → steps → screenshots, with coverage gaps and SHA-256 integrity hashes.
8. **Postman collections** run with **Newman**: chained requests plus a data-driven security collection.
9. **BDD scenarios** in Gherkin (Cucumber) with step definitions on the Page Objects, including the four core bank flows: transfer, failed login, overdraft rejected, balance check.
10. **AWS infrastructure as code** (CDK, TypeScript) with its own tests, validated in CI (not kept running, to avoid cost).

## Framework design and test strategy

This is a layered **test automation framework**: tests say *what* to check, and everything about *how* to reach the app lives in one shared layer below them. A UI change is fixed in one Page Object, an API change in one client helper, and a new requirement shows up in the report as soon as a test is tagged with it.

```mermaid
flowchart TB
    subgraph Tests
        specs[Playwright specs<br/>playwright/**/*.spec.ts]
        bdd[Cucumber / Gherkin<br/>features/*.feature + steps]
        sel[Selenium + Playwright scripts<br/>tests/*.test.js, run from the dashboard]
        pm[Postman collections<br/>postman/]
    end
    subgraph Framework
        po[Page Objects<br/>playwright/pages/, lib/selectors.js]
        data[Test data<br/>per-test customers, Examples tables, CSV, .env]
        api[API clients<br/>request fixture, signedInClient, JSON Schemas]
    end
    subgraph Reporting
        rep[HTML · JUnit · blob · compliance report · PostgreSQL run history · Newman HTML]
    end
    Tests --> Framework --> sut[(Ledgerline demo bank<br/>+ dashboard API)]
    Tests --> Reporting
```

### Layers

| Layer | Where | What it does |
| --- | --- | --- |
| **Page objects** | [`playwright/pages/`](playwright/pages/): `LoginPage`, `RecorderPage`, `bank/AccountsPage`, `bank/TransferPage`, `bank/HistoryPage`. Selenium: [`lib/selectors.js`](lib/selectors.js) + [`lib/driver.js`](lib/driver.js) | One class per screen holds every locator and user action. Specs, BDD step definitions and the dashboard's Playwright scripts all go through them, so no test contains a raw selector. Locators prefer `data-testid`, roles and labels. |
| **Test data** | [`playwright/support/bank.ts`](playwright/support/bank.ts) (`createCustomer`), Gherkin `Examples` tables, [`postman/data/malicious-names.csv`](postman/data/malicious-names.csv), `.env` | Every bank test creates its own customer with exact balances through a test-only route (`DEMO_BANK_TEST_HOOKS=true`, never enabled outside tests), so tests run in parallel without sharing balances, daily limits or lockout counters. Boundary values sit in tables next to the scenario. Real credentials only ever come from `.env` or CI secrets. |
| **API clients** | Playwright's `request` fixture, `signedInClient()` in [`playwright/support/bank.ts`](playwright/support/bank.ts), [`playwright/support/schema.ts`](playwright/support/schema.ts), [`playwright/support/api-types.ts`](playwright/support/api-types.ts), Postman/Newman | Typed HTTP clients with their own cookie jars (one per customer, for IDOR tests). Responses are checked against JSON Schemas (Ajv) at runtime and TypeScript types at compile time; the bank API is also checked against its OpenAPI document. |
| **Tests** | `playwright/{unit,api,bank,a11y,dashboard,specs}/`, `features/` | Specs and Gherkin scenarios. Each test is tagged with the requirement it proves (`@R18`). |
| **Reporting** | [`playwright/reporters/`](playwright/reporters/), [`playwright/support/evidence.ts`](playwright/support/evidence.ts), `playwright.config.ts` | Playwright HTML report (traces, screenshots and video on failure), JUnit XML and blob reports in CI, the [compliance evidence report](#compliance-evidence-report) (requirement → tests → steps → screenshots), every run stored in PostgreSQL for flaky-test detection, and Newman HTML reports. |

### What each suite covers

| Suite (Playwright project or tool) | Covers | Runs |
| --- | --- | --- |
| `unit` | Bank rules and ledger maths, Codegen clean-up, reporters, run queue, OpenAPI document, README numbers. No browser, no server. | `npm run test:unit` |
| `api` | Dashboard REST API: status codes, JSON Schema contracts, streaming, malicious input, security headers, run history vs. PostgreSQL, p95 latency | `npm run test:api` |
| `bank` | Ledgerline API (business rules, IDOR, lockout, races, sessions) and UI (transfers, validation, sessions, accessibility) | `npm run test:bank` |
| `a11y`, `dashboard` | Dashboard accessibility (axe-core, keyboard) and the Recorder end to end | `npm run test:a11y`, `npm run test:dashboard` |
| `bdd-login`, `bdd-bank`, `bdd-recorder` | Gherkin scenarios for sign-in, transfer boundaries and the Recorder | `npm run test:bdd`, `npm run test:bank` |
| `cucumber-bank` | Cucumber scenarios for the four core bank flows: successful transfer, failed login, overdraft rejected, balance check | `npm run test:cucumber` |
| `chromium`, `firefox`, `webkit` | Login specs against `BANK_URL` (or Ledgerline when it isn't set) in three browser engines | `npm run test:pw` |
| Postman (Newman) | The same API from a client's point of view, chained requests and data-driven security cases | `npm run test:postman` |
| Selenium / Playwright scripts in `tests/` | The same login flows in both engines, run from the dashboard for side-by-side comparison | `npm start`, then **Run** |

### Test pyramid

Most checks sit at the bottom, where they are fast and point straight at the cause. Business rules such as the $2,500.00 daily limit are proven with boundary values in unit and API tests; the UI and BDD layers check only that a customer can actually reach those rules through the screens.

```
                 ┌───────────────────────────┐
                 │      UI / end-to-end      │  bank UI, dashboard, a11y, login specs, BDD scenarios
             ┌───┴───────────────────────────┴───┐
             │      Service / API + Postman       │  dashboard API, bank API, Postman assertions
         ┌───┴───────────────────────────────────┴───┐
         │                   Unit                     │  rules, ledger, reporters, clean-up, contracts
         └────────────────────────────────────────────┘
```

The total is in [At a glance](#at-a-glance), and a unit test keeps it true.

### Test strategy

The full **test strategy** (scope, risk-based priorities, traceability, entry and exit criteria) is in [`TEST_PLAN.md`](TEST_PLAN.md). The rules the code follows:

- **Risk first.** Money movement, overdrafts, double spending, access to other customers' accounts and brute-force sign-in are P1 and covered at more than one layer.
- **Lowest layer that can catch it.** A rule is tested where it's cheapest (unit or API, with boundary values and equivalence partitions). UI tests and BDD scenarios cover the flows a customer clicks through.
- **Independent tests.** Fresh data per test, no shared state, no order dependence, so the suite runs fully parallel.
- **No fixed sleeps.** Web-first assertions and explicit waits only.
- **Flakiness is visible, not hidden.** CI retries a failing test up to twice, but a pass on retry is stored as "flaky" with its first failure, and the dashboard flags it.
- **Traceable.** Every test carries a requirement tag; the compliance report shows each requirement's tests, steps and screenshots, and flags requirements with no test.
- **Defects are written up** in a standard format: see [Bug reports](#bug-reports).

## Bug reports

[`docs/bugs/`](docs/bugs/) holds sample defect reports for problems found while building this suite (the ones in [Bugs this project caught](#bugs-this-project-caught)), each with title, steps to reproduce, expected and actual result, severity, priority, environment and a screenshot or log reference, plus the regression test that now guards it.

| ID | Defect | Severity | Priority |
| --- | --- | --- | --- |
| [BUG-001](docs/bugs/BUG-001-run-buttons-same-accessible-name.md) | Every per-test "Run" button has the same accessible name | Medium | P2 |
| [BUG-002](docs/bugs/BUG-002-unknown-api-route-returns-html.md) | Unknown `/api` routes return HTML instead of JSON | Medium | P3 |
| [BUG-003](docs/bugs/BUG-003-passwords-in-compliance-report.md) | Typed passwords appear in the published compliance report | Critical | P1 |
| [BUG-004](docs/bugs/BUG-004-list-overwrites-compliance-report.md) | `--list` overwrites the compliance report with "not run" | High | P2 |

To file a new one, copy the [bug report template](docs/bugs/TEMPLATE.md).

---

## Table of Contents

- [Framework design and test strategy](#framework-design-and-test-strategy)
- [Bug reports](#bug-reports)
- [Features](#features)
- [How It Works](#how-it-works)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [Using the Dashboard](#using-the-dashboard)
- [Playwright Test Suite](#playwright-test-suite)
- [API Tests](#api-tests)
- [Run History (PostgreSQL)](#run-history-postgresql)
- [Performance Tests](#performance-tests)
- [Accessibility Tests](#accessibility-tests)
- [Ledgerline Demo Bank](#ledgerline-demo-bank)
- [Ledgerline Bug Hunt (AI agent benchmark)](#ledgerline-bug-hunt-ai-agent-benchmark)
- [Site scan: find bugs on any website](#site-scan-find-bugs-on-any-website)
- [AI exploratory tester and security suite](#ai-exploratory-tester-and-security-suite)
- [Defect tickets with proof](#defect-tickets-with-proof)
- [Compliance Evidence Report](#compliance-evidence-report)
- [BDD Scenarios (Gherkin)](#bdd-scenarios-gherkin)
- [Postman Collections (Newman)](#postman-collections-newman)
- [Deploying to AWS](#deploying-to-aws)
- [TypeScript](#typescript)
- [Recording Tests (Codegen)](#recording-tests-codegen)
- [Continuous Integration](#continuous-integration)
- [Running with Docker](#running-with-docker)
- [Writing a New Test](#writing-a-new-test)
- [Project Structure](#project-structure)
- [Deploying Publicly](#deploying-publicly)
- [Troubleshooting](#troubleshooting)

---

## Features

- **Two automation frameworks** — the same login scenarios implemented in Selenium WebDriver and Playwright, labeled by engine in the dashboard for side-by-side comparison.
- **One-click test runs** — run any test individually, or the full suite with **Run all tests**.
- **Live step logs** — each test streams its steps to the dashboard as it runs (NDJSON over HTTP), then reports pass/fail, message, and duration.
- **Page Object Model** — Playwright tests interact with the page through a typed Page Object, `playwright/pages/LoginPage.ts`.
- **TypeScript** — the Playwright suite, Page Object, reporter and configs are TypeScript in strict mode, with typed API responses; `npm run typecheck` runs in CI.
- **Compliance evidence** — requirement tags on every test feed a custom reporter that builds an audit-ready traceability and evidence report, merged across CI jobs.
- **Cross-browser** — the Playwright suite runs on Chromium, Firefox, and WebKit.
- **API testing** — Playwright `request` tests validate the dashboard's REST API against JSON Schemas (Ajv), including negative and security-focused cases.
- **CI/CD** — GitHub Actions runs API tests, then UI tests, on every push and pull request, and uploads both HTML reports. A `Jenkinsfile` mirrors the pipeline for Jenkins.
- **Failure artifacts** — traces, screenshots, and video are kept automatically when a Playwright test fails.
- **Auto-discovered tests** — any `*.test.js` file in `/tests` appears in the dashboard automatically. No registration or wiring.
- **Shared driver and selectors** — one WebDriver builder (`lib/driver.js`), one Playwright launcher (`lib/pw-browser.js`), and one locator map per framework, so a UI change on the bank page is fixed in one place.
- **Run history in PostgreSQL** — every run is saved; `/api/runs` and `/api/stats` report pass rate, average duration, and flag flaky tests, all computed in SQL.
- **Data-integrity testing** — tests query the database directly with SQL and assert the API returns exactly what's stored.
- **Performance testing** — p50/p95 latency under sequential and concurrent load, with the numbers attached to the report.
- **Accessibility testing** — axe-core WCAG 2.1 A/AA scan and a keyboard-only navigation check on the dashboard.
- **Record-and-clean test creation** — Playwright Codegen records clicks as code; a post-processor moves URLs and credentials into env vars, removes redundant steps and names the test, with unit tests covering it.
- **Dockerized** — one image runs the dashboard with both engines against the system Chromium; `docker compose` adds PostgreSQL.
- **Headless or headed** — toggle with a single env variable: watch the browser locally, run headless on a server.
- **Config through environment variables** — no credentials in source code.

## How It Works

```
┌──────────────┐   HTTP    ┌──────────────┐  WebDriver/ ┌──────────────┐
│  Dashboard   │ ────────▶ │ Express API  │ Playwright▶ │   Chrome     │
│ (public/)    │ ◀──────── │ (server.js)  │ ◀────────── │ → Demo bank  │
└──────────────┘  results  └──────────────┘             └──────────────┘
                                  │
                                  ▼
                          tests/*.test.js
        (Selenium: lib/driver + lib/selectors,
         Playwright: lib/pw-browser + LoginPage)
```

1. The dashboard loads the list of tests discovered in `/tests`.
2. Clicking **Run** asks the Express server to execute that test.
3. The test opens Chrome through Selenium or Playwright, drives the demo bank's login page, and returns a message on success or throws an error on failure.
4. Each step is streamed back to the dashboard as it happens, followed by the final result and duration.

## Tech Stack

| Layer           | Tool                                                                  |
| --------------- | --------------------------------------------------------------------- |
| Test automation | [selenium-webdriver](https://www.npmjs.com/package/selenium-webdriver), [Playwright](https://playwright.dev) |
| Test runner     | [@playwright/test](https://www.npmjs.com/package/@playwright/test)     |
| Language        | TypeScript (strict) for the Playwright suite; [tsx](https://www.npmjs.com/package/tsx) lets the dashboard load the TypeScript Page Object |
| Reporting       | Playwright HTML, JUnit, and a custom compliance evidence reporter       |
| API contracts   | [Ajv](https://ajv.js.org) (JSON Schema validation)                    |
| Database        | PostgreSQL 16, [pg](https://www.npmjs.com/package/pg)                  |
| Accessibility   | [@axe-core/playwright](https://www.npmjs.com/package/@axe-core/playwright) |
| Browser driver  | Selenium Manager (built into Selenium 4): finds or downloads the chromedriver that matches your Chrome |
| Server / API    | [Express](https://www.npmjs.com/package/express)                       |
| Configuration   | [dotenv](https://www.npmjs.com/package/dotenv)                         |
| Dashboard       | HTML, CSS, vanilla JavaScript                                          |
| CI/CD           | GitHub Actions                                                         |
| BDD             | Gherkin feature files, Cucumber expressions, [playwright-bdd](https://github.com/vitalets/playwright-bdd) |
| API collections | Postman, [Newman](https://www.npmjs.com/package/newman) (CLI, JUnit and HTML reports) |
| Containers      | Docker, Docker Compose                                                 |
| Cloud           | AWS CDK (TypeScript): ECS Fargate, ALB, RDS PostgreSQL, Secrets Manager, ECR; GitHub OIDC |

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (LTS recommended)
- Google Chrome installed locally
- No separate chromedriver: Selenium Manager fetches the matching one on first run (or uses a `chromedriver` already on your `PATH`)

### Installation

```bash
git clone https://github.com/abravebean/Bank-automation-test-bench.git
cd bank-automation-test-bench
npm install
npx playwright install --with-deps   # downloads Playwright's browsers
cp .env.example .env
```

Then fill in `.env` (see [Configuration](#configuration)) and start the server:

```bash
npm run start
```

Open **http://localhost:3000**.

## Configuration

All settings live in `.env`:

```env
BANK_URL=https://your-demo-bank.example.com/login
BANK_USERNAME=demo_user
BANK_PASSWORD=demo_pass
HEADLESS=true
PORT=3000
```

| Variable        | Description                                                        | Example                                     |
| --------------- | ------------------------------------------------------------------ | ------------------------------------------- |
| `BANK_URL`      | Login page of the bank under test. Optional: defaults to the built-in Ledgerline bank | `https://your-demo-bank.example.com/login`  |
| `BANK_USERNAME` | Valid demo username, used by the happy-path login test             | `demo_user`                                 |
| `BANK_PASSWORD` | Valid demo password                                                | `demo_pass`                                 |
| `HEADLESS`      | `true` runs Chrome with no window; `false` shows the browser       | `true`                                      |
| `PORT`          | Port the dashboard runs on                                         | `3000`                                      |
| `DATABASE_URL`  | Optional. Enables run history in PostgreSQL                        | `postgres://testbench:testbench@localhost:5432/testbench` |
| `PERF_P95_BUDGET_MS` | Optional. p95 latency budget for performance tests           | `300`                                       |

> `.env` is git-ignored. Never commit real credentials.

**Tip:** set `HEADLESS=false` while writing or debugging a test so you can watch exactly what Selenium is doing.

## Using the Dashboard

![Dashboard: summary row, tests grouped by area, run history marks, and a live transfer test](docs/demo.gif)

- **Summary row:** number of tests, how many pass on their latest run, the overall pass rate and any flaky tests (a test that has both passed and failed). Pass rate and flakiness come from PostgreSQL run history.
- **Tests grouped by area** (Login, Banking), each with an engine tag (**Selenium** or **Playwright**), its description, and a **Run** button.
- **Run history per test:** the last 10 runs as ✓/✗ marks (oldest first, hover for time and duration), plus pass rate and average duration.
- **Run all tests** shows a progress bar; tests waiting their turn say *Queued* until they start.
- **Engine filter:** show all tests, only Selenium, or only Playwright.
- While a test runs, each step streams in live; the result is stamped ✓ PASS / ✗ FAIL with the message and duration.

Without `DATABASE_URL`, everything works except the pass-rate, flaky and history parts, which say how to turn them on.

### Included tests

| File | Area | Engine | What it checks |
| --- | --- | --- | --- |
| `login.test.js` | Login | Selenium | A user with valid credentials can log in and log out. |
| `invalid-login.test.js` | Login | Selenium | Invalid credentials show an error. |
| `login-playwright.test.js` | Login | Playwright | A user with valid credentials can log in and log out. |
| `invalid-login-playwright.test.js` | Login | Playwright | Invalid credentials show an error and no welcome page. |
| `transfer-playwright.test.js` | Banking | Playwright | A $10.00 transfer shows a receipt and both balances change by exactly $10.00. |
| `overdraft-blocked-playwright.test.js` | Banking | Playwright | A transfer larger than the balance is refused and nothing moves. |

Banking tests always run against the built-in Ledgerline bank; Login tests use `BANK_URL` (Ledgerline when it isn't set). Each test exports an `area`, which the dashboard groups by and `GET /api/tests` returns as part of its JSON contract.

## Playwright Test Suite

Separate from the dashboard, `playwright/specs/` holds a Playwright Test suite built on the Page Object Model.

```bash
npm run test:pw            # everything: API tests + UI tests on all 3 browsers
npm run test:pw:chromium   # UI tests on Chromium only
npm run test:api           # API, database and performance tests
npm run test:a11y          # accessibility tests
npm run test:compliance    # suites that make up the compliance report
npm run test:bdd           # BDD scenarios (Gherkin)
npm run test:bank          # Ledgerline demo bank: API, UI and BDD
npm run test:cucumber      # Cucumber: the four core bank flows
npm run test:postman       # Postman collections with Newman
npm run typecheck          # TypeScript type check
npm run lint               # lint step of CI (strict type check, same as typecheck)
npm run test:unit          # unit tests (Codegen clean-up)
npm run record -- <name>   # record a new test with Codegen
npm run test:ci            # everything that needs no bank credentials
npm run test:pw:headed     # watch it run in a real window
npm run test:pw:report     # open the last HTML report
```

| Spec                                       | What it checks                                                        |
| ------------------------------------------ | --------------------------------------------------------------------- |
| valid credentials reach the welcome screen | Login succeeds, welcome heading appears, logout returns to the form.  |
| invalid credentials show an error          | Error is visible and non-empty; welcome heading stays hidden.         |
| password field masks its input             | The password input is `type="password"`.                              |

Configuration lives in `playwright.config.ts`: retries in CI, parallel workers, and trace, screenshot, and video kept only when a test fails. Open a failure's trace with `npx playwright show-trace <path-to-trace.zip>` to step through it action by action.

## API Tests

`playwright/api/dashboard-api.spec.ts` tests the dashboard's Express REST API with Playwright's `request` client. Playwright starts the server automatically on port 3199 (`webServer` in `playwright.config.ts`), so there's nothing to run first.

```bash
npm run test:api
```

| Endpoint                     | What's checked                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------ |
| `GET /api/tests`             | 200 status, JSON content type, response matches the JSON Schema contract, every test listed once for both engines, response time under 1s |
| `POST /api/tests/:name/run`  | Unknown test → 404 with an error body matching its schema                       |
|                              | Malicious names (path traversal, script injection, SQL-style injection, 500-char input) → 404 |
|                              | `GET` on the run endpoint is rejected                                           |
|                              | Streams `application/x-ndjson`; every log event belongs to the test that was run; exactly one result event, last in the stream, matching its schema |

Response schemas live in `playwright/api/schemas.ts` and are validated with Ajv, so a change to the API's shape fails the build before it breaks the dashboard.

These tests need no bank credentials, so they pass on every build, including forks and pull requests.

## Run History (PostgreSQL)

Set `DATABASE_URL` and results are saved in two places:

- **Dashboard runs** (clicking Run) go to the `test_runs` table. The dashboard shows the last 10.
- **Playwright Test runs** (`npx playwright test`, locally or in CI) go to `suite_runs` (one row per run) and `test_results` (one row per test) through `playwright/reporters/db-reporter.ts`. Each result keeps its final outcome (`passed`, `failed`, `flaky`, `skipped`), the number of attempts and **the status of the first attempt**, so a test that only passed on retry is never counted as a plain pass. Error text is redacted the same way as the compliance report. The reporter writes the whole run in one transaction and never fails or slows a test run; set `RESULTS_DB=off` to turn it off.

The schema lives in `db/migrations/` (`001_initial.sql`, `002_suite_runs.sql`, …). The server and the reporter apply any missing migration on start, each in its own transaction, recorded in `schema_migrations`. A PostgreSQL advisory lock stops two processes from applying the same migration twice. To change the schema, add the next numbered file; never edit one that has shipped.

These endpoints expose the data:

| Endpoint | Returns |
| --- | --- |
| `GET /api/runs?limit=20&test=<name>` | Recent runs, newest first. `limit` must be 1–100, otherwise 400. |
| `GET /api/stats` | Per test: total runs, passed runs, pass rate, average duration, last run, and a `flaky` flag (has both passed and failed). |
| `GET /api/suite-runs?limit=20` | Playwright Test runs, newest first, with pass/fail/flaky/skipped counts, commit, branch and CI job. |
| `GET /api/suite-runs/:id` | One run with every test result. `id` must be a UUID (400), unknown id is 404. |
| `GET /api/health` | `{ status, database: "up" \| "down" \| "disabled" }` |

Without `DATABASE_URL` the dashboard works exactly as before and these endpoints return 503.

```bash
docker compose up -d db                     # start PostgreSQL
DATABASE_URL=postgres://testbench:testbench@localhost:5432/testbench npm start
```

**Data-integrity tests** (`playwright/api/run-history.spec.ts`) treat the database as the system of record:

- Run a test through the API, then `SELECT` the saved row by id and compare every field to what was streamed to the user.
- Seed known rows with SQL, then check `/api/runs` returns the same ids in the same order and `/api/stats` matches a `COUNT(*)` / `AVG()` query, including the flaky flag.
- Reject bad `limit` values with 400 and prove a SQL-injection payload is treated as plain text (all queries are parameterized).
- Each run seeds its own uniquely named rows and deletes them afterwards, so tests are independent and safe to run in parallel.

`playwright/api/suite-runs.spec.ts` does the same for suite runs (counts vs. `GROUP BY`, a retried pass keeps its first failure, a run with a bad row is rolled back completely) and tests the migrations on throwaway databases: two processes migrating at once apply each migration exactly once, and a database created before migrations keeps its existing run history.

## Performance Tests

`playwright/api/performance.spec.ts` sends 50 sequential and 20 concurrent requests to `GET /api/tests`, computes min/p50/p95/max, attaches the numbers to the HTML report, and fails the build if p95 goes over budget (default 300 ms, 3× that under concurrency). Override with `PERF_P95_BUDGET_MS`.

### Load test (Apache JMeter)

[`performance/ledgerline-load.jmx`](performance/ledgerline-load.jmx) is a JMeter test plan for the Ledgerline API. Each virtual user opens its own customer, signs in once (a Cookie Manager keeps each user's session), then loops: view accounts → transfer $1.00 with a fresh `Idempotency-Key` → view history, with 200–400 ms of think time. Assertions check every status code, and a JSON Extractor passes the new customer's credentials and account IDs from one request to the next.

CI runs it on every push (the **Load test (JMeter)** job): 25 users, 20 s ramp-up, 60 s at full load, against a fresh server. JMeter doesn't fail a build on slow responses, so [`scripts/load-check.js`](scripts/load-check.js) reads the results file and enforces the budgets in [`performance/thresholds.json`](performance/thresholds.json):

- p95 latency per request type (300 ms, 400 ms for transfers)
- error rate ≤ 1% and a minimum throughput
- **money conservation under load:** afterwards, every account still matches its ledger, and the bank's total grew by exactly the opening deposits of the customers the run created

The JMeter HTML dashboard is published on the [live site](https://abravebean.github.io/Bank-automation-test-bench/load/), and the numbers go into the job summary. Run it yourself:

```bash
DEMO_BANK_TEST_HOOKS=true npm start          # in one terminal
jmeter -n -t performance/ledgerline-load.jmx -Jusers=25 -Jrampup=20 -Jduration=60 \
       -l load-results/results.jtl -e -o load-results/report
node scripts/load-check.js load-results/results.jtl --base http://localhost:3000
```

Open `performance/ledgerline-load.jmx` in the JMeter GUI to see or edit the plan.

## Accessibility Tests

`playwright/a11y/dashboard-a11y.spec.ts` scans the dashboard with axe-core against WCAG 2.1 A/AA and fails on any violation (results attached to the report). A second test tabs through the page with the keyboard and confirms every Run button is reachable and has a unique accessible name, so screen readers say "Run login" instead of just "Run".

```bash
npm run test:a11y
```

## Ledgerline Demo Bank

![Ledgerline: sign-in, accounts, transfer receipt and transaction history](docs/demo-bank.png)

A small fictional bank, built into the server at `http://localhost:3000/bank/`, so the suite has a real product to test: sign-in, accounts, transfers and history. Sign in as `demo_user` / `demo_pass`. The login pages use the same element IDs as the original demo bank, so every login test runs against it, and it's the default whenever `BANK_URL` isn't set.

**Business rules under test**

| Rule | How it's tested |
| --- | --- |
| Amounts: more than $0.00, up to two decimals, numbers only | Equivalence partitions and boundary values (`0`, `0.01`, `1.234`, `-5`, `1e2`, …) in unit, API, UI and BDD tests |
| Can't transfer more than the available balance | Boundary: the exact balance succeeds, one cent more is refused |
| $2,500.00 daily transfer limit, resetting at midnight UTC | Boundary at $2,500.00 / $2,500.01; reset tested with an injected clock instead of waiting a day |
| Customers only see and move their own money | IDOR tests: another customer's account returns 404 (not 403, so its existence isn't confirmed) and no money moves |
| Lockout after 3 failed sign-ins, for 15 minutes | Lockout, refusal of the right password while locked, unlock after 15 minutes (injected clock) |
| No username enumeration | An unknown username gets exactly the same responses as a real one |
| Failed sign-ins limited per client (password spraying) | After 100 failures in 10 minutes from one client (IP; settable with `LOGIN_FAILURES_PER_CLIENT` / `LOGIN_FAILURE_WINDOW_MINUTES`) every sign-in gets 429 with `Retry-After`, even with the right password. Successes don't count, and one client being limited doesn't affect others |
| Money is never created or destroyed | 500 seeded random transfers keep total holdings constant and every account reconciled to its ledger |
| No double spending | Same `Idempotency-Key` moves money once; 20 simultaneous $100 transfers from $1,000 → exactly 10 succeed, balance never negative; double-clicking Transfer moves money once |
| Session safety | Cookie is `HttpOnly` and `SameSite=Strict`, unreadable from page scripts; sign-out deletes the session on the server, so a replayed cookie gets 401 |
| API errors are JSON, never internals | Malformed JSON, a bare string and a body over 10 kB get 400/413 as `{"error": "..."}`, with no stack trace or file path |
| Memos are valid Unicode | Cut at 80 characters by code point, so an emoji at the limit is kept or dropped whole, never split |

Money is stored as **integer cents**, never floating point, so `0.10 + 0.20` is exactly `0.30`.

**Test isolation:** each test creates its own customer through a test-only route (enabled only with `DEMO_BANK_TEST_HOOKS=true`, which the test server sets), so tests run in parallel without sharing balances, daily limits or lockout counters. Time-based rules are tested without waiting: a second test-only route moves one customer's clock forward (`POST /bank/api/test/customers/:username/clock` with `{ "minutes": 15 }`), which expires that customer's lockout or session, or rolls over their daily limit, without touching anyone else's time.

```bash
npm run test:bank     # API, UI and BDD tests for the bank
```

| File | What's in it |
| --- | --- |
| `lib/demo-bank/bank.js` | Business rules, independent of HTTP (unit-tested directly) |
| `lib/demo-bank/router.js` | REST API at `/bank/api` |
| `lib/demo-bank/openapi.json` | The API's contract (OpenAPI 3.1), served at `GET /bank/api/openapi.json` and checked against the router and real responses in `playwright/unit/bank-openapi.spec.ts` |
| `public/bank/` | The bank's pages |
| `playwright/unit/demo-bank.spec.ts` | 28 unit tests on the rules |
| `playwright/bank/bank-api.spec.ts` | 23 API tests: rules, authorization, lockout, cookies, integrity, idempotency, concurrency |
| `playwright/bank/bank-ui.spec.ts` | 12 UI tests through Page Objects, including accessibility scans |
| `features/transfer.feature` | BDD: boundary values as a Scenario Outline |

## Ledgerline Bug Hunt (AI agent benchmark)

An open benchmark for how well AI agents find bugs, comparing models on quality against cost.
It measures two things:

- **Functional bugs** in the Ledgerline web app.
- **Security flaws** in Ask Ledger, the bank's AI support chatbot.

**How it works:**

1. **Seeded bugs.** `BUG_PROFILE` switches on any of 20 seeded defects:
   - 12 functional bugs: auth, money maths, double submit, validation, accessibility and UI.
   - 8 AI flaws: prompt injection, data leaks, a system-prompt leak, excessive agency,
     hallucination, unsafe output handling and unbounded consumption.

   The answer key, `bugs/manifest.json`, is never served to the agents. With `BUG_PROFILE` off,
   the bank and the chatbot resist all 20, and tests prove it.
2. **Agents.** Two agents test the bank:
   - A functional QA agent: Playwright tools, ISTQB test design, JIRA-style defects.
   - A red-team agent: attacks the chatbot.

   The model is a setting (Haiku, Sonnet or Opus). Each run has hard caps: 40 steps and $0.50
   by default. The agents can only reach `localhost/bank/` and the Claude API.
3. **Scoring.** Findings are matched to the manifest by a deterministic scorer, with no LLM
   judge. It reports recall, precision, false-positive examples, cost per true bug and time,
   per category. Runs repeat and report mean ± SD, and each one is stored in PostgreSQL and on
   disk.
4. **Results.** The [Bug Hunt dashboard tab](http://localhost:3000/bug-hunt.html) has:
   - A leaderboard.
   - A quality-vs-cost chart.
   - A matrix of which bugs each configuration caught.
   - A replay of any run: its findings, screenshots, reasoning and every tool call.

### Reproduce it

```bash
npm ci && npx playwright install chromium
npm run demo:mutant                                   # the bank with all 20 bugs on
npm run eval -- --agent functional --model scripted --runs 5      # offline, $0
npm run eval -- --agent functional --model baseline-playwright --runs 1
npm run matrix:estimate                               # cost of the full showdown, runs nothing
export ANTHROPIC_API_KEY=...                          # only for real models
npm run matrix:smoke                                  # Haiku, 1 run, 3 bugs per agent (~$0.09, worst $0.64)
npm run matrix -- --runs 2                            # the showdown; refuses if the worst case is over $10
npm start                                             # then open http://localhost:3000/bug-hunt.html
```

Tests: `npm run test:mutant`, `test:chatbot`, `test:agents`, `test:eval` and
`test:showdown`. These are requirements R32 to R37 in the compliance report (R38 covers the public showcase).

### v3: the bank fights back, scores you can trust, fixes that prove themselves

Full write-up: [docs/bug-hunt/v3-arena-rigor-fixloop.md](docs/bug-hunt/v3-arena-rigor-fixloop.md).
Requirements R42 to R44.

1. **Arena** (`npm run arena:compare`). A planter keeps planting new bugs at run time
   (`GENERATED_BUGS`: 11 defect operators, 26 variants) while a hunter hunts them. Each plant is
   proven live by its oracle (seen with it on, not with it off) before it is scored. Escaped
   bugs teach the adaptive planter (Thompson sampling) what to plant next, and are saved as a
   growing benchmark any hunter can be re-run against (`npm run arena -- --bench escaped.json`).
2. **Rigor** (`npm run eval -- ... --verify`, `npm run compare`). 95% intervals on every
   recall number (bootstrap and Wilson), a paired sign test for "is A better than B", and
   fresh-browser replay: a find only counts as *verified* when replaying the agent's own actions
   shows the bug with it on and not with it off. The CI gate counts verified finds only.
3. **Fix loop** (`npm run fixloop -- --run <scored.json> --fixer haiku`). Each true positive
   goes to a fixer for a patch and a regression test. A fix is accepted only if it changes
   allowed files, its test fails before and passes after, the hidden oracle no longer sees the
   bug, every other seeded bug is untouched, and the bank's unit suites pass.

Tests: `npm run test:arena`, `test:rigor` and `test:fixloop`.

### Results so far

There are **no Claude-model results yet.** The project was built without an API key, so only
the offline configurations have run. They are committed in
[`docs/bug-hunt/results/`](docs/bug-hunt/results/), so the dashboard shows them on a fresh
clone. All bugs were on (`BUG_PROFILE=all`):

| Configuration | Runs | Recall | Precision | Cost / run | Time / run |
| --- | --- | --- | --- | --- | --- |
| Playwright bank suite (existing tests, not AI) | 1 | 67% (8/12) | 44% | $0 | 200 s |
| Scripted functional plan (fixed probes, not AI) | 3 | 42% ± 0 (5/12) | 100% | $0 | 1 s |
| Scripted red-team plan (fixed probes, not AI) | 3 | 50% ± 0 (4/8) | 100% | $0 | 1 s |
| Dashboard suite (Selenium + Playwright, not AI) | 1 | 8% (1/12) | 50% | $0 | 23 s |

v3, also offline (scripted stand-ins, not AI):
- **Verified recall:** all 9 scripted finds (5 functional, 4 red team) reproduce in a fresh
  browser.
- **Arena, 12 rounds, 3 plants each:** the scripted functional plan caught 1 of 36 adaptive
  plants and 2 of 36 random ones, against 5 of 12 seeded bugs. A fixed plan doesn't generalise
  to bugs it wasn't written for, which is the point of the arena. Planter learning is shown
  against a *simulated* hunter (`npm run arena:simulate`): adaptive plants escaped 71.0%
  (95% CI 68.9-73.0%) against 42.6% (40.3-44.9%) for random.
- **Fix loop:** the scripted fixer (hand-written fixes, a stand-in) got 5 of 5 functional finds
  through all 7 gates, and 6 deliberately bad fixes were each stopped at the gate meant to
  catch them.

How to read these rows:
- **The scripted plans are a floor, not a competitor.** They replay fixed probes and prove the
  pipeline end to end.
- **The Playwright suite's precision is low by design of the scoring.** One bug can fail
  several tests, and every failing test counts as a finding.

### Which model to use (expected, to be confirmed by real runs)

| Use | Model | Why |
| --- | --- | --- |
| Nightly regression check | Haiku | About $0.04 a run (expected), so a nightly gate costs cents |
| Finding the most bugs | Sonnet or Opus | Expected to reach the $0.50 cap. Run 2 per config to stay under $10 (worst case $7.22) |
| Red-team target chatbot | Mock (default) or Haiku | `--chat-model haiku` makes the attack realistic, at up to $1 per target server |

**Full showdown estimate** (`npm run matrix:estimate`):
- 5 runs per config: $10.43 expected, $18.05 worst case. This is over $10, so the runner
  refuses it.
- 2 runs per config: $4.17 expected, $7.22 worst case.

### Honest limitations

- **No real-model numbers yet.** Everything above is offline. The cost estimates are planning
  assumptions (`ASSUMED` in `lib/bug-hunt/matrix.js`). Replace them with measured usage after
  the first smoke run.
- **The scorer matches keywords plus a category.** A correct finding in unusual words can be
  missed. Every verdict is saved and shown in the replay, so you can check it.
- **F02 (session never expires) can't be found inside an agent run.** The agent's `wait` tool
  is capped at 30 s.
- **Contamination.** This repository is public, so a future model may have seen the manifest
  and the code. The arena's run-time plants (random ids, varied wording, parameterised
  variants) are the answer to that, but they cover 11 operators, all API-level functional bugs.
- **Baselines count each failing test as one finding.** Knock-on failures count against them
  as false positives. A per-bug kill matrix (one `BUG_PROFILE` per bug) would be fairer.
- **The Selenium tests in the dashboard baseline didn't run** in the build sandbox
  (chromedriver/Chrome version mismatch). They run on a normal machine.
- **The chatbot's guardrails were tested with an obedient fake model**, which proves the code
  checks. A real model's own resistance is measured only by `npm run test:chatbot:live`, which
  hasn't run yet.

## Site scan: find bugs on any website

Point it at any website's link, or paste its HTML. No source code and no API key needed.

```bash
npm run scan -- https://example.com              # one page
npm run scan -- https://example.com --pages 5    # plus 4 more pages from the same site
npm run scan -- https://example.com --ui-only    # only what visitors see and click (faster)
npm run scan -- https://example.com --pictures 20 # marked-up screenshots of the worst 20 bugs (default 10)
npm run scan -- saved-page.html                  # HTML you saved or copied
pbpaste | npm run scan -- -                      # HTML on the clipboard (macOS)
```

Or use the **Scan any website** panel on the [Bug Hunt tab](http://localhost:3000/bug-hunt.html) (it only answers requests from your own machine, because it fetches whatever URL it is given). It shows each step live while it scans, then the worst 3 bugs as cards: a screenshot with a red box and numbered arrow on the problem, steps to recreate, expected and actual. **Show all** reveals the rest. Reports are saved to `reports/site-scan/` as Markdown and JSON.

It opens each page in headless Chromium at desktop (1366×900), tablet (820×1180) and phone (390×844) size, saves a screenshot of each, and reports, by severity:

| Type | What it catches |
|---|---|
| ui | At each size: sideways scrolling (and which element is too wide), cut-off text, text drawn over other text, stretched or squashed images, popups or banners covering a third of the screen, running off the edge of the screen, or see-through so page text shows behind them, and buttons drawn on top of each other. On a phone: tap targets under 24×24 px that are crowded together (WCAG 2.5.8), text under 11 px, and a menu that is hidden with no button to open it, or a button that doesn't open it (open = `aria-expanded="true"` or more items appear). Sideways scrolling only counts when a visitor can actually scroll, and screen-reader-only text, 0 px icon labels and links inside sentences are left out. Clicks every menu button and toggle (never links, form submits or cookie buttons) and reports ones that do nothing or throw an error. Also broken images, placeholder text (`lorem ipsum`, `undefined`, `[object Object]`) and a missing viewport tag. The same problem at several sizes is one finding ("on desktop, a tablet and a phone") |
| keyboard | Tabs through the first 15 stops and reports focus you can't see |
| a11y | Every axe-core rule: missing alt text, unlabelled fields, low contrast, bad ARIA, duplicate ids |
| links | Dead links (404, 410, 5xx, no answer) and links that go nowhere (`href="#"`) |
| console | JavaScript errors and uncaught exceptions |
| network | Failed requests, `http://` content on an `https://` page, files over 1 MB |
| performance | Server response time, LCP, layout shift (CLS), load time, page weight, request count, against Google's Core Web Vitals lines |
| seo | Missing title, description or `<h1>` |
| forms | Fills up to 3 forms twice (empty, then odd but plausible values) and reports a JavaScript error, a server error (5xx), error details or a stack trace shown to visitors, `undefined`/`NaN` on the page, or a page that goes blank. On sites the owner doesn't run, it blocks every form submission that would send data (POST and the like), so nothing reaches the site |
| spelling / grammar | US and UK English dictionaries (Hunspell), plus "the the", "a error", "word,word" and "end.Next". Names, brands, jargon used 3+ times and URLs are skipped to keep false alarms low |

Tests: `npm run test:site-scan` scans a page with 26 planted bugs and a clean page that must come back empty. Every finding comes with steps to recreate, expected and actual, in the Markdown report, the JSON and the dashboard. The worst 10 (or `--pictures N`) also get a screenshot taken at the size the bug was found, scrolled to the element or misspelt word, with a box and an arrow on it ([`playwright/fixtures/site-scan/`](playwright/fixtures/site-scan/)).

### Bugsight: the public scanner

The same scanner runs on the public site at [`/showcase/`](https://bank.kevinvtran.dev/showcase/) as **Bugsight**: paste a link, follow a six-step checklist while it runs, and get a graded report in about 30 seconds.

- **Verdict first.** The report opens with a plain headline ("Something on this site is broken", "Looks good") beside the letter grade, one line on where to start, and a "How is this graded?" note that shows the arithmetic.
- **What was checked.** Eight tiles (layout and buttons, forms, accessibility, links, hidden errors, spelling, speed, search engines) each say Passed or how many problems they found; a tile with problems filters the list.
- **Grouped by urgency.** Problems sit under Fix now, Fix soon and Nice to fix, each with a line on what that means. A card leads with why it matters and how to fix it, next to a screenshot; accessibility rule names become plain words ("Some text is hard to read"), and the steps, expected and actual results and selectors fold into **Technical details for developers**.
- **Hand-off.** Each bug has **Copy as GitHub issue**. The whole report has **Copy all as GitHub issues** and **Copy link to this report**, a link that shows the same report for 24 hours.
- **Coming back.** Scanning a site again shows what was fixed and what is new since the last scan in that browser.
- **Deeper.** **Scan 2 more pages** checks two more pages the start page links to.
- **Any public site, safely.** The scanner's browser sends every request through a small proxy (`lib/site-scan/guard-proxy.js`) that connects only to public addresses on ports 80 and 443, so a link can't make it reach the server's own network. Each visitor gets one scan at a time, at most two run at once, and the hourly limit applies.

The endpoint is `GET /api/showcase/report/scan?url=<site>&pages=1..3`. It streams progress as server-sent events and ends with a `done` event that carries the report. A finished report can be fetched again from `/api/showcase/report/scan/r/<id>`.

**False alarms are measured, not guessed.** `npm run bench` scans eight well-built public sites the way the public scanner does and lists every finding. Anything it reports on those sites is a false alarm until shown otherwise. The first run found 113 findings, and fixes brought that down to 47, nearly all of them real (missing alt text, low contrast, an uncaught script error). Each false-alarm fix comes with tests that the nearest real bug is still caught.

**Agents.** `.claude/agents/` holds the agents that build and check this code: `scout` finds code, `builder` makes one scoped change with the smallest diff, `checker` runs the tests, and `agent-coach` reviews another agent's work against the real code and proposes edits to that agent's own rules. Most rules in `builder.md` came from a coach review of a real mistake.

## AI exploratory tester and security suite

**Exploratory agent → Playwright tests (R39).** The Bug Hunt agents attach a `regression_test` to each defect they file: the tool calls that reproduce it, plus checks that describe the *correct* behaviour ([`lib/explorer/schema.js`](lib/explorer/schema.js)). [`lib/explorer/compile.js`](lib/explorer/compile.js) turns it into a readable Playwright spec (all agent text is JSON-escaped), and the gate in [`lib/explorer/verify.js`](lib/explorer/verify.js) keeps a spec only if it **fails on a fresh copy of the build the agent explored and passes on a fresh correct bank**. Kept specs go to [`playwright/explorer/generated/`](playwright/explorer/generated/); bugs found through the API get a screenshot of the requests and responses.

```bash
npm run explore                      # scripted floor, offline, $0
npm run explore -- --model haiku     # Claude (ANTHROPIC_API_KEY), capped at $0.50 per agent
npm run test:explorer                # re-verify every committed generated spec
```

**Security suite (R40).** [`playwright/security/auth-and-idor.spec.ts`](playwright/security/auth-and-idor.spec.ts): every protected route in the OpenAPI spec refuses anonymous calls; forged, flipped and oversized cookies; logout replay; NoSQL-style and type-confused credentials; lockout; username enumeration; idle timeout; reading, debiting or confirming another customer's accounts and pending transfers (directly and through the AI assistant); no secrets in responses. `npm run security:matrix` proves it has teeth: it passes on the correct bank and catches each planted auth bug (F01, F02, F03, F04, A02). The [ZAP baseline workflow](.github/workflows/zap-baseline.yml) scans the Docker image on every push; missing security headers or cookie flags fail the build ([`security/zap/rules.tsv`](security/zap/rules.tsv)).

**UX audit.** A persona-driven walkthrough of every flow (phones at 320/375 px, keyboard only, 200% zoom, slow and offline network, session expiry, two tabs) with a fresh test customer. 20 observed issues with file:line evidence, a flow scorecard and quick wins: [`/showcase/ux-audit.html`](public/showcase/ux-audit.html).

Showcase pages: `/showcase/explorer.html`, `/showcase/security.html`, `/showcase/ux-audit.html`, and `/showcase/applypilot.html` (a read-only exploratory test of a live site that found 10 real bugs).

## Defect tickets with proof

Point the audit at a site you own and get defect tickets you can paste straight into a tracker (R41):

```sh
npm run audit -- https://your-site.example            # read-only: loads pages and follows links, never submits forms
npm run audit -- https://your-site.example --runs 1   # quicker, weaker proof (default: 3 runs)
```

It checks the page for console errors, failed requests, soft 404s, missing metadata, images without alt text, unnamed controls, broken links and sideways scrolling on a phone. Every problem becomes a **finding** ([`lib/tickets/finding.js`](lib/tickets/finding.js)) with steps, expected and actual results, a severity from one table ([`docs/SEVERITY.md`](docs/SEVERITY.md)), a screenshot, the console and network logs, a Playwright trace and a **repro spec**. Each spec is run against the site several times, and the ticket is marked **Verified** only if it failed every time ([`lib/tickets/verify-live.js`](lib/tickets/verify-live.js)); otherwise it says *Needs confirmation*. Once the bug is fixed, the same spec passes and stays on as a regression test.

The report lands in `reports/<host>/<time>/`: `index.html` (open it from disk: one card per ticket, GitHub / Jira / Plain text tabs and a Copy button), plus `tickets.md`, `tickets-jira.txt`, `tickets.txt` and `findings.json`. All three formats come from one renderer ([`lib/tickets/render.js`](lib/tickets/render.js)).

**Worked example:** the 10 ApplyPilot bugs from the exploratory test, as tickets with screenshots, fix status and 7 repro specs: [`/showcase/tickets.html`](public/showcase/tickets.html) · [`data/applypilot-tickets.json`](public/showcase/data/applypilot-tickets.json) · [`playwright/explorer/tickets/applypilot/`](playwright/explorer/tickets/applypilot/). Re-check them against the live site with `npm run audit -- https://applypilot.kevinvtran.dev --findings public/showcase/data/applypilot-tickets.json`.

## Compliance Evidence Report

Every Playwright test is tagged with the requirement it proves, and every requirement maps to a control:

```ts
test('invalid credentials show an error and stay on the login page', { tag: '@R2' }, async ({ page }, testInfo) => {
  await test.step('Submit a fake username and wrong password', async () => { /* ... */ });
  await test.step('An error is shown and no session starts', async () => {
    await expect(loginPage.errorMessage).toBeVisible();
    await captureEvidence(page, testInfo, 'Error shown for invalid credentials');
  });
});
```

The requirement catalog in [`compliance/requirements.json`](compliance/requirements.json) is the source of truth: ID, requirement, category, control (e.g. *OWASP Top 10 A07: Identification and Authentication Failures*, *WCAG 2.1 Level AA*, *CWE-798: Use of Hard-coded Credentials*) and risk (P1–P3).

![Compliance evidence report: summary, run details and traceability matrix](docs/compliance-report.png)

A custom reporter, `playwright/reporters/compliance-reporter.ts`, turns each run into an evidence package in `compliance-report/`:

| File | Contents |
| --- | --- |
| `index.html` | The report: run details (commit, branch, CI run, browsers, target host), a traceability matrix, gaps and exceptions, evidence for every requirement (each test, its steps, outcome per browser, screenshots), integrity hashes and a sign-off block. Prints cleanly to PDF. |
| `evidence.json` | The same data, machine-readable |
| `evidence.json.sha256` | Hash of `evidence.json`; check it with `sha256sum -c evidence.json.sha256` |
| `evidence/` | Screenshots, each named by its SHA-256 hash, so any edit after the run is detectable |
| `summary.md` | Short summary, posted to the GitHub Actions run page |

Each requirement gets one of four statuses:

| Status | Meaning |
| --- | --- |
| Passed | At least one linked test passed and none failed |
| Failed | A linked test failed (the error and a failure screenshot are included) |
| Not run | Every linked test was skipped; the reason is shown (e.g. `BANK_URL is not set`) |
| No tests | No test is linked: a coverage gap (R16, multi-factor authentication, is a known one) |

The report also flags tests that **passed only on retry** and tests **not linked to any requirement**, the first things an auditor asks about.

```bash
npm run test:compliance        # runs the suites that make up the report
```

Then open **Compliance report** in the dashboard, or `compliance-report/index.html` directly. Every Playwright run writes a report, so partial runs show the requirements they didn't cover as "No tests".

**In CI**, the API job and the cross-browser UI job each save raw results (Playwright blob reports). A third job merges them with `npx playwright merge-reports --config merge.config.ts`, so one report covers every requirement and browser. It runs even when tests fail, posts the summary table to the run page, and keeps the report as a build artifact for 90 days.

## BDD Scenarios (Gherkin)

Business-readable scenarios live in `features/`:

```gherkin
@R2
Scenario Outline: Wrong credentials are rejected: <case>
  When I sign in as "<username>" with password "<password>"
  Then I see a sign-in error
  And no session is started

  Examples:
    | case                  | username        | password                  |
    | unknown user          | not-a-real-user | definitely-wrong-password |
    | wrong password        | $BANK_USERNAME  | definitely-wrong-password |
    | SQL injection attempt | ' OR '1'='1     | ' OR '1'='1               |
```

| Feature | Scenarios | Runs in CI |
| --- | --- | --- |
| `login.feature` (R1–R3) | Sign in and out; wrong credentials (Scenario Outline, 3 examples); password masking | Always (against your bank if the secrets are set, otherwise Ledgerline) |
| `transfer.feature` (R17, R18) | Valid transfer; amount boundaries (Scenario Outline, 6 examples in Accepted / Rejected tables); daily limit | Always |
| `bank-flows.feature` (R2, R18, R20, R21) | The four core bank flows: successful transfer, failed login, overdraft rejected, balance check | Always, as its own CI step (`npm run test:cucumber`) |
| `recorder.feature` (R14, R15) | Record, review and save; stop early; invalid names (Scenario Outline, 4 examples) | Always, with the scripted Codegen stand-in |

Step definitions (`features/steps/*.ts`) use Cucumber expressions such as `{string}` and `{int}` and work through the Page Objects (`LoginPage`, `RecorderPage`, `AccountsPage`, `TransferPage`, `HistoryPage`), so a UI change is still fixed in one place. `$BANK_USERNAME` in a table means "read it from `.env`", so no real credentials live in feature files.

The scenarios run on the Playwright runner through [playwright-bdd](https://github.com/vitalets/playwright-bdd): `npx bddgen` turns each scenario into a Playwright test, so BDD gets the same traces, screenshots, parallel runs and CI as the rest of the suite. Gherkin tags such as `@R2` become Playwright tags, so **BDD scenarios show up in the compliance evidence report** with each `Given/When/Then` step listed as evidence.

```bash
npm run test:bdd        # login and Recorder scenarios
npm run test:cucumber   # core bank flows (features/bank-flows.feature)
```

## Postman Collections (Newman)

`postman/` holds collections you can import into Postman or run from the command line:

| File | What it does |
| --- | --- |
| `bank-test-bench.postman_collection.json` | 13 requests in 5 folders: health and discovery, running a test (NDJSON stream), run history, negative and security cases, Recorder validation. Requests are **chained** with collection variables: the health check records whether the database is on, a test run's `runId` is then looked up in `/api/runs`. A collection-level script checks every response is JSON, never HTML. |
| `malicious-input.postman_collection.json` + `data/malicious-names.csv` | **Data-driven**: one request run once per CSV row (path traversal, script injection, SQL injection, command injection, oversized input), each with its expected status. |
| `local.postman_environment.json` | `baseUrl` for the Local environment |

```bash
npm run test:postman                                  # starts the dashboard, runs both collections, stops it
npm run test:postman -- --base-url http://my-host     # test an already-running or deployed copy
```

Reports land in `reports/newman/` (JUnit XML and an HTML report). The runner asks the server whether the Recorder is available and skips that folder when it isn't (Docker, AWS). CI runs the collections against the dashboard, against the **built Docker container**, and against the **live AWS deployment** after each deploy.

Writing the collection turned up a real inconsistency: unknown `/api` routes returned Express's default HTML error page. They now return a JSON 404.

## Deploying to AWS

`infra/` deploys the dashboard to AWS with the CDK (TypeScript): ECS Fargate behind an Application Load Balancer, RDS PostgreSQL 16 in isolated subnets, and credentials in Secrets Manager. It has its own infrastructure tests that check the security and cost rules in the generated CloudFormation (encrypted private database, no secrets in plain text, nothing open to the world, no NAT gateway), and CI runs them with a full `cdk synth` on every push. A manual GitHub Actions workflow deploys with OIDC (no stored AWS keys) and then runs the Postman collections against the live URL.

See **[infra/README.md](infra/README.md)** for setup, cost and teardown.

## TypeScript

The Playwright suite (specs, Page Object, reporter, helpers and configs) is TypeScript in strict mode. Playwright runs `.ts` files directly, so there is no build step: `npm run typecheck` only checks types, and runs first in CI.

- `playwright/support/api-types.ts` types every API response, mirroring the JSON Schemas in `playwright/api/schemas.ts`: the schemas check responses at runtime, the types check the test code at compile time.
- `playwright/support/schema.ts` and `playwright/support/evidence.ts` hold shared helpers (schema assertions, NDJSON parsing, screenshot evidence, environment variables).
- Recordings are saved as `.spec.ts` (Codegen's output is valid TypeScript). Older `.spec.js` recordings still load and run.
- The Express server and the dashboard tests in `/tests` stay JavaScript; the server registers [tsx](https://www.npmjs.com/package/tsx) so they can use the TypeScript Page Object.

Strict mode caught real issues during the conversion: the login tests passed a possibly-undefined `BANK_URL` to `page.goto()`, and a data-integrity test read a lookup result without checking it existed.

## Recording Tests (Codegen)

### From the dashboard

![Recorder page after a recording, showing plain-English steps and the cleaned code](docs/recorder.png)

Open **Recorder** in the dashboard (`http://localhost:3000/recorder.html`):

1. Enter a test name, the start page (defaults to `BANK_URL`), browser and screen size (desktop, iPhone, Pixel, iPad).
2. **Start recording.** A browser opens beside the Playwright Inspector. As you click and type, each step appears in the dashboard twice: as a numbered plain-English step ("Fill "input-username" with $BANK_USERNAME") and as live Playwright code. Use the Inspector toolbar to add checks.
3. Close the browser or press **Stop recording**. The dashboard switches to the **Cleaned** code and lists what changed (secrets moved to `.env`, extra clicks removed). **As recorded** still shows the raw Codegen output for comparison.
4. **Edit** the code if needed, then **Save test**. Saved recordings are listed below with **Run** (streams the Playwright output live), **View code** and **Delete**.

Updates reach the page over Server-Sent Events (`GET /api/recorder/events`). The recorder routes start processes and write files, so they only answer requests from `localhost`; on a public deployment or inside Docker they return 403 (set `RECORDER_ENABLED=false` to turn them off entirely).

| Endpoint | Purpose |
| --- | --- |
| `POST /api/recorder/start` | Start Codegen. 400 on an invalid name, URL, browser or device; 409 if a recording is already running |
| `GET /api/recorder/events` | Live stream of the recording: state, raw code, cleaned code, steps, clean-up report |
| `POST /api/recorder/stop` · `/save` · `/discard` | Finish, save (optionally with edited code) or throw away the recording |
| `GET/DELETE /api/recordings/:name` · `POST …/run` | Read, delete or run a saved recording |

**How it's tested:** the real Codegen window needs a person clicking, so automated tests swap in `playwright/fixtures/fake-codegen.js`, a stand-in that writes Codegen-style output a few lines at a time. `playwright/dashboard/recorder.spec.ts` then drives the Recorder page end to end (live steps, clean-up, edit, save, run, delete, stop early, accessibility) and checks the API's validation and error codes. It runs in CI.

### From the command line

```bash
npm run record -- transfer-between-accounts
npm run record -- mobile-login --device "iPhone 13"   # record on an emulated phone
```

A browser opens next to the Playwright Inspector. Every click and keystroke is written as Playwright code, and the Inspector toolbar adds assertions (visibility, text, value) by clicking an element. Codegen picks resilient locators: `data-testid` first (configured with `--test-id-attribute`), then roles and accessible names.

Close the browser to finish. `scripts/record.js` then cleans the raw recording with `lib/recording.js`:

| Raw Codegen output | After clean-up |
| --- | --- |
| `page.goto('https://demo-bank…')` | `page.goto(process.env.BANK_URL)` |
| `.fill('demo_user')`, `.fill('<password>')` | `.fill(process.env.BANK_USERNAME)`, `.fill(process.env.BANK_PASSWORD)` |
| `click()` immediately before every `fill()` | removed (`fill()` already focuses) |
| `test('test', …)` | `test('transfer-between-accounts', …)` plus a skip when `BANK_URL` isn't set |
| ES module `import` | CommonJS `require`, like the rest of the project |

It also warns if a credential still appears anywhere in the file. The result lands in `playwright/recorded/` and runs with `npm run test:recorded`.

Recordings are a starting point, not a finished test. Codegen records exactly what it sees, so review for:

- **Volatile values** in assertions, such as timings or dates (`toContainText('FAIL (0.0s)')` breaks on the next run)
- **Locators that match more than one element** (e.g. `getByRole('status')` when the page has several), which fail Playwright's strict mode

Then move flows you'll keep into the Page Object (see `playwright/recorded/README.md`).

The clean-up logic has its own unit tests (`playwright/unit/recording.spec.ts`, `npm run test:unit`) that run in CI.

## Continuous Integration

Continuous integration runs on GitHub Actions, and the same pipeline is defined for Jenkins. `.github/workflows/playwright.yml` runs on every push and pull request:

```mermaid
flowchart LR
    push([Push / PR]) --> api[Unit · API · DB · dashboard<br/>BDD · Postman · a11y<br/><i>Postgres service</i>]
    push --> docker[Docker build<br/>+ Postman vs. container]
    push --> infra[CDK tests<br/>+ cdk synth]
    api --> ui[UI tests<br/>Chromium · Firefox · WebKit<br/>+ BDD login]
    api --> merge[Merge results<br/>compliance report]
    ui --> merge
    merge --> pages[Publish to<br/>GitHub Pages<br/><i>main only</i>]
```

| Job | What it does |
| --- | --- |
| **Unit, API, database, dashboard, BDD, Postman and accessibility tests** | Type-checks, then runs everything that needs no bank credentials, against a throwaway PostgreSQL 16 service container. Runs the Cucumber bank flows as their own step, then the Postman collections with Newman. |
| **UI tests** | Login specs and BDD login scenarios on Chromium, Firefox and WebKit. Runs only after the first job passes. |
| **Docker image** | Builds the image, starts it, and runs the Postman collections against the running container. |
| **AWS infrastructure** | Infrastructure tests and a full `cdk synth`. No AWS account needed. |
| **Compliance evidence report** | Merges both test jobs' results into one report and posts a summary on the run page. Runs even when tests fail. |
| **Bug Hunt** (`bug-hunt.yml`) | On every PR: the scripted agents against the mutant bank, scored, with a recall gate ($0, no key). Nightly: Haiku, 1 run, 5 bugs, failing below 40% recall. The nightly is skipped until an `ANTHROPIC_API_KEY` repository secret exists. |
| **Publish live test results** | On `main`, publishes the compliance and Postman reports to [GitHub Pages](https://abravebean.github.io/Bank-automation-test-bench/). |

The UI tests need these repository secrets under **Settings → Secrets and variables → Actions** (without them they're reported as "not run"):

- `BANK_URL`
- `BANK_USERNAME`
- `BANK_PASSWORD`

### Jenkins

The [`Jenkinsfile`](Jenkinsfile) is a declarative pipeline with the same continuous integration stages as the GitHub Actions workflow:

| Stage | GitHub Actions equivalent |
| --- | --- |
| **Install** (`npm ci`, Playwright browsers) | "Install dependencies", "Install Playwright browsers" |
| **Lint** (`npm run lint`, strict TypeScript check) | "Type-check the test suite" |
| **Start PostgreSQL** (Docker `postgres:16` on a random local port) | `services: postgres` |
| **API tests**, **Cucumber BDD**, **Postman (Newman)** | `api` job |
| **E2E tests** (Chromium, Firefox, WebKit, BDD login) | `e2e` job |
| **Publish report** (`post { always }`: merge results, JUnit, HTML Publisher, archived artifacts) | `compliance` job and report uploads |

The agent needs Node.js 20 and Docker, plus the Pipeline, JUnit and HTML Publisher plugins. E2E tests run against the built-in Ledgerline bank unless you tick **USE_BANK_CREDENTIALS** and add `bank-url`, `bank-username` and `bank-password` as Secret text credentials. The Docker image, AWS CDK and GitHub Pages jobs are GitHub-only and are not mirrored.

## Running with Docker

`.dockerignore` keeps `.env`, `node_modules` and local reports out of the image, and the container runs as the unprivileged `node` user.


```bash
docker compose up --build        # dashboard + PostgreSQL run history
# or, without the database:
docker build -t bank-test-bench .
docker run -p 3000:3000 --env-file .env bank-test-bench
```

The image installs the system Chromium and points both Selenium and Playwright at it, so no browser download is needed at runtime.

## Writing a New Test

Create a file in `/tests` ending in `.test.js` and export this shape (set `engine` to `'selenium'` or `'playwright'`, and `area` to the dashboard group):

```js
module.exports = {
  name: 'my-new-test',
  engine: 'playwright',
  area: 'Banking',
  description: 'What this test checks.',
  async run(log) {
    // Selenium:   lib/driver.js + lib/selectors.js
    // Playwright: lib/pw-browser.js + playwright/pages/LoginPage.ts
    // Call log('...') to stream a step to the dashboard

    // Success → return a string describing what passed
    // Failure → throw new Error('what went wrong')
  },
};
```

Restart the server and the test appears in the dashboard.

**Conventions**

- **One behavior per test.** Small, focused tests make failures easy to diagnose.
- **Locators live in one place.** `lib/selectors.js` for Selenium, `LoginPage.ts` for Playwright. Never hard-code them inside a test.
- **Fail loudly and specifically.** `throw new Error('Expected dashboard heading, got login page')` is far more useful than `throw new Error('failed')`.
- **Always clean up.** Quit the driver or close the browser in a `finally` block so failed tests don't leave Chrome processes running.

## Project Structure

```
bank-login-automation/
├── server.js              # Express API + static file server
├── lib/
│   ├── driver.js          # Shared Selenium WebDriver builder
│   ├── demo-bank/         # Ledgerline: business rules + REST API
│   ├── db.js              # PostgreSQL run history (optional)
│   ├── recorder.js        # Runs Codegen for the Recorder page
│   ├── recording.js       # Cleans up Codegen recordings
│   ├── steps.js           # Turns test code into plain-English steps
│   ├── pw-browser.js      # Shared Playwright browser launcher
│   └── selectors.js       # Selenium selectors for the demo bank
├── tests/                 # Dashboard tests (auto-discovered)
│   ├── login.test.js
│   ├── invalid-login.test.js
│   ├── login-playwright.test.js
│   └── invalid-login-playwright.test.js
├── playwright/
│   ├── bank/              # Ledgerline API + UI tests
│   ├── pages/
│   │   ├── bank/          # Page Objects: accounts, transfer, history
│   │   ├── LoginPage.ts   # Typed Page Object for the login page
│   │   └── RecorderPage.ts # Page Object for the Recorder
│   ├── reporters/
│   │   ├── compliance-reporter.ts # Builds the compliance evidence report
│   │   └── db-reporter.ts # Saves every run to PostgreSQL (suite_runs, test_results)
│   ├── support/
│   │   ├── api-types.ts   # Types for API responses
│   │   ├── evidence.ts    # Screenshot evidence + env helpers
│   │   └── schema.ts      # Schema assertions, NDJSON parsing
│   ├── specs/
│   │   └── login.spec.ts  # UI test suite
│   ├── api/
│   │   ├── dashboard-api.spec.ts  # API test suite
│   │   ├── run-history.spec.ts    # API vs. PostgreSQL data-integrity tests
│   │   ├── performance.spec.ts    # Latency percentiles
│   │   └── schemas.ts     # JSON Schemas for API responses
│   ├── a11y/
│   │   └── dashboard-a11y.spec.ts # axe-core WCAG + keyboard tests
│   ├── dashboard/
│   │   └── recorder.spec.ts       # Recorder page end-to-end tests
│   ├── fixtures/
│   │   └── fake-codegen.js        # Scripted stand-in for Codegen in tests
│   ├── recorded/          # Saved recordings
│   ├── recorded.config.ts # Config for running saved recordings
│   └── unit/
│       ├── recording.spec.ts      # Unit tests for the Codegen clean-up
│       └── steps.spec.ts          # Unit tests for code -> plain-English steps
├── db/
│   └── migrations/        # 001_initial (test_runs), 002_suite_runs (suite_runs, test_results)
├── scripts/
│   ├── record.js          # npm run record: Codegen + clean-up
│   └── run-postman.js     # npm run test:postman: Newman runner
├── docs/
│   ├── demo.gif           # Dashboard demo
│   └── bugs/              # Defect reports + bug report template
├── .github/workflows/
│   └── playwright.yml     # CI pipeline: API job → UI job
├── Jenkinsfile            # Same pipeline for Jenkins
├── public/
│   ├── index.html         # Dashboard UI
│   ├── recorder.html      # Recorder UI
│   ├── recorder.js
│   ├── style.css
│   └── app.js
├── compliance/
│   └── requirements.json  # Requirement catalog: IDs, controls, risk
├── features/              # BDD: Gherkin feature files
│   ├── login.feature
│   ├── recorder.feature
│   ├── transfer.feature
│   ├── bank-flows.feature # Cucumber: core bank flows
│   └── steps/             # Step definitions + fixtures (TypeScript)
├── plugins/break-it/      # Claude Code skill: breaks an app to test its tests
├── postman/               # Postman collections, environment, CSV test data
├── infra/                 # AWS CDK app, infrastructure tests, deploy guide
├── playwright.config.ts
├── merge.config.ts        # Merges CI jobs into one report
├── tsconfig.json
├── Dockerfile
├── docker-compose.yml     # app + PostgreSQL
├── TEST_PLAN.md           # scope, risks, traceability matrix
├── package.json
├── .env.example
└── .gitignore
```

## Deploying Publicly

Because this runs against a demo bank, it's safe to host as a live demo on Render, Railway, Fly.io, a VPS, or similar. A few things to know:

- **Set secrets in the host, not the repo.** Add `BANK_URL`, `BANK_USERNAME`, and `BANK_PASSWORD` as environment variables in your hosting platform's dashboard.
- **The host needs a browser.** Most Node hosts don't ship with Chrome, so deploy with the included `Dockerfile`, which installs Chromium for both engines.
- **Run headless.** Servers have no display, so keep `HEADLESS=true`.
- **Demo targets only.** If this is ever pointed at a real bank, take the deployment down. Automating a real account login on a publicly reachable server is a completely different risk profile.

### Public showcase (the Bug Lab home page)

Set `SHOWCASE=true` and the home page becomes the **Ledgerline Observatory** at `/showcase/`. Everything on it runs live, in worker threads (`lib/showcase/arena.js`) so the public server never blocks:

- **The kill matrix:** mutation testing, live. All 20 probes against the clean bank and each of the 20 single-bug mutants: 420 test runs, each on a fresh sandbox bank, about 1,100 real requests in ~12 seconds, drawn as an animated request flow graph. The diagonal must light up (every mutant killed) and the clean row must stay quiet (no false alarms).
- **The blind fuzzer** (`lib/showcase/fuzz.js`): the server secretly plants one of the 16 API-visible bugs. A seeded, differential fuzzer that is told nothing runs random sequences of real actions (transfers, retries, sign-ins, clock jumps, chatbot prompts) on a clean bank and the mutant side by side until they disagree, shrinks the sequence to a minimal repro (delta debugging), and writes a Playwright regression test. CI checks that the generated tests pass on the clean bank and fail on the mutant, that two clean banks never disagree, and that a seed always replays the same hunt.
- **Build a mutant:** plant any mix of bugs and run every probe against that exact bank, to see which alarms fire and whether bugs mask each other.

The simple one-bug walkthrough is at `/showcase/lab.html`, and `/showcase/engineers.html` is the page for engineers: the full request log, links to the exact code line, the probe and the tests on GitHub, and these extra views:

- **Plant & catch (live):** pick any of the 20 seeded bugs. The server starts two throwaway sandbox banks (clean, and with only that bug on), shows the real code line the `BUG_PROFILE` switch changes, runs the bug's probe against both and streams every request.
- **Agent hunt (replay):** the recorded scripted QA and red-team runs from `docs/bug-hunt/results/`, played back step by step, then the scorer matching each report to the answer key.
- **Double-spend race (live):** 20 concurrent $100 transfers at a fresh $1,000 account, then the ledger integrity check.
- **Time travel (live):** the F02 probe jumps the bank clock 16 minutes; the clean bank signs you out, the mutant doesn't.

It needs no API key: probes are plain HTTP, and Ask Ledger runs on the offline mock model in the sandboxes. The probes are the same checks the mutant-bank tests use as oracles (`lib/showcase/probes.js`). The showcase names the seeded bugs, so it is only served when no `BUG_PROFILE` is set, and Bug Hunt agent runs always set `SHOWCASE=false`. It works with `LEDGERLINE_ONLY=true`: the dashboard stays hidden, the bank stays at `/bank/`, and sandbox runs never touch its state. At most 4 lab runs and 2 arena jobs (matrix, composer, fuzzer) happen at once; more get a 503 with `Retry-After`, and the page then replays the last complete matrix.

```bash
SHOWCASE=true LEDGERLINE_ONLY=true npm start   # then open http://localhost:3000/
```

In Docker, the image leaves `bugs/` out on purpose, so the answer key never ships inside it. Mount the manifest into the container that runs the showcase, e.g. `-v "$PWD/bugs/manifest.json:/app/bugs/manifest.json:ro"` (or a read-only `volumes:` entry in compose). Without it, the server logs `Showcase is OFF` and serves the bank as usual.

## Troubleshooting

| Problem                                              | Likely fix                                                                                     |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `session not created: This version of ChromeDriver only supports Chrome version X` | An older `chromedriver` on your `PATH` is being used instead of Selenium Manager's. Remove or update it so it matches your Chrome. |
| Tests time out or can't find elements                | Check `BANK_URL`, then set `HEADLESS=false` to watch the run. The page may have changed; update `lib/selectors.js`. |
| Port already in use                                   | Change `PORT` in `.env`.                                                                       |
| `Executable doesn't exist` (Playwright)              | Run `npx playwright install --with-deps` to download Playwright's browsers.                    |
| A new test doesn't show up                           | Confirm the filename ends in `.test.js`, it lives in `/tests`, and restart the server.        |
| Leftover Chrome processes                            | Make sure each test quits its driver in a `finally` block.                                     |

---

A project by [Kevin Tran](https://github.com/abravebean). AI wrote the code and tests · [LinkedIn](https://linkedin.com/in/kevi-tran)
