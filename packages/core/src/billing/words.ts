/** An amount written out, as Indian bills carry it: in thousands, lakhs and crores. */
const ONES = [
  '',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const GROUPS = [
  [10_000_000, 'crore'],
  [100_000, 'lakh'],
  [1_000, 'thousand'],
  [100, 'hundred'],
] as const;

function spell(value: number): string {
  for (const [size, name] of GROUPS) {
    if (value < size) continue;
    const rest = value % size;
    return [spell(Math.floor(value / size)), name, rest ? spell(rest) : '']
      .filter(Boolean)
      .join(' ');
  }
  if (value < 20) return ONES[value] ?? '';
  return [TENS[Math.floor(value / 10)], ONES[value % 10]].filter(Boolean).join('-');
}

/** `paise` is a whole number, zero or more. */
export function amountInWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const odd = paise % 100;
  const parts = [`Rupees ${spell(rupees) || 'zero'}`, odd ? `and ${spell(odd)} paise` : ''];
  return [...parts, 'only'].filter(Boolean).join(' ');
}
