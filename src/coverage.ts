import type { CoverageCheckResult } from "./types.js";

/**
 * Official Sjælland postal-code coverage rules for EMA Kurer ApS
 * (mirrors distribution-os/packages/shared/src/zealand-coverage.ts).
 *
 * Accepted: Danish postcodes 1000-3699 and 4000-4799 (road-connected Sjælland, Møn, Bogø).
 * Refused: Bornholm (3700-3799), ferry islands without a bridge (4244, 4245, 4305, 4592),
 * Lolland-Falster (4800-4999), Fyn (5000-5999), Jylland (6000-9999), Greenland, non-DK.
 */

export const FERRY_ISLANDS = new Set<number>([4244, 4245, 4305, 4592]);

export function normalizePostcode(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const input = String(raw)
    .trim()
    .toUpperCase()
    .replace(/^DK[-\s]?/i, "")
    .replace(/\s+/g, "");
  const match = input.match(/^(\d{4})$/);
  if (!match) return null;
  return Number.parseInt(match[1], 10);
}

export function isDenmark(country: string | null | undefined): boolean {
  const code = String(country ?? "DK").trim().toUpperCase();
  return code === "DK" || code === "DNK" || code === "DENMARK" || code === "DANMARK";
}

export function isSjaelland(postcode: number): boolean {
  if (!Number.isInteger(postcode)) return false;
  if (postcode >= 3700 && postcode <= 3799) return false;
  if (FERRY_ISLANDS.has(postcode)) return false;
  if (postcode >= 1000 && postcode <= 3699) return true;
  if (postcode >= 4000 && postcode <= 4799) return true;
  return false;
}

export function evaluatePostcode(
  postalCode: string | number,
  country: string = "DK"
): CoverageCheckResult {
  if (!isDenmark(country)) {
    return {
      eligible: false,
      normalizedPostal: null,
      deliveryWindow: null,
      reason: "Kun levering i Danmark (DK).",
    };
  }
  const zip = normalizePostcode(postalCode);
  if (zip === null) {
    return {
      eligible: false,
      normalizedPostal: null,
      deliveryWindow: null,
      reason: "Ugyldigt dansk postnummer (skal være 4 cifre).",
    };
  }
  const postalStr = String(zip).padStart(4, "0");
  if (zip >= 3700 && zip <= 3799) {
    return {
      eligible: false,
      normalizedPostal: postalStr,
      deliveryWindow: null,
      reason: "Bornholm er ikke dækket af EMA Kurer.",
    };
  }
  if (FERRY_ISLANDS.has(zip)) {
    return {
      eligible: false,
      normalizedPostal: postalStr,
      deliveryWindow: null,
      reason: "Ikke-brofaste øer (4244, 4245, 4305, 4592) er ikke dækket af EMA Kurer.",
    };
  }
  if (!isSjaelland(zip)) {
    return {
      eligible: false,
      normalizedPostal: postalStr,
      deliveryWindow: null,
      reason: "Postnummeret ligger uden for EMA Kurers område på Sjælland.",
    };
  }
  return {
    eligible: true,
    normalizedPostal: postalStr,
    deliveryWindow: "18:15-22:30 (hverdage på Sjælland, tørre standardpakker maks. 11 kg)",
    reason: "Dækket af EMA Kurer på Sjælland (kræver aktiv hub-dækning).",
  };
}
