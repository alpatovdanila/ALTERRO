const signs: Record<string, string> = {
  overload: 'M26 3 10 26h11l-4 19 21-27H26l5-15z M16 9 6 23m29 3-10 14',
  deadhand:
    'M24 5v10m0 18v10M5 24h10m18 0h10 M24 8a16 16 0 1 1-.01 0 M24 19a5 5 0 1 1-.01 0 M28 20 42 6l-7 1-7 7z',
  runandgun:
    'm27 6 7 3-2 7-7-3z M14 16l7-1 9 5 4 6 8-2 M27 18l-6 10 10 4-2 10 M22 27l-6 9H5m2-14h9M4 28h9M9 10h10',
  twinbarrel: 'M9 32V15l6-9 6 9v17z M27 32V15l6-9 6 9v17z M8 37h14m4 0h14 M10 18h10m8 0h10M9 41h12m6 0h12',
  sharpened: 'M8 40 14 25 36 4l8 8-22 22zM14 25l8 9M24 19l11-11M8 33l7 7',
  plate: 'M24 4 41 10v12q-1 13-17 22Q8 35 7 22V10z M24 14v18m-9-9h18',
  burn: 'M23 4q6 12 0 17l-5-8C-5 41 29 54 38 35q6-15-15-31z M28 40q5-7-3-13-9 9-2 14',
  crit: 'M3 24Q24-4 45 24 24 52 3 24zM24 15a9 9 0 1 0 .1 0M24 21v6m-3-3h6',
  leech: 'M24 4C19 14 9 21 9 30a15 14 0 0 0 30 0C39 21 29 14 24 4z M17 30h14m-7-7v14',
  ricochet: 'M5 39 22 8l12 24 8-16m-9 3 9-3 1 10 M5 7h30',
  sabatons: 'M9 6h22l-5 17 15 9v8H14v-9l4-13M5 13h18M3 21h16M14 35h26',
  adrenal: 'M4 24h10l6-17 7 34 6-17h11 M7 10h6m-3-3v6',
  pierce: 'M3 24h40l-9-9m9 9-9 9 M12 7v11m0 12v11M23 7v11m0 12v11',
  litany: 'M5 18a20 20 0 0 1 36-4l-2-9m2 9-10-1M43 30a20 20 0 0 1-36 4l2 9m-2-9 10 1M14 24h20',
  whetted: 'M6 38 24 20l18 18 M6 24 24 6l18 18M24 31v12',
  'tier-rite': 'M8 38 24 28l16 10V27L24 17 8 27zM8 15 24 5l16 10',
  split: 'M24 43V7l-6 6m6-6 6 6M24 38 7 22V12l6 6m11 20 17-16V12l-6 6',
  overcharge: 'M24 4 5 39h38zM24 15v12m0 4v3',
  vitality: 'M5 24h11l5-15 7 30 5-15h10',
  rank: 'M24 4 43 23 24 42 5 23z M24 15 32 23 24 31 16 23z',
  down: 'M6 12l18 12 18-12 M6 24l18 12 18-12',
};

export function sign(id: string) {
  return `<svg viewBox="0 0 48 48" class="sign" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="2.6" stroke-linejoin="bevel" stroke-linecap="square"><path d="${signs[id] ?? signs.rank}"/></svg>`;
}

// Single path wordmark, with negative cuts through the heavy strokes.
export const logo = `<svg class="wordmark" viewBox="0 0 512 76" role="img" aria-label="ALTERRO">
<g fill="currentColor" fill-rule="evenodd">
<path d="M0 75 28 1H51L78 75H56L39 23 22 75Z"/>
<path fill="var(--ember)" d="m31 66 8-23 8 23Z"/>
<path d="M84 1h20v57h36v17H84zM132 1h65v17h-22v57h-21V18h-22z"/>
<path d="M206 1h61v17h-41v12h34v15h-34v13h41v17h-61z"/>
<path id="letter-r" d="M279 75V1h55l11 11v26l-10 10 14 27h-23l-13-26h-8V33h19V18h-25v57z"/>
<use href="#letter-r" x="79"/>
<path d="M435 13 447 1h53l12 12v50l-12 12h-53l-12-12zM456 21v34l3 3h29l3-3V21l-3-3h-29z"/>
</g></svg>`;
