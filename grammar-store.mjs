import {
  emptyGrammar,
  validateGrammar,
  appendEvents,
} from "./grammar.mjs";
/** Isolated store: no core profile read-modify-write and no destructive overwrite API. */
export function createGrammarStore({
  owner,
  cloud = null,
  storage = globalThis.localStorage,
  locks = globalThis.navigator?.locks,
  isCurrent = () => true,
}) {
  const key = `komorebi.grammar.v1:${owner}`,
    outKey = `${key}:outbox`;
  const read = (k, fallback) => {
    const raw = storage.getItem(k);
    return raw ? JSON.parse(raw) : fallback;
  };
  const check = () => {
    if (!isCurrent())
      throw Error(
        "Account changed. Return to the dashboard and reopen grammar reviews.",
      );
  };
  const locked = (fn) => {
    if (!locks?.request)
      throw Error(
        "This browser needs Web Locks to save the grammar pilot safely.",
      );
    return locks.request(key, fn);
  };
  const pending = () => read(outKey, []);
  async function load() {
    check();
    if (!cloud) return validateGrammar(read(key, emptyGrammar()));
    let remote;
    try {
      remote = await cloud.loadGrammar();
    } catch (error) {
      check();
      if (error.code === "NETWORK_ERROR" && storage.getItem(key))
        return appendEvents(validateGrammar(read(key, null)), pending());
      throw error;
    }
    check();
    validateGrammar(remote.document);
    storage.setItem(key, JSON.stringify(remote.document));
    return appendEvents(remote.document, pending());
  }
  async function append(events) {
    return locked(async () => {
      check();
      if (!cloud) {
        const next = appendEvents(read(key, emptyGrammar()), events);
        storage.setItem(key, JSON.stringify(next));
        return { document: next, pending: false };
      }
      // Write durable outbox BEFORE networking. Repeated attempts carry stable IDs forever.
      const queued = appendEvents(
        { schemaVersion: 1, events: pending() },
        events,
      ).events.map(({ receivedAt, ...e }) => e);
      storage.setItem(outKey, JSON.stringify(queued));
      for (let tries = 0; tries < 4; tries++) {
        try {
          const remote = await cloud.loadGrammar();
          check();
          const result = await cloud.appendGrammar(queued, remote.revision);
          check();
          validateGrammar(result.document);
          storage.setItem(key, JSON.stringify(result.document));
          storage.removeItem(outKey);
          return { document: result.document, pending: false };
        } catch (error) {
          check();
          if (/CONFLICT/i.test(error.code + " " + error.message) && tries < 3)
            continue;
          return {
            document: appendEvents(read(key, emptyGrammar()), queued),
            pending: true,
            error: error.message,
          };
        }
      }
    });
  }
  return {
    load,
    append,
    pending,
    async retry() {
      return append([]);
    },
    backup(document) {
      return JSON.stringify({
        app: "komorebi-grammar",
        version: 1,
        owner,
        exportedAt: new Date().toISOString(),
        document: validateGrammar(document),
      });
    },
    async restore(backup) {
      if (
        backup?.app !== "komorebi-grammar" ||
        backup.version !== 1 ||
        backup.owner !== owner
      )
        throw Error("Choose a grammar backup belonging to this learner.");
      const incoming = validateGrammar(backup.document);
      return append(incoming.events.map(({ receivedAt, ...e }) => e));
    },
  };
}
/** Drafts are namespaced by owner AND session, so separate tabs cannot replace one another. */
export function createGrammarDrafts(owner, storage = globalThis.localStorage) {
  const prefix = `komorebi.grammar-draft.v1:${owner}:`;
  return {
    save(s) {
      if (s.owner !== owner) throw Error("Wrong draft owner.");
      const raw = storage.getItem(prefix + s.id),
        old = raw ? JSON.parse(raw) : null;
      if ((old?.draftRevision || 0) !== (s.draftRevision || 0))
        throw Error(
          "This session changed in another tab. Return and resume its latest saved answers.",
        );
      const next = { ...s, draftRevision: (s.draftRevision || 0) + 1 };
      storage.setItem(prefix + s.id, JSON.stringify(next));
      s.draftRevision = next.draftRevision;
    },
    remove(id, expected) {
      const raw = storage.getItem(prefix + id);
      if (
        raw &&
        expected !== undefined &&
        JSON.parse(raw).draftRevision !== expected
      )
        throw Error(
          "This session changed in another tab. Resume the latest saved session.",
        );
      storage.removeItem(prefix + id);
    },
    list() {
      const found = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key.startsWith(prefix)) {
          const s = JSON.parse(storage.getItem(key));
          if (
            s.owner !== owner ||
            s.schemaVersion !== 1 ||
            !Array.isArray(s.questions)
          )
            throw Error(
              "A saved grammar session is invalid. Export browser data before removing it.",
            );
          found.push(s);
        }
      }
      return found.sort((a, b) => b.startedAt - a.startedAt);
    },
  };
}
