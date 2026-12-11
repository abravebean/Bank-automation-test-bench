// Bug oracles: for each seeded Ledgerline defect (bugs/manifest.json), a check that answers
// "can I observe this bug on this bank?" against a running bank's HTTP API.
//
// They are the benchmark's own sanity check. With BUG_PROFILE off every oracle must say no;
// with a bug on, its oracle must say yes. A seeded bug that no oracle can see would make
// recall numbers meaningless, and so would a "clean" bank that still shows one.
//
// The checks themselves live in lib/showcase/probes.js, because the showcase's live Bug Lab
// runs the very same probes in front of visitors. These tests are what prove them right.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sandbox = require('../../lib/showcase/sandbox');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PROBES, probeContext } = require('../../lib/showcase/probes');

export type RunningBank = { origin: string; api: string; close: () => Promise<unknown> };

/**
 * A throwaway in-process Ledgerline on a free port, with its own state and the given
 * BUG_PROFILE. Ask Ledger always runs on the offline MockModel here (never the real API).
 */
export const startBank: (profile: string) => Promise<RunningBank> = sandbox.startBank;

/** id -> async (bank) => true when the bug is observable on that bank. */
export const ORACLES: Record<string, (bank: RunningBank) => Promise<boolean>> = Object.fromEntries(
  Object.entries(PROBES as Record<string, { run: (ctx: unknown) => Promise<{ caught: boolean }> }>).map(([id, probe]) => [
    id,
    async (bank: RunningBank) => (await probe.run(probeContext(bank))).caught,
  ]),
);
