# Saving reconciliation closes and publishes the heat

"Heat" here means any Race: a biathlon run heat is one, and cross-country uses the same step.

The first design described two steps: an official confirms a heat, and publishing is a separate gate. We merged them. When an official saves a heat's reconciliation, the heat is **Closed**. A closed heat's results are official and published, its capture screens stop accepting captures, and export includes only closed heats. On race day the same official does both steps back to back, so a separate publish step would only add a place to forget one. An official can reopen a heat by giving a reason, which is written to `audit_log`. While a heat is reopened, it is left out of the export until it is saved again.

## Consequences

- A capture that syncs after its heat has closed (from a phone that was offline) is accepted, never rejected, and flagged on the reconcile screen.
- The export shows how many athletes it left out because their heat is not closed.
- A closed heat's Reconciliation is read-only until it is reopened (ADR 0006).
- **Cross-country has one exception.** Its finishing order decides the result and a time is optional, so an Official can add missing times to a Closed Race without reopening it. This changes times only, never positions or athletes, and is written to `audit_log`.
