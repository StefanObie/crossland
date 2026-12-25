import { monotonicFactory } from "ulid";

/**
 * The phone makes the ids of what it sends, so sending twice can't add twice
 * (ADR 0011). Ids made in the same instant still sort in the order they were
 * made.
 */
export const newId = monotonicFactory();
