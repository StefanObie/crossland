import noUncheckedSupabaseError from "./no-unchecked-supabase-error.mjs";

/** This project's own lint rules, loaded by `.oxlintrc.json`. */
const plugin = {
  meta: { name: "biathlon" },
  rules: { "no-unchecked-supabase-error": noUncheckedSupabaseError },
};

export default plugin;
