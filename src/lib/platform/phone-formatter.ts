export interface FormattedPhone {
  isPhone: boolean;
  countryCode: string | null;
  nationalDigits: string;
  formattedNational: string;
  formattedInternational: string;
  fullE164: string;
  raw: string;
}

/**
 * Parses raw provider phone numbers and formats them into clean, human-friendly
 * representations with separate country code and national formatting (e.g. (123) 345-6789).
 */
export function parsePhoneNumber(raw: string | null | undefined): FormattedPhone {
  if (!raw) {
    return {
      isPhone: false,
      countryCode: null,
      nationalDigits: "",
      formattedNational: "",
      formattedInternational: "",
      fullE164: "",
      raw: "",
    };
  }

  const trimmed = raw.trim();
  const digitsOnly = trimmed.replace(/\D/g, "");

  // If not predominantly digits or too short/long to be a phone number (e.g. ICCID with 19-20 digits):
  if (digitsOnly.length < 7 || digitsOnly.length > 15 || (!trimmed.startsWith("+") && !/^\d+$/.test(trimmed) && !/^\+?[\d\s\-().]+$/.test(trimmed))) {
    return {
      isPhone: false,
      countryCode: null,
      nationalDigits: trimmed,
      formattedNational: trimmed,
      formattedInternational: trimmed,
      fullE164: trimmed,
      raw: trimmed,
    };
  }

  // 1. US / Canada (NANP: 11 digits starting with 1, or 10 digits without leading 1)
  if (digitsOnly.length === 11 && digitsOnly.startsWith("1")) {
    const area = digitsOnly.slice(1, 4);
    const mid = digitsOnly.slice(4, 7);
    const last = digitsOnly.slice(7);
    const formattedNational = `(${area}) ${mid}-${last}`;
    return {
      isPhone: true,
      countryCode: "+1",
      nationalDigits: digitsOnly.slice(1),
      formattedNational,
      formattedInternational: `+1 ${formattedNational}`,
      fullE164: `+1${digitsOnly.slice(1)}`,
      raw: trimmed,
    };
  }

  if (digitsOnly.length === 10) {
    const area = digitsOnly.slice(0, 3);
    const mid = digitsOnly.slice(3, 6);
    const last = digitsOnly.slice(6);
    const formattedNational = `(${area}) ${mid}-${last}`;
    return {
      isPhone: true,
      countryCode: "+1",
      nationalDigits: digitsOnly,
      formattedNational,
      formattedInternational: `+1 ${formattedNational}`,
      fullE164: `+1${digitsOnly}`,
      raw: trimmed,
    };
  }

  // 2. Nigeria (+234)
  if ((digitsOnly.length === 13 && digitsOnly.startsWith("234")) || (digitsOnly.length === 14 && digitsOnly.startsWith("2340"))) {
    const sliceStart = digitsOnly.startsWith("2340") ? 4 : 3;
    const part1 = digitsOnly.slice(sliceStart, sliceStart + 3);
    const part2 = digitsOnly.slice(sliceStart + 3, sliceStart + 6);
    const part3 = digitsOnly.slice(sliceStart + 6);
    const formattedNational = `0${part1} ${part2} ${part3}`;
    return {
      isPhone: true,
      countryCode: "+234",
      nationalDigits: digitsOnly.slice(sliceStart),
      formattedNational,
      formattedInternational: `+234 ${part1} ${part2} ${part3}`,
      fullE164: `+234${digitsOnly.slice(sliceStart)}`,
      raw: trimmed,
    };
  }

  // 3. United Kingdom (+44)
  if ((digitsOnly.length === 12 && digitsOnly.startsWith("44")) || (digitsOnly.length === 13 && digitsOnly.startsWith("440"))) {
    const sliceStart = digitsOnly.startsWith("440") ? 3 : 2;
    const part1 = digitsOnly.slice(sliceStart, sliceStart + 4);
    const part2 = digitsOnly.slice(sliceStart + 4);
    const formattedNational = `0${part1} ${part2}`;
    return {
      isPhone: true,
      countryCode: "+44",
      nationalDigits: digitsOnly.slice(sliceStart),
      formattedNational,
      formattedInternational: `+44 ${part1} ${part2}`,
      fullE164: `+44${digitsOnly.slice(sliceStart)}`,
      raw: trimmed,
    };
  }

  // 4. Other international calling codes (e.g. +33, +49, +254, +233, etc.)
  let cc = "";
  let rest = digitsOnly;
  if (trimmed.startsWith("+")) {
    for (const len of [3, 2, 1]) {
      if (digitsOnly.length > len + 4) {
        cc = `+${digitsOnly.slice(0, len)}`;
        rest = digitsOnly.slice(len);
        break;
      }
    }
  }

  if (cc && rest.length >= 6) {
    const chunks = rest.match(/.{1,3}/g) ?? [rest];
    const formattedRest = chunks.join(" ");
    return {
      isPhone: true,
      countryCode: cc,
      nationalDigits: rest,
      formattedNational: formattedRest,
      formattedInternational: `${cc} ${formattedRest}`,
      fullE164: `+${digitsOnly}`,
      raw: trimmed,
    };
  }

  return {
    isPhone: true,
    countryCode: trimmed.startsWith("+") ? "+1" : null,
    nationalDigits: digitsOnly,
    formattedNational: trimmed,
    formattedInternational: trimmed,
    fullE164: trimmed.startsWith("+") ? trimmed : `+${digitsOnly}`,
    raw: trimmed,
  };
}
