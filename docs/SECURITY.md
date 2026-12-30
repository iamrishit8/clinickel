# Security

Requirements are in PLAN.md section 2.4. The threat model, permission matrix and retention rules are written here as phase 2 builds them.

## In place

- Secret scan on every commit (`scripts/secret-scan.mjs`).
- Unattended sessions run without MCP servers and cannot force-push.
