// Shared by the load runner and the System view, including reports saved by older versions.
export function timingStats(values, targetMs) {
  const sorted = values.toSorted((a, b) => a - b);
  const samples = sorted.length;
  const p95 = sorted[Math.ceil(samples * 0.95) - 1];
  return {
    samples,
    medianMs: samples ? Math.round(sorted[Math.floor((samples - 1) / 2)]) : null,
    p95Ms: samples ? Math.round(p95) : null,
    maxMs: samples ? Math.round(sorted.at(-1)) : null,
    ...(targetMs === undefined ? {} : { pass: samples ? p95 < targetMs : null }),
  };
}

export function timingResult(item) {
  if (!(item.samples > 0) || !Number.isFinite(item.medianMs) || !Number.isFinite(item.p95Ms) || typeof item.pass !== 'boolean') return 'Not measured';
  return item.pass ? 'Met' : 'Not met';
}
