function validFact(fact) {
  return Boolean(
    fact &&
    typeof fact.id === 'string' &&
    fact.id.trim() &&
    typeof fact.type === 'string' &&
    fact.type.trim() &&
    fact.value !== undefined
  );
}

export function createMemory() {
  return {
    observations: [],
    facts: []
  };
}

export function rememberObservation(memory, observation) {
  if (!memory || !Array.isArray(memory.observations) || !observation) return false;
  memory.observations.push({
    type: observation.type ?? 'unknown',
    value: observation.value ?? null,
    at: Number.isFinite(Number(observation.at)) ? Number(observation.at) : null
  });
  return true;
}

export function learnFact(memory, fact) {
  if (!memory || !Array.isArray(memory.facts) || !validFact(fact)) return false;
  const confidence = Number.isFinite(Number(fact.confidence))
    ? Math.max(0, Math.min(1, Number(fact.confidence)))
    : 0.5;
  const normalized = {
    id: fact.id.trim(),
    type: fact.type.trim(),
    value: fact.value,
    confidence,
    source: fact.source ?? 'observed'
  };
  const existing = memory.facts.find(item => item.id === normalized.id);
  if (existing) {
    if (normalized.confidence > existing.confidence) Object.assign(existing, normalized);
    return true;
  }
  memory.facts.push(normalized);
  return true;
}

export function hasFact(memory, id) {
  return Boolean(
    memory &&
    Array.isArray(memory.facts) &&
    memory.facts.some(fact => fact.id === id)
  );
}

export function getKnownFacts(memory) {
  if (!memory || !Array.isArray(memory.facts)) return [];
  return memory.facts.map(fact => ({ ...fact }));
}
