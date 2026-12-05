export class TraceEmitter {
  constructor({ now = () => Date.now(), idFactory = (() => {
    let next = 1;
    return () => `trace-${next++}`;
  })() } = {}) {
    this.now = now;
    this.idFactory = idFactory;
    this.events = [];
  }

  emit({ location, actor = 'player', target, action, result, worldStateChange = null }) {
    const event = {
      id: this.idFactory(),
      timestamp: this.now(),
      location,
      actor,
      target,
      action,
      result,
      worldStateChange
    };
    this.events.push(event);
    return event;
  }

  getAll() {
    return this.events.slice();
  }
}
