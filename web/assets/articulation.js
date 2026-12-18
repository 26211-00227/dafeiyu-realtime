// Gentle vowel shaping from the audio actually being played. This estimates
// resonances rather than relying on a timer or an assumed reading speed.
export function articulation(data, spectrum, sampleRate) {
  let energy = 0;
  for (const sample of data) {
    const amplitude = (sample - 128) / 128;
    energy += amplitude * amplitude;
  }
  const rms = Math.sqrt(energy / Math.max(1, data.length));
  const opening = Math.min(1, Math.max(0, Math.sqrt(rms) * 2.12 - 0.065));
  if (opening < 0.05 || !spectrum?.length) return { opening, rounded: 0, wide: 0 };
  const hz = sampleRate / (spectrum.length * 2);
  const band = (a, b) => {
    let maximum = -100;
    for (let i = Math.ceil(a / hz); i < Math.min(spectrum.length, b / hz); i++)
      maximum = Math.max(maximum, spectrum[i]);
    return maximum;
  };
  const lower = band(330, 790),
    middle = band(790, 1430),
    upper = band(1820, 3310);
  const clamp = (x) => Math.max(0, Math.min(x, 1));
  // Broad smile for forward, bright vowels and a smaller opening for
  // rounded ones. Dampen consonants and unvoiced pauses.
  const voiced = clamp((lower + 76) / 37);
  const rounded = clamp((Math.max(lower, middle) - upper - 11) / 21) * voiced * opening;
  const wide = clamp((upper - middle + 2) / 16) * voiced * opening;
  return { opening: opening * (1 - 0.14 * rounded), rounded, wide };
}
