/** Joins class names, dropping the ones that do not apply. */
export const cx = (...classes: (string | false | undefined)[]) => classes.filter(Boolean).join(' ');
