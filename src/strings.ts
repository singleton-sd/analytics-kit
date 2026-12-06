export function present(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim() ?? '';
  return trimmed ? trimmed : undefined;
}

const REPLACEMENT = '\uFFFD';

/**
 * Replace unpaired UTF-16 surrogates with U+FFFD. Valid pairs are kept.
 * Applied after a code-unit slice so a mid-emoji cut cannot end on a lone high
 * surrogate, and stored values that already contain a lone surrogate are healed.
 */
function replaceLoneSurrogates(value: string): string {
  return value.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (match) =>
    match.length === 2 ? match : REPLACEMENT,
  );
}

/**
 * Trim, then truncate to `max` UTF-16 code units (the same unit the lead
 * schema counts). Lone surrogates — including a high surrogate left when the
 * cut lands inside an emoji — are replaced with U+FFFD so the result stays
 * well-formed UTF-16 and within `max`.
 */
export function clip(value: string | null | undefined, max: number): string | undefined {
  const trimmed = present(value);
  if (!trimmed) {
    return undefined;
  }
  const sliced = trimmed.length <= max ? trimmed : trimmed.slice(0, max);
  return replaceLoneSurrogates(sliced);
}

type WithoutUndefined<T> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<T[K], undefined>;
};

export function omitUndefined<T extends object>(value: T): WithoutUndefined<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as WithoutUndefined<T>;
}
