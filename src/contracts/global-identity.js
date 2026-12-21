const SEMVER = /^\\d+\\.\\d+\\.\\d+$/;
const IDENTITY_CONTRACT_VERSION = '1.0.0';
const OWNER = 'EMPTYHELL';

export function createGlobalEntityRef({
  entityId,
  entityType,
  canonicalOwner = OWNER,
  status,
  version,
  createdAt,
  updatedAt
} = {}) {
  if (!entityId || !entityType || !status || !version || !createdAt || !updatedAt) {
    throw new TypeError('entityId, entityType, status, version, createdAt and updatedAt are required');
  }
  if (canonicalOwner !== OWNER) {
    throw new TypeError('canonical_owner must be EMPTYHELL');
  }
  if (!SEMVER.test(version)) {
    throw new TypeError('version must use MAJOR.MINOR.PATCH');
  }
  return Object.freeze({
    entity_id: String(entityId),
    entity_type: String(entityType),
    canonical_owner: OWNER,
    status: String(status),
    version: String(version),
    created_at: String(createdAt),
    updated_at: String(updatedAt),
    identity_contract_version: IDENTITY_CONTRACT_VERSION
  });
}
