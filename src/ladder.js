// Pure logic: try qualities from high to low until the result fits the limit.
// No DOM, no PDF code, so it is testable with a fake encoder.

export const QUALITY_STEPS = [0.8, 0.6, 0.4, 0.25];

// encode(quality) must return { size, data } (size in bytes). It may be async.
// Returns { quality, size, data, met, attempts } or { error }.
export async function runQualityLadder(encode, limitBytes, steps = QUALITY_STEPS) {
  if (!steps.length) return { error: "No quality steps given" };

  const attempts = [];
  let last = null;

  for (const quality of steps) {
    const { size, data } = await encode(quality);
    attempts.push({ quality, size });
    last = { quality, size, data };
    if (size <= limitBytes) {
      return { ...last, met: true, attempts };   // best quality that fits
    }
  }
  // Nothing fit: return the smallest attempt, flagged honestly
  return { ...last, met: false, attempts };
}
