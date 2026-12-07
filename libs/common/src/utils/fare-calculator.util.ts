/**
 * FareCalculator del servidor (TepozGo).
 * Replica la lógica de referencia justa: tarifa mínima local, tramos por km,
 * recargo nocturno y tope anti-abuso (1.6x) para validar ofertas de choferes.
 */

export interface FareCalculationResult {
  distanceKm: number;
  etaMinutes: number;
  isNightRate: boolean;
  baseFareMxn: number;
  suggestedFareMxn: number;
  minAllowedMxn: number;
  maxAllowedMxn: number;
}

const LOCAL_MIN_FARE_MXN = 50;
const NIGHT_MULTIPLIER = 1.25;
const ANTI_ABUSE_MAX_MULTIPLIER = 1.6;
const MIN_DISCOUNT_MULTIPLIER = 0.75;
const AVERAGE_CITY_SPEED_KMH = 26;

export function calculateHaversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export function estimateEtaMinutes(distanceKm: number, speedKmh = AVERAGE_CITY_SPEED_KMH): number {
  if (distanceKm <= 0) return 1;
  return Math.max(1, Math.ceil((distanceKm / speedKmh) * 60));
}

export function isNightHour(date: Date = new Date()): boolean {
  // Hora exacta en zona horaria America/Mexico_City independientemente de UTC del servidor
  const hourStr = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Mexico_City',
    hour: 'numeric',
    hour12: false,
  }).format(date);
  const hour = Number(hourStr) % 24;
  return hour >= 22 || hour < 6;
}

export function calculateFairFare(
  distanceKm: number,
  referenceDate: Date = new Date(),
): FareCalculationResult {
  const safeDistance = Math.max(0, distanceKm);
  let subtotal = LOCAL_MIN_FARE_MXN;

  // Tramos progresivos por km (adaptable a tarifas locales de Tepoztlán)
  if (safeDistance > 2 && safeDistance <= 6) {
    subtotal += (safeDistance - 2) * 14;
  } else if (safeDistance > 6 && safeDistance <= 15) {
    subtotal += 4 * 14 + (safeDistance - 6) * 12;
  } else if (safeDistance > 15) {
    subtotal += 4 * 14 + 9 * 12 + (safeDistance - 15) * 11;
  }

  const night = isNightHour(referenceDate);
  const rawSuggested = night ? subtotal * NIGHT_MULTIPLIER : subtotal;
  const suggestedFareMxn = Math.max(LOCAL_MIN_FARE_MXN, Math.round(rawSuggested / 5) * 5);

  const minAllowedMxn = Math.max(
    LOCAL_MIN_FARE_MXN * 0.8,
    Math.floor((suggestedFareMxn * MIN_DISCOUNT_MULTIPLIER) / 5) * 5,
  );
  const maxAllowedMxn = Math.ceil((suggestedFareMxn * ANTI_ABUSE_MAX_MULTIPLIER) / 5) * 5;

  return {
    distanceKm: Number(safeDistance.toFixed(2)),
    etaMinutes: estimateEtaMinutes(safeDistance),
    isNightRate: night,
    baseFareMxn: LOCAL_MIN_FARE_MXN,
    suggestedFareMxn,
    minAllowedMxn,
    maxAllowedMxn,
  };
}

export function validateOfferAgainstFare(
  offeredPriceMxn: number,
  suggestedFareMxn: number,
): { valid: boolean; minAllowedMxn: number; maxAllowedMxn: number } {
  const minAllowedMxn = Math.max(
    LOCAL_MIN_FARE_MXN * 0.8,
    Math.floor((suggestedFareMxn * MIN_DISCOUNT_MULTIPLIER) / 5) * 5,
  );
  const maxAllowedMxn = Math.ceil((suggestedFareMxn * ANTI_ABUSE_MAX_MULTIPLIER) / 5) * 5;

  return {
    valid: offeredPriceMxn >= minAllowedMxn && offeredPriceMxn <= maxAllowedMxn,
    minAllowedMxn,
    maxAllowedMxn,
  };
}
