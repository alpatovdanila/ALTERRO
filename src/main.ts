import { introDone } from './intro';
import { t } from './i18n';

// Keep the startup graph tiny. Show the ship and let the browser paint it
// before evaluating Three, creating the GL context or decoding any meshes.
async function launch() {
  await introDone;
  const [, { logo, crest }] = await Promise.all([import('./style.css'), import('./ui/insignia')]);
  document.getElementById('loader-title')!.innerHTML = logo;
  document.querySelector('.brief-head')!.insertAdjacentHTML('beforeend', crest);
  document.getElementById('app')!.hidden = false;
  document.getElementById('studio-intro')!.remove();
  await new Promise((resolve) => setTimeout(resolve, 80));
  // Overlap the two largest surface atlases with model decoding. Use the
  // same CORS mode as Three's loader so the requests can be reused.
  for (const href of ['pbr/grain.avif', 'pbr/relief.avif?rev=2']) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    link.crossOrigin = 'anonymous';
    link.href = href;
    document.head.append(link);
  }
  const { forgeReady } = await import('./render/forge');
  await forgeReady;
  await import('./runtime');
}
void launch().catch((error) => {
  console.error(error);
  document.getElementById('studio-intro')?.remove();
  document.getElementById('app')!.hidden = false;
  const label = document.getElementById('loader-text')!;
  label.style.color = '#ffe4b6';
  label.textContent = t('boot.error');
});
