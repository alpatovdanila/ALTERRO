const roundDb = (value) => Number(value.toFixed(2));

// Inspect the decoded signal at native speed, before any game gain or EQ.
// Onset is the first sample within 20 dB of this clip's peak, not device latency.
function measure(file, buffer) {
  const { numberOfChannels: channels, sampleRate, length } = buffer;
  if (![1, 2].includes(channels) || !Number.isFinite(sampleRate) || sampleRate <= 0 || !length)
    throw Error('Invalid effect format: ' + file);
  const left = buffer.getChannelData(0);
  const right = channels === 2 ? buffer.getChannelData(1) : left;
  const windowSize = Math.min(length, Math.max(1, Math.round(sampleRate * 0.05)));
  const energy = (i) => (left[i] ** 2 + right[i] ** 2) / 2;
  let peak = 0, total = 0, mono = 0, rolling = 0, loudest = 0;
  for (let i = 0; i < length; i++) {
    const l = left[i], r = right[i];
    if (!Number.isFinite(l) || !Number.isFinite(r)) throw Error('Non-finite effect sample: ' + file);
    peak = Math.max(peak, Math.abs(l), Math.abs(r));
    const power = energy(i);
    total += power;
    mono += ((l + r) / 2) ** 2;
    rolling += power;
    if (i >= windowSize) rolling -= energy(i - windowSize);
    loudest = Math.max(loudest, rolling);
  }
  if (!peak) throw Error('Silent effect: ' + file);
  let onset = 0;
  while (Math.max(Math.abs(left[onset]), Math.abs(right[onset])) < peak * 0.1) onset++;
  let lead = 0;
  while (lead < length && Math.max(Math.abs(left[lead]), Math.abs(right[lead])) < 0.01) lead++;
  return {
    channels,
    durationMs: Math.round((1000 * length) / sampleRate),
    onsetMs: Math.round((1000 * onset) / sampleRate),
    belowMinus40Ms: Math.floor((1000 * lead) / sampleRate),
    peakDbfs: roundDb(20 * Math.log10(peak)), // sample peak, not true peak
    rms50Dbfs: roundDb(10 * Math.log10(loudest / windowSize)),
    // Energy lost folding to (L+R)/2 vs mean channel energy. Cap total cancellation for JSON.
    monoLossDb: roundDb(-10 * Math.log10(Math.max(1e-12, mono / total))),
  };
}

export function auditBank(buffers, library, trims) {
  // Decode completion order varies between runs. Keep report diffs stable.
  const clips = Object.fromEntries(
    [...buffers.keys()].sort().map((file) => [file, measure(file, buffers.get(file))]),
  );
  // Only suggest trims for the recorded impact set. Use the unmodified
  // signal to protect the attack, and never boost quiet variants.
  const suggested = {};
  for (const [file, clip] of Object.entries(clips)) {
    if (!/^hit\d+\.flac$/.test(file)) continue;
    suggested[file] = {
      skipMs: Math.max(0, Math.min(clip.belowMinus40Ms, clip.onsetMs) - 10),
      trimDb: Math.min(0, Math.floor((-7 - clip.rms50Dbfs) * 2) / 2),
    };
  }
  const families = {};
  for (const [name, { files, vol }] of Object.entries(library)) {
    if (!files.length || !Number.isFinite(vol) || vol <= 0) throw Error('Invalid effect family: ' + name);
    for (const file of files)
      if (!Object.hasOwn(clips, file)) throw Error('Missing effect for ' + name + ': ' + file);
    const onsets = files.map((file) => clips[file].onsetMs);
    const adjusted = files.map((file) => clips[file].onsetMs - (trims[file]?.skipMs ?? 0));
    // Family levels include the authored linear volume only. Onsets remain at native speed.
    const gainDb = 20 * Math.log10(vol);
    const levels = files.map((file) => clips[file].rms50Dbfs + gainDb);
    const trimmed = levels.map((level, i) => level + (trims[files[i]]?.trimDb ?? 0));
    const min = Math.min(...levels), max = Math.max(...levels);
    families[name] = {
      count: files.length,
      vol,
      minOnsetMs: Math.min(...onsets),
      maxOnsetMs: Math.max(...onsets),
      minRms50Dbfs: roundDb(min),
      maxRms50Dbfs: roundDb(max),
      spreadDb: roundDb(max - min),
      trimmedSpreadDb: roundDb(Math.max(...trimmed) - Math.min(...trimmed)),
      trimmedMaxOnsetMs: Math.max(...adjusted),
    };
  }
  return { clips, families, suggested };
}
