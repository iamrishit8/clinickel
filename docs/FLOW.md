# Flows

Journeys and state diagrams are added by the phase that builds them.

## Build loop

```mermaid
flowchart TD
  A[Read STATUS.md] --> B{Next action}
  B -->|package| C[Fresh session]
  C -->|done and committed| A
  C -->|usage limit| D[Wait for reset] --> A
  C -->|3 failures| E[Mark blocked] --> A
  B -->|phase complete| F[Verify, tag, push] --> A
  B -->|nothing left| G[Stop]
```

A blocker in phases 0-3 stops the run. A blocker in a later phase skips the rest of that phase.
