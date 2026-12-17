// Count triangles in the final, decoded surface including every submesh.
// Keep the browser audit and the Blender pack step on the same ceilings.
export const propLimits = {
  CinderTree: 1800,
  Hatchback: 2500,
  DropBell: 2700,
  AirCart: 3000,
  LiftTruck: 2700,
  CryoCrate: 2500,
  Quilt: 900,
  KitBag: 950,
  TeaUrn: 1900,
  Supper: 800,
  Heliotrope: 3300,
  Governor: 1200,
  Impeller: 1200,
  Shroud: 1000,
  Chiller: 1200,
  LeadCase: 1200,
  ControlRod: 500,
  NavStand: 1700,
  Meridian: 800,
  Globe: 1200,
  HotRound: 550,
  ColdRound: 550,
  LoadClaw: 1300,
  Sleeve: 560,
  Plunger: 540,
  Manometer: 730,
  BunkLamp: 400,
  StreetBin: 665,
  StreetLamp: 785,
  DuctRotor: 920,
  DuctGrille: 2650,
  HullRib: 1170,
  Rime: 560,
  Parachute: 2100,
};
const originalLimits = {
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

export const limits = { ...originalLimits, ...propLimits };

export function checkModels(counts, group = 'all') {
  const budgets = group === 'props' ? propLimits : group === 'original' ? originalLimits : limits;
  const marine = counts.Pelvis + counts.Reactor + 2 * counts.Projector + 2; // contact shadow
  const assets = group === 'props' ? counts : { ...counts, marine, shielded: marine + 2 * counts.Flux };
  for (const asset of Object.keys(assets))
    if (!Object.hasOwn(budgets, asset)) throw Error('Missing triangle budget for ' + asset);
  for (const [asset, budget] of Object.entries(budgets)) {
    const count = assets[asset];
    if (!Number.isInteger(count) || count <= 0 || count > budget)
      throw Error('Triangle budget: ' + asset + ' (' + count + ' / ' + budget + ')');
  }
  return assets;
}
