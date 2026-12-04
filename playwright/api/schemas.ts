// JSON Schemas for the dashboard API's responses (the API contract).
// If a response's shape changes, these tests fail before the dashboard breaks.

const ISO_DATE = '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$';

const testListSchema = {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    required: ['name', 'description', 'engine', 'area'],
    additionalProperties: false,
    properties: {
      name: { type: 'string', minLength: 1 },
      description: { type: 'string' },
      engine: { enum: ['selenium', 'playwright'] },
      area: { type: 'string', minLength: 1 },
    },
  },
};

const logEventSchema = {
  type: 'object',
  required: ['type', 'test', 'message'],
  properties: {
    type: { const: 'log' },
    test: { type: 'string' },
    message: { type: 'string' },
  },
};

const resultEventSchema = {
  type: 'object',
  required: ['type', 'name', 'passed', 'message', 'durationMs'],
  properties: {
    type: { const: 'result' },
    name: { type: 'string' },
    passed: { type: 'boolean' },
    message: { type: 'string' },
    durationMs: { type: 'integer', minimum: 0 },
    runId: { type: 'integer', minimum: 1 },
  },
};

const runSchema = {
  type: 'object',
  required: ['id', 'name', 'engine', 'passed', 'message', 'durationMs', 'startedAt'],
  additionalProperties: false,
  properties: {
    id: { type: 'integer', minimum: 1 },
    name: { type: 'string', minLength: 1 },
    engine: { enum: ['selenium', 'playwright'] },
    passed: { type: 'boolean' },
    message: { type: 'string' },
    durationMs: { type: 'integer', minimum: 0 },
    startedAt: { type: 'string', pattern: ISO_DATE },
  },
};

const runListSchema = { type: 'array', items: runSchema };

const statsSchema = {
  type: 'array',
  items: {
    type: 'object',
    required: ['name', 'engine', 'totalRuns', 'passedRuns', 'passRate', 'avgDurationMs', 'lastRunAt', 'flaky'],
    additionalProperties: false,
    properties: {
      name: { type: 'string' },
      engine: { enum: ['selenium', 'playwright'] },
      totalRuns: { type: 'integer', minimum: 1 },
      passedRuns: { type: 'integer', minimum: 0 },
      passRate: { type: 'number', minimum: 0, maximum: 1 },
      avgDurationMs: { type: 'integer', minimum: 0 },
      lastRunAt: { type: 'string', pattern: ISO_DATE },
      flaky: { type: 'boolean' },
    },
  },
};

const healthSchema = {
  type: 'object',
  required: ['status', 'database'],
  properties: {
    status: { const: 'ok' },
    database: { enum: ['up', 'down', 'disabled'] },
    runs: {
      type: 'object',
      required: ['active', 'queued', 'maxConcurrent', 'maxQueued'],
      additionalProperties: false,
      properties: {
        active: { type: 'integer', minimum: 0 },
        queued: { type: 'integer', minimum: 0 },
        maxConcurrent: { type: 'integer', minimum: 1 },
        maxQueued: { type: 'integer', minimum: 0 },
      },
    },
  },
};

const notFoundSchema = {
  type: 'object',
  required: ['name', 'passed', 'message'],
  properties: {
    name: { type: 'string' },
    passed: { const: false },
    message: { const: 'Test not found' },
  },
};

const OUTCOME = { enum: ['passed', 'failed', 'flaky', 'skipped'] };
const COUNT = { type: 'integer', minimum: 0 };

const suiteRunSchema = {
  type: 'object',
  required: ['id', 'source', 'status', 'startedAt', 'durationMs', 'commitSha', 'branch', 'ciJob', 'total', 'passed', 'failed', 'flaky', 'skipped'],
  additionalProperties: false,
  properties: {
    id: { type: 'string', pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' },
    source: { enum: ['local', 'ci'] },
    status: { enum: ['passed', 'failed', 'timedout', 'interrupted'] },
    startedAt: { type: 'string', pattern: ISO_DATE },
    durationMs: COUNT,
    commitSha: { type: ['string', 'null'] },
    branch: { type: ['string', 'null'] },
    ciJob: { type: ['string', 'null'] },
    total: COUNT,
    passed: COUNT,
    failed: COUNT,
    flaky: COUNT,
    skipped: COUNT,
  },
};

const suiteRunListSchema = { type: 'array', items: suiteRunSchema };

const suiteRunDetailSchema = {
  ...suiteRunSchema,
  required: [...suiteRunSchema.required, 'results'],
  properties: {
    ...suiteRunSchema.properties,
    results: {
      type: 'array',
      items: {
        type: 'object',
        required: ['testKey', 'title', 'file', 'project', 'tags', 'outcome', 'attempts', 'firstAttemptStatus', 'durationMs', 'errorMessage'],
        additionalProperties: false,
        properties: {
          testKey: { type: 'string', minLength: 1 },
          title: { type: 'string' },
          file: { type: 'string' },
          project: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          outcome: OUTCOME,
          attempts: COUNT,
          firstAttemptStatus: { type: ['string', 'null'] },
          durationMs: COUNT,
          errorMessage: { type: ['string', 'null'] },
        },
      },
    },
  },
};

export {
  suiteRunListSchema,
  suiteRunDetailSchema,
  testListSchema,
  logEventSchema,
  resultEventSchema,
  notFoundSchema,
  runSchema,
  runListSchema,
  statsSchema,
  healthSchema,
};
