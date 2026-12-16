// Count triangles in the final, decoded surface including every submesh.
// Keep the browser audit and the Blender pack step on the same ceilings.
export const limits = {
  Pelvis: 10000,
  Projector: 1600,
  Reactor: 1200,
  Flux: 550,
  marine: 15000,
  shielded: 15000,
  crawler: 1500,
  ram: 2600,
  husk: 3600,
  polyp: 2200,
  spitter: 4200,
  bulwark: 4800,
  wretch: 4400,
  bombardier: 3000,
  incendiary: 3300,
  foreman: 8200,
  crew0: 3500,
  crew1: 3500,
  crew2: 3500,
  Blade: 8,
  Bolt: 80,
  Flare: 50,
  Shrapnel: 20,
  Scree: 20,
  Sliver: 30,
  Stain: 8,
  Canister: 240,
  Casket: 1100,
  Crate: 700,
  Cup: 120,
  Vial: 350,
  Fuel: 1200,
  Coupling: 170,
  Deck: 72,
  Girder: 48,
  Hatch: 240,
  Race: 700,
  Spindle: 260,
  Stem: 44,
  Trim: 32,
  Washer: 60,
  Cliff0: 260,
  Cliff1: 260,
  Cliff2: 260,
  Cliff3: 260,
  Cliff4: 260,
  Cliff5: 260,
  Condenser: 5400,
  Crucible: 1400,
  Fracture: 1450,
  Isolator: 1300,
  Nacelle: 3300,
  Orchid: 100,
  Rover: 5000,
  ServiceBreach: 920,
};

export function checkModels(counts) {
  const marine = counts.Pelvis + counts.Reactor + 2 * counts.Projector + 2; // contact shadow
  const assets = { ...counts, marine, shielded: marine + 2 * counts.Flux };
  for (const asset of Object.keys(assets))
    if (!Object.hasOwn(limits, asset)) throw Error('Missing triangle budget for ' + asset);
  for (const [asset, budget] of Object.entries(limits)) {
    const count = assets[asset];
    if (!Number.isInteger(count) || count <= 0 || count > budget)
      throw Error('Triangle budget: ' + asset + ' (' + count + ' / ' + budget + ')');
  }
  return assets;
}
