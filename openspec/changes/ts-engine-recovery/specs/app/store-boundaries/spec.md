# Spec Delta

## ADDED Requirements

### Requirement: The store binds one engine port

The store SHALL bind one engine port and SHALL NOT offer a second engine or a
fallback selection. The composition root SHALL wire the TypeScript engine;
an injected engine port stays an injection point, not a product switch.

**Source**: Owner decision 2026-12-04, epic #535; `docs/adr/0005-runtime-boundaries.md`
**Tests**: `src/application/store/create-game-store.test.ts`, `src/entry/store.test.ts`

#### Scenario: Store creation

- **WHEN** a store is created without an injected engine
- **THEN** it uses the TypeScript engine and performs no engine asset request

#### Scenario: Blocked engine asset request

- **WHEN** a page loads and no engine asset exists
- **THEN** the game still starts and applies commands, because the TypeScript
  engine has no external asset
