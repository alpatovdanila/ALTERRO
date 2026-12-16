import { t } from './i18n';

// Use the hand-lettered versions for the studio signature. Custom copy from
// the text editor remains visible even when it differs from the artwork.
const label = t('boot.present');
const caption = document.getElementById('presents')!;
const lettering = label === 'presents' ? 'presents' : label === 'представляет' ? 'presents-ru' : null;
if (lettering) {
  const img = new Image();
  img.className = lettering;
  img.alt = label;
  img.src = import.meta.env.BASE_URL + 'studio/' + lettering + '.svg';
  caption.append(img);
} else {
  caption.textContent = label;
}

// No scene imports or model preloads until the studio card has finished.
const card = document.querySelector<HTMLButtonElement>('#studio-intro')!;
let finish: () => void;
export const introDone = new Promise<void>((resolve) => {
  finish = resolve;
});
const timer = setTimeout(dismissIntro, 5000);
// Keep the game and its input module out of the studio animation.
let frame = requestAnimationFrame(checkSkip);
function checkSkip() {
  if (document.hasFocus()) {
    let pads;
    try {
      pads = navigator.getGamepads?.();
    } catch {
      return;
    }
    if (
      pads?.some(
        (p) => p?.connected && (p.buttons[0]?.pressed || p.buttons[1]?.pressed || p.buttons[9]?.pressed),
      )
    ) {
      document.body.classList.add('using-gamepad');
      dismissIntro();
      return;
    }
  }
  frame = requestAnimationFrame(checkSkip);
}
function skip(e: KeyboardEvent) {
  if (['Escape', 'Space', 'Enter'].includes(e.code)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    dismissIntro();
  }
}
function dismissIntro() {
  clearTimeout(timer);
  cancelAnimationFrame(frame);
  window.removeEventListener('keydown', skip, true);
  card.disabled = true;
  finish();
}
card.addEventListener('click', dismissIntro, { once: true });
window.addEventListener('keydown', skip, true);
