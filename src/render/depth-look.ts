// The key angles are degree offsets and exposure is in EV. Other controls use unit gains.
// Bypassing the look leaves the editable values intact for direct A/B comparison.
export interface DepthLook {
  enabled: boolean;
  azimuth: number;
  elevation: number;
  direct: number;
  ambient: number;
  shadow: number;
  indirect: number;
  specular: number;
  exposure: number;
  contrast: number;
  bloom: number;
  saturation: number;
  vignette: number;
}

export const depthDefaults: Readonly<DepthLook> = Object.freeze({
  enabled: true,
  azimuth: 0,
  elevation: 0,
  direct: 1,
  ambient: 1,
  shadow: 1,
  indirect: 1,
  specular: 1,
  exposure: 0,
  contrast: 1,
  bloom: 1,
  saturation: 1,
  vignette: 1,
});

// Direct highlights remain at physical strength. Remove uniform fill and
// retain a little coloured bounce for detail in the lee of the key light.
export const directionalLook = {
  azimuth: 20,
  elevation: -9,
  direct: 1.25,
  ambient: 0,
  indirect: 0.3,
  shadow: 1.4,
  contrast: 1.05,
  bloom: 0.8,
  exposure: 0.05,
};
export const depthLook: DepthLook = { ...depthDefaults, ...directionalLook };

export function activeLook(): Readonly<DepthLook> {
  return depthLook.enabled ? depthLook : depthDefaults;
}
