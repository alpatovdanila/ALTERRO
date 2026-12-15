import { forgeReady } from './render/forge';
import { crest, logo } from './ui/insignia';

document.getElementById('loader-title')!.innerHTML = logo;
document.querySelector('.brief-head')!.insertAdjacentHTML('beforeend', crest);

// Resolve the casting library before the stage constructs the hangar.
void forgeReady
  .then(() => import('./runtime'))
  .catch((error) => {
    console.error(error);
    document.getElementById('loader-text')!.textContent = 'ОШИБКА ЗАГРУЗКИ. ОБНОВИ СТРАНИЦУ.';
  });
