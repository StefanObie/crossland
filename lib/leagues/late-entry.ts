import {
  ageCategoryLabel,
  genderText,
  type Gender,
} from "@/lib/import/age-category";
import { MAX_AGE, MIN_AGE } from "@/lib/import/age-file";
import { tidySpaces } from "@/lib/import/full-name";

/**
 * An athlete of the Association, with the age category of their latest entry
 * (public.latest_age_categories).
 */
export interface AssociationAthlete {
  athleteNo: number;
  fullName: string;
  gender: Gender;
  /** Null when the athlete has never been entered in a League. */
  latestAgeCategoryCode: string | null;
}

/** Where an athlete already on this League's Start list runs. */
export interface StartListPlace {
  athleteNo: number;
  runHeat: number;
}

export type LateEntryDecision =
  | { kind: "new-athlete" }
  | {
      kind: "existing-athlete";
      fullName: string;
      gender: Gender;
      /** A label from AGE_CATEGORY_LABELS, or null when there is none to suggest. */
      suggestedAgeCategoryLabel: string | null;
    }
  | { kind: "already-on-start-list"; runHeat: number };

/**
 * What adding a Late entry with this Athlete number means: a new athlete to
 * the Association, one who has raced for it before, or one who is already on
 * this League's Start list and must not be added (or moved) again.
 */
export function decideLateEntry(
  athleteNo: number,
  athletes: AssociationAthlete[],
  startList: StartListPlace[],
): LateEntryDecision {
  const place = startList.find((p) => p.athleteNo === athleteNo);
  if (place) return { kind: "already-on-start-list", runHeat: place.runHeat };

  const athlete = athletes.find((a) => a.athleteNo === athleteNo);
  if (!athlete) return { kind: "new-athlete" };

  return {
    kind: "existing-athlete",
    fullName: athlete.fullName,
    gender: athlete.gender,
    suggestedAgeCategoryLabel:
      athlete.latestAgeCategoryCode === null
        ? null
        : ageCategoryLabel(athlete.latestAgeCategoryCode, athlete.gender),
  };
}

/**
 * Why a Late entry for an athlete already on the Start list is refused (Late
 * entry, GLOSSARY.md). public.save_reconciliation and
 * public.check_in_late_entry refuse in the same words.
 */
export function alreadyOnStartListMessage(
  athleteNo: number,
  runHeat: number,
): string {
  return `#${athleteNo} is already on the Start list in heat ${runHeat}`;
}

/**
 * Why an Age category for the other gender is refused (Late entry,
 * GLOSSARY.md). public.save_reconciliation refuses in the same words.
 */
export function otherGenderMessage(fullName: string, gender: Gender): string {
  return `${fullName} is stored as ${genderText(gender)}. Choose a matching age category.`;
}

/** A new athlete's first and last name on the Late entry form, both required. */
export function parseLateEntryName(
  first: FormDataEntryValue | null,
  last: FormDataEntryValue | null,
): { firstName: string; lastName: string } | { error: string } {
  const firstName = tidySpaces(String(first ?? ""));
  const lastName = tidySpaces(String(last ?? ""));
  if (!firstName || !lastName) {
    return { error: "A new athlete needs a first and a last name." };
  }
  return { firstName, lastName };
}

/**
 * The optional age on the Late entry form: null when it's left blank. Checked
 * before anything is saved, so a bad age can't leave an entry without one.
 */
export function parseLateEntryAge(
  value: FormDataEntryValue | null,
): { age: number | null } | { error: string } {
  const text = String(value ?? "").trim();
  if (text === "") return { age: null };
  const age = Number(text);
  if (!Number.isInteger(age) || age < MIN_AGE || age > MAX_AGE) {
    return {
      error: `Age must be a whole number between ${MIN_AGE} and ${MAX_AGE}.`,
    };
  }
  return { age };
}
