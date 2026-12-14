
const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
];

const TEENS = [
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

const SCALES = [
  "",
  "Thousand",
  "Million",
  "Billion",
  "Trillion",
  "Quadrillion",
];

interface SpellCurrencyOptions {
  prefix?: boolean;
  includeAnd?: boolean;
}

/**
 * Converts an integer from 0 to 999 into words.
 */
function convertHundreds(
  value: number,
  includeAnd = false,
): string {
  if (value === 0) return "";

  const hundreds = Math.floor(value / 100);
  const remainder = value % 100;
  const words: string[] = [];

  if (hundreds > 0) {
    words.push(`${ONES[hundreds]} Hundred`);

    if (includeAnd && remainder > 0) {
      words.push("and");
    }
  }

  if (remainder >= 10 && remainder < 20) {
    words.push(TEENS[remainder - 10]);
  } else {
    const tens = Math.floor(remainder / 10);
    const units = remainder % 10;

    if (tens > 0) words.push(TENS[tens]);
    if (units > 0) words.push(ONES[units]);
  }

  return words.join(" ");
}

/**
 * Converts a non-negative safe integer into words.
 */
function numberToWords(
  value: number,
  includeAnd = false,
): string {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(
      "Amount must be a non-negative safe integer.",
    );
  }

  if (value === 0) return "Zero";

  const chunks: string[] = [];
  let scale = 0;

  while (value > 0) {
    const chunk = value % 1000;

    if (chunk > 0) {
      const scaleName = SCALES[scale];

      if (scaleName === undefined) {
        throw new RangeError(
          "Amount exceeds the supported range.",
        );
      }

      const words = convertHundreds(chunk, includeAnd);

      chunks.unshift(
        scaleName ? `${words} ${scaleName}` : words,
      );
    }

    value = Math.floor(value / 1000);
    scale++;
  }

  return chunks.join(", ");
}

/**
 * Converts a monetary amount into words.
 */
export function spellCurrency(
  myNumber: number | string,
  mainCurrency: string,
  subCurrency: string,
  options: SpellCurrencyOptions = {},
): string {
  const {
    prefix = true,
    includeAnd = true,
  } = options;

  if (
    (typeof myNumber !== "number" &&
      typeof myNumber !== "string") ||
    myNumber === "" ||
    (typeof myNumber === "string" &&
      !myNumber.trim()) ||
    !Number.isFinite(Number(myNumber))
  ) {
    return "";
  }

  const amount = Number(myNumber);

  // Convert to minor units before splitting the amount.
  const minorUnits = Math.round(
    (amount + Math.sign(amount) * Number.EPSILON) * 100,
  );

  const isNegative = minorUnits < 0;
  const absoluteUnits = Math.abs(minorUnits);

  const majorUnits = Math.floor(absoluteUnits / 100);
  const minorPart = absoluteUnits % 100;

  let majorWords = numberToWords(
    majorUnits,
    includeAnd,
  );

  if (isNegative) {
    majorWords = `Minus ${majorWords}`;
  }

  const currencyWords = minorPart
    ? `${majorWords} ${mainCurrency}, ${numberToWords(
        minorPart,
      )} ${subCurrency}`
    : `${majorWords} ${mainCurrency}`;

  const result = `${currencyWords} Only.`;

  return prefix
    ? `Amount in Words: ${result}`
    : result;
}

/**
 * Backward-compatible alternative without the prefix.
 */
export function spellCurrency2(
  myNumber: number | string,
  mainCurrency: string,
  subCurrency: string,
): string {
  return spellCurrency(
    myNumber,
    mainCurrency,
    subCurrency,
    { prefix: false },
  );
}
