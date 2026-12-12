// The "record a test" example on the showcase home page must be real output of the clean-up step.
import { test, expect } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { sanitizeRecording } from '../../lib/recording';

const example = JSON.parse(fs.readFileSync(path.join(__dirname, '../../public/showcase/data/codegen-example.json'), 'utf8'));

test('the codegen example on the home page is what lib/recording.js really produces', () => {
  const { code, report } = sanitizeRecording(example.raw, { name: example.name, env: example.env });
  expect(code).toBe(example.clean);
  expect(report).toEqual(example.report);
  expect(example.clean).not.toContain('demo_pass');
});
