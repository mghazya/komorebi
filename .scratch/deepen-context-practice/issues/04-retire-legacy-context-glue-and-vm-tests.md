# 04: Retire legacy Practice in Context glue, validator session call, and VM flow tests

**What to build:** Complete the expand–contract migration by removing the leftover global `session` state and dead **Practice in Context** orchestration from the Browser UI, updating the context-pack mechanical validator script to flatten questions without `createContextSession`, retiring the legacy piecemeal session exports from the **Practice in Context** module, bumping the Browser UI import tag to `?v=20261205-context-practice` (and aligning the release-readiness test), removing any remaining `node:vm` flow-slicing tests, and verifying the full test suite and mechanical validator pass green.

**Blocked by:** 03: Reading toggle, pre-indexed dialogue turns, and Word Help clustering

**Status:** ready-for-agent

- [ ] Remove the leftover global `session` variable and any dead legacy **Practice in Context** orchestration (`finishContextPractice`, direct `loadContextPack` / `createContextSession` imports, `session` checks in `render`, `leaveSession`, `go`, `popstate`, `beforeunload`, `keydown`, `focus`, `setInterval`) from the Browser UI module.
- [ ] Update the context-pack mechanical validator script to flatten `pack.patterns.flatMap((p) => p.questions)` directly instead of importing or calling `createContextSession`, keeping its Browser UI startup `/loadContextPack/` check intact.
- [ ] Retire the legacy piecemeal exports (`createContextSession`, `selectContextChoice`, `startContextFollowUp`, `setContextWordHelp`, `scoreContextSession`, `recordContextCompletion`) from the **Practice in Context** module once zero callers remain, keeping `CONTEXT_PACKS`, `CONTEXT_PACK_META`, `getContextPackMeta`, `ContextPackError`, `validateContextPack`, `loadContextPack`, and `createContextPractice`.
- [ ] Update the Browser UI import of the **Practice in Context** module to `?v=20261205-context-practice` and align the corresponding assertion in the release-readiness test.
- [ ] Remove any remaining `node:vm` slicing of Browser UI flow handlers or `dashboard` from the **Practice in Context** test suite, and verify both `node --test` across all test files and the mechanical validator script pass with zero failures.
