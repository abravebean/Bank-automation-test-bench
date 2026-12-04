// Limits how many dashboard test runs execute at once. Each run starts a real browser,
// so without a limit a few clicks (or scripted requests) could start any number of them.
//
// Requests beyond the limit wait in a short queue instead of failing, so two people,
// or two test files, asking at the same moment both get their result. When the queue
// is also full, the caller should answer 429.

class QueueFullError extends Error {
  constructor(retryAfterSeconds) {
    super('Too many test runs are waiting. Try again shortly.');
    this.status = 429;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

class RunQueue {
  constructor({ maxConcurrent = 1, maxQueued = 3, retryAfterSeconds = 10 } = {}) {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) throw new Error('maxConcurrent must be an integer >= 1');
    if (!Number.isInteger(maxQueued) || maxQueued < 0) throw new Error('maxQueued must be an integer >= 0');
    this.maxConcurrent = maxConcurrent;
    this.maxQueued = maxQueued;
    this.retryAfterSeconds = retryAfterSeconds;
    this.active = 0;
    this.waiting = []; // { resolve, reject, onAbort, signal }
  }

  snapshot() {
    return { active: this.active, queued: this.waiting.length, maxConcurrent: this.maxConcurrent, maxQueued: this.maxQueued };
  }

  /** False when a new request would be refused because the queue is full. */
  get canAccept() {
    return this.active < this.maxConcurrent || this.waiting.length < this.maxQueued;
  }

  /** True when a run would have to wait for a free slot. */
  get mustWait() {
    return this.active >= this.maxConcurrent;
  }

  /**
   * Resolves with a release() function once a slot is free. Call release() exactly once
   * when the run ends (extra calls are ignored). Rejects with QueueFullError, without
   * waiting, when the queue is full (check canAccept first to answer before streaming). If `signal` aborts while waiting,
   * the request leaves the queue and the promise rejects.
   */
  acquire(signal) {
    if (signal?.aborted) return Promise.reject(new Error('Aborted'));
    if (this.active < this.maxConcurrent) {
      this.active += 1;
      return Promise.resolve(this.releaser());
    }
    if (this.waiting.length >= this.maxQueued) return Promise.reject(new QueueFullError(this.retryAfterSeconds));
    return new Promise((resolve, reject) => {
      const entry = { resolve, reject, signal, onAbort: null };
      entry.onAbort = () => {
        const i = this.waiting.indexOf(entry);
        if (i !== -1) this.waiting.splice(i, 1);
        reject(new Error('Aborted'));
      };
      signal?.addEventListener('abort', entry.onAbort, { once: true });
      this.waiting.push(entry);
    });
  }

  releaser() {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = this.waiting.shift();
      if (next) {
        // Hand the slot straight to the next waiter: `active` stays the same.
        next.signal?.removeEventListener('abort', next.onAbort);
        next.resolve(this.releaser());
      } else {
        this.active -= 1;
      }
    };
  }
}

/**
 * HTTP helper: runs fn() while holding a slot of `queue`.
 * - Queue full: answers 429 with Retry-After, before anything is streamed.
 * - Otherwise calls hooks.start() (e.g. write stream headers), hooks.queued() if it must
 *   wait, then fn(). If the client disconnects while waiting, fn() never runs.
 * Returns true when fn() ran.
 */
async function withRunSlot(queue, res, hooks, fn) {
  if (!queue.canAccept) {
    res.set('Retry-After', String(queue.retryAfterSeconds));
    res.status(429).json({ error: 'Too many test runs are waiting. Try again shortly.', ...queue.snapshot() });
    return false;
  }
  const mustWait = queue.mustWait;
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  const slot = queue.acquire(abort.signal);
  hooks.start();
  if (mustWait) hooks.queued();
  let release;
  try {
    release = await slot;
  } catch {
    return false; // client went away while queued
  }
  try {
    await fn();
  } finally {
    release();
  }
  return true;
}

module.exports = { RunQueue, QueueFullError, withRunSlot };
