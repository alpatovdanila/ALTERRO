import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import wasm from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import wrapper from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';

// Vite supplies local hashed URLs under either Pages base. Share the
// decoder and its workers across the libraries, then retire them.
const assets = new LoadingManager().setURLModifier((file) => (file.endsWith('.wasm') ? wasm : wrapper));
const decoder = new DRACOLoader(assets).setWorkerLimit(2);
const loader = new GLTFLoader().setDRACOLoader(decoder);
export function loadModel(name: 'forge' | 'grafted' | 'marine' | 'salvage' | 'aftermath') {
  // The forge includes the small fittings used by every sector.
  const revision = '?rev=7';
  return loader.loadAsync(import.meta.env.BASE_URL + 'models/' + name + '.draco.glb' + revision);
}

export function finishModelLoading() {
  decoder.dispose();
}
