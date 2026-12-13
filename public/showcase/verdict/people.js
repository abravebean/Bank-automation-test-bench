// 15 hand-picked test people. Each one tests one thing ("tests").
// All made up. SSNs start with 900: that range is never issued to real people.
(function () {
  const P = (name, ssn, tests, creditScore, monthlyIncome, monthlyDebt, cardBalance,
    currentLimit, onTimeMonths, late6mo, accountMonths) =>
    ({ name, ssn, tests, creditScore, monthlyIncome, monthlyDebt, cardBalance,
      currentLimit, onTimeMonths, late6mo, accountMonths });

  const PEOPLE = [
    P("Maya Brooks", "900-14-2231", "Happy path: top tier", 780, 7000, 1400, 1000, 5000, 36, 0, 48),
    P("Dev Shah", "900-21-7740", "DTI exactly 60% is allowed", 720, 5000, 3000, 1000, 4000, 30, 0, 40),
    P("Lena Ortiz", "900-33-1058", "DTI 61% is declined", 720, 5000, 3050, 1000, 4000, 30, 0, 40),
    P("Sam Carter", "900-41-6623", "Late payment is declined", 740, 6000, 1200, 500, 5000, 30, 1, 40),
    P("Ivy Chen", "900-52-3390", "Account 5 months is declined", 760, 6000, 1200, 200, 2000, 5, 0, 5),
    P("Ben Ali", "900-58-9012", "Account exactly 6 months is allowed", 760, 6000, 1200, 200, 2000, 6, 0, 6),
    P("Rosa Diaz", "900-63-4471", "Score 599 is declined", 599, 6000, 1200, 500, 5000, 30, 0, 40),
    P("Omar Haddad", "900-67-2205", "Score exactly 600 gets 10 points", 600, 8000, 1600, 500, 5000, 30, 0, 40),
    P("Grace Kim", "900-72-8164", "Usage 29.6% must get 20 points", 710, 5200, 1040, 1184, 4000, 30, 0, 36),
    P("Theo Nguyen", "900-75-5530", "Usage exactly 50%, on-time exactly 24", 690, 5000, 1000, 2500, 5000, 24, 0, 30),
    P("Nora Patel", "900-81-3307", "Exactly 60 points qualifies", 660, 4000, 800, 1213, 3000, 24, 0, 30),
    P("Leo Martin", "900-84-7718", "50 points is not enough", 640, 4000, 800, 600, 3000, 12, 0, 20),
    P("Zara Lee", "900-88-2046", "Income cap limits the increase", 780, 3000, 600, 800, 8000, 36, 0, 48),
    P("Eli Brown", "900-91-6652", "$3,355 must round DOWN to $3,300", 700, 4500, 900, 1220, 3050, 12, 0, 18),
    P("Ava Wilson", "900-96-1189", "Already at the cap: no increase", 760, 2000, 400, 600, 6000, 30, 0, 40),
    P("Kai Turner", "900-17-5520", "Score exactly 750 gets 40 points", 750, 6000, 1200, 1000, 5000, 30, 0, 40),
    P("Mia Romero", "900-26-8841", "Score exactly 650 gets 20 points", 650, 6000, 1200, 1000, 5000, 30, 0, 40),
    P("Jon Park", "900-37-2290", "Usage exactly 30% gets 10 points", 720, 6000, 1200, 1500, 5000, 30, 0, 40),
    P("Sara Quinn", "900-44-6013", "Usage 50.4% must get 0 points", 760, 6000, 1200, 2520, 5000, 30, 0, 40),
    P("Raj Iyer", "900-55-3378", "On-time 23 months gets 10 points", 720, 6000, 1200, 1000, 5000, 23, 0, 30),
    P("Amy Fox", "900-66-9104", "On-time 11 months gets 0 points", 760, 6000, 1200, 1000, 5000, 11, 0, 11),
    P("Hugo Bell", "900-79-4467", "Income $4,999 gets 10 points", 720, 4999, 1000, 1000, 5000, 30, 0, 40),
  ];

  // Hand-checked answers, worked out on paper, separately from rules.js.
  // The self-check compares the tester's own math to these. (Have an analyst confirm them in Excel.)
  const GOLDEN = {
    "Maya Brooks": "Approved: $5,000 → $6,500", "Dev Shah": "Approved: $4,000 → $5,200",
    "Lena Ortiz": "Declined: DTI over 60%", "Sam Carter": "Declined: Late payment in last 6 months",
    "Ivy Chen": "Declined: Account under 6 months", "Ben Ali": "Approved: $2,000 → $2,400",
    "Rosa Diaz": "Declined: Score under 600", "Omar Haddad": "Approved: $5,000 → $5,500",
    "Grace Kim": "Approved: $4,000 → $5,200", "Theo Nguyen": "Approved: $5,000 → $5,500",
    "Nora Patel": "Approved: $3,000 → $3,300", "Leo Martin": "Declined: 50 points (needs 60)",
    "Zara Lee": "Approved: $8,000 → $9,000", "Eli Brown": "Approved: $3,050 → $3,300",
    "Ava Wilson": "No increase: at income cap", "Kai Turner": "Approved: $5,000 → $6,500",
    "Mia Romero": "Approved: $5,000 → $6,000", "Jon Park": "Approved: $5,000 → $6,000",
    "Sara Quinn": "Approved: $5,000 → $6,000", "Raj Iyer": "Approved: $5,000 → $6,000",
    "Amy Fox": "Approved: $5,000 → $6,000", "Hugo Bell": "Approved: $5,000 → $6,000",
  };

  const FIELDS = [
    { k: "creditScore", label: "Credit score", unit: "" },
    { k: "monthlyIncome", label: "Monthly income", unit: "$" },
    { k: "monthlyDebt", label: "Monthly debt payments", unit: "$" },
    { k: "cardBalance", label: "Card balance", unit: "$" },
    { k: "currentLimit", label: "Current limit", unit: "$" },
    { k: "onTimeMonths", label: "On-time months", unit: "" },
    { k: "late6mo", label: "Late payments (6 mo)", unit: "" },
    { k: "accountMonths", label: "Account age (months)", unit: "" },
  ];

  const api = { PEOPLE, FIELDS, GOLDEN };
  if (typeof module !== "undefined") module.exports = api; else window.People = api;
})();
