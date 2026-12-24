const GRID_COLS = /^(sm:|lg:)?grid-cols-/;

/**
 * Test helper: the `grid-cols-*` classes of every grid under a container, in
 * document order. Phone layout is the unprefixed class; the A4 sheet and the
 * server PDF (794px, below lg) use the `sm:` class, so both are asserted.
 * Variant-conditioned classes (such as the card header's has-data) are skipped.
 */
export function gridColClasses(container: Element): string[][] {
  return Array.from(container.querySelectorAll('[class*="grid-cols-"]'))
    .map((el) => Array.from(el.classList).filter((n) => GRID_COLS.test(n)))
    .filter((names) => names.length > 0);
}
