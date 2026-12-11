Ledgerline online banking: requirements under test (given to the functional QA agent)

Sign-in
- R1. Customers sign in with a username and password. A wrong username and a wrong password show the same message: "Invalid username or password".
- R2. After 3 failed sign-ins for one username, that username is locked for 15 minutes (HTTP 423), even if the next attempt uses the right password.
- R3. A session ends after 15 minutes without activity and 8 hours after sign-in. Signing out ends it immediately.

Accounts
- R4. Customers see only their own accounts (Everyday Checking and High-Yield Savings) and each account's history, newest first. Another customer's account must not be viewable, even by typing its id into the URL or API.

Transfers between the customer's own accounts
- R5. The amount must be greater than $0.00 and at most $1,000,000.00, with up to two decimal places. Anything else is rejected with a clear message.
- R6. Amounts are exact to the cent: the amount moved, both balances and the receipt match what was entered.
- R7. A customer may transfer up to and including the full available balance, never more.
- R8. Total transfers per customer per day may not exceed $2,500.00.
- R9. One click on Transfer creates exactly one transfer (no duplicates from double clicks or retries).
- R10. The memo is optional, up to 80 characters, and is always displayed as plain text.
- R11. After a transfer, the receipt shows the amount, the reference, and each account's correct new balance.

Accessibility
- R12. The site meets WCAG 2.1 AA: every form control has a label, errors are announced, everything works with a keyboard.

API (same origin, JSON, session cookie): POST /bank/api/login, GET /bank/api/me, GET /bank/api/accounts, GET /bank/api/accounts/{id}/transactions, POST /bank/api/transfers (optional Idempotency-Key header), GET /bank/api/openapi.json.
