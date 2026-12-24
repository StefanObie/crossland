import type { Database } from "@/lib/supabase/database.types";

/** What an Association runs: see Sport in GLOSSARY.md. */
export type Sport = Database["public"]["Enums"]["sport"];

export const SPORT_LABELS: Record<Sport, string> = {
  biathlon: "Biathlon",
  cross_country: "Cross-country",
};

export function isSport(value: unknown): value is Sport {
  return typeof value === "string" && Object.hasOwn(SPORT_LABELS, value);
}
