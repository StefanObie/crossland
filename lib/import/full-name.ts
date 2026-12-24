/** Words that start a last name, as in "van der Fictional". */
const LAST_NAME_PREFIXES = new Set([
  "van",
  "von",
  "de",
  "du",
  "da",
  "dos",
  "le",
  "la",
  "janse",
  "jansen",
]);

/** One space between words and none around them. */
export function tidySpaces(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

/**
 * Splits a Full name into a first and a last name, by the rule under "Full
 * name" in GLOSSARY.md. Its SQL copy is private.split_full_name in
 * supabase/schemas/core.sql, which split the names stored before #61: change
 * and test both together.
 */
export function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
} {
  const words = tidySpaces(fullName).split(" ");
  const prefix = words.findIndex(
    (word, i) => i > 0 && LAST_NAME_PREFIXES.has(word.toLowerCase()),
  );
  const lastNameAt = prefix === -1 ? Math.max(words.length - 1, 1) : prefix;
  return {
    firstName: words.slice(0, lastNameAt).join(" "),
    lastName: words.slice(lastNameAt).join(" "),
  };
}
