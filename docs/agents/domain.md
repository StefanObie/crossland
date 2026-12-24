# Domain docs

How to use this repo's domain documentation when exploring or changing the codebase.

## Before exploring, read these

- **`GLOSSARY.md`** at the repo root.
- **The ADRs in `docs/adr/`** that touch the area you're about to work in.

## Use the glossary's terms

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`, not a synonym it lists under _Avoid_.

If the concept you need isn't in the glossary, either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `mattpocock-skills:domain-modeling`).

## Say when something contradicts an ADR

If your output contradicts an existing ADR, say so instead of silently overriding it:

> _Contradicts ADR 0003 (the Invitation link signs a new invitee in), but worth reopening because…_
