/**
 * The zoom ladder every part of the app names a view by: Smart Layers' bands,
 * the HUD's sector line and the settled notice all read these, so the same
 * view is never "Global" in one place and "Continental" in another.
 * @module data/viewBands
 */

/** Band boundary altitudes in metres: G0/G1, G1/G2, G2/G3, G3/G4, G4/G5, G5/G6. */
export const VIEW_BAND_BOUNDS_M = Object.freeze([
  7_000_000, 2_400_000, 800_000, 120_000, 45_000, 8_000,
]);

/** Stable ids of bands 0..6, widest first. */
export const VIEW_BAND_IDS = Object.freeze([
  'globe',
  'continental',
  'country',
  'regional',
  'metro',
  'city',
  'district',
]);

/**
 * The band (0 Globe .. 6 District) a camera altitude falls in, with no
 * hysteresis; Smart Layers adds its own around these bounds.
 * @param {number} altitudeM
 * @returns {number}
 */
export function viewBandIndex(altitudeM) {
  if (!Number.isFinite(altitudeM)) return 0;
  let band = 0;
  while (
    band < VIEW_BAND_BOUNDS_M.length &&
    altitudeM < VIEW_BAND_BOUNDS_M[band]
  )
    band += 1;
  return band;
}
