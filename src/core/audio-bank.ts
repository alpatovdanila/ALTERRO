// The first line indexes complete Ogg streams by original clip ID. Web
// Audio detaches decode inputs, so pass each stream its own byte range.
export async function preloadAudio(ctx: BaseAudioContext, buffers: Map<string, AudioBuffer>, streams: string[]) {
  async function load(name: string) {
    const response = await fetch('audio/' + name);
    if (!response.ok) throw Error(name + ' HTTP ' + response.status);
    return response.arrayBuffer();
  }

  async function decode(name: string, data: ArrayBuffer) {
    buffers.set(name, await ctx.decodeAudioData(data));
  }

  async function effects() {
    const bank = await load('effects.bin');
    const end = new Uint8Array(bank).indexOf(10);
    if (end < 0) throw Error('Missing effect index');
    const index: Record<string, number> = JSON.parse(new TextDecoder().decode(new Uint8Array(bank, 0, end)));
    let offset = end + 1;
    const clips = Object.entries(index).map(([name, length]) => {
      const start = offset;
      offset += length;
      return decode(name, bank.slice(start, offset));
    });
    const results = await Promise.allSettled(clips);
    if (offset !== bank.byteLength || results.some((item) => item.status === 'rejected')) {
      throw Error('Incomplete sound bank');
    }
  }

  // An unavailable clip must not strand the player at the loading screen.
  const results = await Promise.allSettled([
    effects(),
    ...streams.map(async (file) => decode(file, await load(file))),
  ]);
  for (const result of results) if (result.status === 'rejected') console.warn('Audio:', result.reason);
}
