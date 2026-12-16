import { LoadingManager } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import wasm from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import wrapper from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';

// Vite supplies local hashed URLs under either Pages base. Share the
// decoder and its workers across the four libraries, then retire them.
const assets = new LoadingManager().setURLModifier((file) => (file.endsWith('.wasm') ? wasm : wrapper));
const decoder = new DRACOLoader(assets).setWorkerLimit(2);
const loader = new GLTFLoader().setDRACOLoader(decoder);
export function loadModel(name: 'forge' | 'grafted' | 'marine' | 'salvage') {
  // Match the preload in index.html. Earlier cached bundles lack the incendiary and new crew.
  const revision = name === 'grafted' ? '?rev=2' : '';
  return loader.loadAsync(import.meta.env.BASE_URL + 'models/' + name + '.draco.glb' + revision);
}

export function finishModelLoading() {
  decoder.dispose();
}
