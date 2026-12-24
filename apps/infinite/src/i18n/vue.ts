/**
 * `t` for Vue — the same table, made reactive by one version ref.
 *
 * WHY A SEPARATE FILE: `i18n.ts` is carried by `e.js`, which has no framework in it at all. Vue
 * lives here, on the app's side of the wall, and the embed never sees this module.
 *
 * WHY A VERSION REF AND NOT A REACTIVE TABLE: the table is a plain object replaced whole when a
 * language lands, and a component that calls `t("New thread")` in its template must re-render then.
 * Reading `version.value` inside `t` makes every such render a subscriber of the one ref, so a
 * language arriving repaints exactly the components that read a translated string and nothing else.
 */
import { ref } from "vue";
import { subscribe, t as translate, tn as translatePlural, type TranslationVars } from "./i18n.js";

const version = ref(0);
subscribe(() => {
  version.value += 1;
});

/**
 * The reactive `t`. Same signature as the plain one — and the same literal-key rule, because
 * `scripts/i18n-keys.mjs` reads these call sites out of `.vue` files too.
 */
export function t(text: string, vars?: TranslationVars): string {
  // Read for the dependency, not for the value: this is what makes a language change a re-render.
  void version.value;
  return translate(text, vars);
}

/** Plurals, reactive for the same reason and with the same signature as the plain `tn`. */
export function tn(n: number, one: string, other: string, vars?: TranslationVars): string {
  void version.value;
  return translatePlural(n, one, other, vars);
}

/** What a component asks for. `const { t } = useT();` and then `{{ t("New thread") }}`. */
export function useT(): { t: typeof t; tn: typeof tn } {
  return { t, tn };
}
