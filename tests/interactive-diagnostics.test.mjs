import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
const require = createRequire(import.meta.url);
const { parseDiagnosticOptions, startDiagnostic, getDiagnostic } = require('../dist/utils/interactive-diagnostics.js');
test('validates advanced options and rejects unknown keys', () => {
  assert.equal(parseDiagnosticOptions({wireType:'media',flowVersion:3}).wireType,'media');
  assert.equal(parseDiagnosticOptions({flowVersion:4}),undefined);
  assert.equal(parseDiagnosticOptions({addressMode:'arbitrary'}),undefined);
  assert.equal(parseDiagnosticOptions({extra:true}),undefined);
});
test('isolates diagnostic run by instance and snapshots options', () => {
  const options = parseDiagnosticOptions({mediaType:'native_flow'});
  const run = startDiagnostic('tenant-a','copy','wrapped',options);
  options.mediaType = 'none';
  assert.equal(getDiagnostic('tenant-a',run.id).options.mediaType,'native_flow');
  assert.equal(getDiagnostic('tenant-b',run.id),undefined);
});
