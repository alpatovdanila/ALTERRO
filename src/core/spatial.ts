export type Point = Readonly<{ x: number; z: number }>;

// The camera always looks up the arena. Use the player's feet for distance
// and world +X for right, independent of aim, shake, zoom and screen size.
export function spatialMix(listener: Point, source: Point, warning: boolean) {
  const dx = source.x - listener.x;
  const dz = source.z - listener.z;
  const distance = Math.hypot(dx, dz);
  // Soften the bearing near the player. Crossing the listener must not
  // switch ears abruptly. Keep some signal in both speakers even at the edge.
  const pan = (0.8 * dx) / Math.hypot(distance, 5);
  const falloff = Math.min(1, Math.max(0, (distance - 2) / 18));
  const gain = 10 ** ((warning ? -6 : -16) * falloff / 20);
  return { pan, gain };
}

export function connectPoint(input: GainNode, pan: number, output: AudioNode) {
  // Many impacts are off-centre stereo recordings. Fold only point sources
  // before equal-power panning so their recorded bias can't reverse a cue.
  input.channelCount = 1;
  input.channelCountMode = 'explicit';
  const panner = input.context.createStereoPanner();
  panner.pan.value = pan;
  input.connect(panner).connect(output);
}
