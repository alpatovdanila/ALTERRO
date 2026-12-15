import { forgeReady } from './render/forge';

// Resolve the casting library before the stage constructs the hangar.
void forgeReady
  .then(() => import('./runtime'))
  .catch((error) => {
    console.error(error);
    document.getElementById('loader-text')!.textContent = 'ОШИБКА ЗАГРУЗКИ. ОБНОВИ СТРАНИЦУ.';
  });
