# Cucumber / BDD: the four core Ledgerline flows, written in Gherkin.
# Runs against the built-in Ledgerline demo bank (no secrets needed):
#   npm run test:cucumber
# Step definitions: features/steps/bank-flows.steps.ts (plus the shared transfer and balance
# steps in features/steps/bank.steps.ts). They drive the same Page Objects as the
# Playwright specs: LoginPage, AccountsPage, TransferPage and HistoryPage.
# Each scenario gets its own fresh customer, so scenarios run in parallel safely.
@cucumber
Feature: Core banking flows
  As a Ledgerline customer
  I want to sign in, check my balances and move money safely
  So that I can manage my accounts without surprises

  Background:
    Given a Ledgerline customer with "$1,000.00" in checking and "$5,000.00" in savings

  @R18
  Scenario: Successful transfer
    Given I have signed in as that customer
    When I transfer "200.00" from checking to savings
    Then the transfer succeeds
    And my checking balance is "$800.00"
    And my savings balance is "$5,200.00"

  @R2 @R20
  Scenario: Failed login
    Given I am on the Ledgerline sign-in page
    When I sign in as that customer with a wrong password
    Then I see the sign-in error "Invalid username or password"
    And no session is started

  @R18
  Scenario: Overdraft rejected
    Given I have signed in as that customer
    When I transfer "1500.00" from checking to savings
    Then I see "Insufficient funds"
    And my checking balance is "$1,000.00"
    And my savings balance is "$5,000.00"

  @R21
  Scenario: Balance check
    Given I have signed in as that customer
    Then my checking balance is "$1,000.00"
    And my savings balance is "$5,000.00"
    And the checking history shows an available balance of "$1,000.00"
