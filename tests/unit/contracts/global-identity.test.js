import test from 'node:test';
import assert from 'node:assert/strict';
import { createGlobalEntityRef } from '../../../src/contracts/global-identity.js';

test('creates a stable EMPTYHELL global identity envelope', () => {
  const ref = createGlobalEntityRef({
    entityId: 'game:signal-001',
    entityType: 'signal',
    status: 'ACTIVE',
    version: '1.0.0',
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z'
  });

  assert.deepEqual(ref, {
    entity_id: 'game:signal-001',
    entity_type: 'signal',
    canonical_owner: 'EMPTYHELL',
    status: 'ACTIVE',
    version: '1.0.0',
    created_at: '2026-12-21T00:00:00.000Z',
    updated_at: '2026-12-21T00:00:00.000Z',
    identity_contract_version: '1.0.0'
  });
});

test('rejects incomplete cross-project identity references', () => {
  assert.throws(
    () => createGlobalEntityRef({ entityId: 'game:signal-001', entityType: 'signal' }),
    /status.*version.*createdAt.*updatedAt/i
  );
});

test('rejects an identity owned by another project', () => {
  assert.throws(
    () => createGlobalEntityRef({
      entityId: 'x',
      entityType: 'signal',
      status: 'ACTIVE',
      version: '1.0.0',
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
      canonicalOwner: 'ESCIE_MUSIC'
    }),
    /canonical_owner/i
  );
});
