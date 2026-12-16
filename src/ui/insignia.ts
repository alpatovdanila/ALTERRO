const signs: Record<string, string> = {
  settings: 'M6 11h20m10 0h6M6 24h6m10 0h20M6 37h20m10 0h6M26 6h10v10H26zM12 19h10v10H12zM26 32h10v10H26z',
  sound: 'M5 18h8L24 8v32L13 30H5z M31 17q6 7 0 14M37 10q12 14 0 28',
  mute: 'M5 18h8L24 8v32L13 30H5z M32 18l11 12m0-12L32 30',
  overload: 'M26 3 10 26h11l-4 19 21-27H26l5-15z M16 9 6 23m29 3-10 14',
  deadhand:
    'M24 3q5 5 5 12v8l4 7-6-2h-6l-6 2 4-7v-8q0-7 5-12z M20 15h8M24 32v12m-4-10v5m8-5v5 M13 24l-3-10-5-5-1 7 4 11 2 2 3-5z M35 24l3-10 5-5 1 7-4 11-2 2-3-5z M11 33l2 5m24-5-2 5',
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
  opening: 'M6 38 24 20l18 18 M6 24 24 6l18 18 M12 42h24',
  guard: 'M6 13 24 5l18 8v12Q38 38 24 43 10 38 6 25z M14 16h20v7Q30 34 24 35 18 34 14 23z',
  finisher: 'M7 6l17 16L41 6 M7 21l17 16 17-16 M12 43h24',
  rebirth: 'M5 22l10 3V14l9-10 9 10v11l10-3-7 12-12 9-12-9z M18 25h12m-6-6v12',
  split: 'M24 43V7l-6 6m6-6 6 6M24 38 7 22V12l6 6m11 20 17-16V12l-6 6',
  vitality: 'M5 24h11l5-15 7 30 5-15h10',
  rank: 'M24 4 43 23 24 42 5 23z M24 15 32 23 24 31 16 23z',
  back: 'M20 9 5 24l15 15 M6 24h36',
  down: 'M6 12l18 12 18-12 M6 24l18 12 18-12',
};

export function sign(id: string) {
  return `<svg viewBox="0 0 48 48" class="sign" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="2.6" stroke-linejoin="bevel" stroke-linecap="square"><path d="${signs[id] ?? signs.rank}"/></svg>`;
}

// The visor and split chevron echo the armour in the hangar.
const wing = `
    <path d="M0 10h61l-4 9H11zm14 13h42l2 8H25zm15 12h30l3 7H39zm15 11h20l6 8H55z"/>
    <path d="M8 5h53v2H8zm53 15 7-11 13-6v8l-9 5-7 12z"/>
    <path d="M60 28h6l6 9v10l-5-4z"/>
`;
export const crest = `<svg class="crest" viewBox="0 0 174 68" fill="currentColor" aria-hidden="true">
  ${wing}<g transform="translate(174 0) scale(-1 1)">${wing}</g>
  <path fill-rule="evenodd" d="M84 0h6v9l11 6 6 13-4 6-2 14-9 9v-9H82v9l-9-9-2-14-4-6 6-13 11-6zM72 23l4 9 10 4-2-8zm30 0-4 9-10 4 2-8zm-20 15-3 7h16l-3-7z"/>
  <path d="m84 51 3-2 3 2v12l-3 4-3-4z"/>
</svg>`;

export function socket(id: string) {
  return `<span class="socket" aria-hidden="true">
    <svg class="dial" viewBox="0 0 100 100" fill="none" stroke="currentColor">
      <circle cx="50" cy="50" r="44" stroke-width="2" stroke-dasharray="54 15.115"/>
      <circle cx="50" cy="50" r="39" stroke-width="4" stroke-dasharray="1 4.105"/>
      <path d="M46 3h8l-4 7zM46 97h8l-4-7zM3 46v8l7-4zM97 46v8l-7-4z" fill="currentColor"/>
    </svg>${sign(id)}</span>`;
}

// The same engraving is stamped in metal on the loadout and on each card back.
const letterR = 'M279 75V1h55l11 11v26l-10 10 14 27h-23l-13-26h-8V33h19V18h-25v57z';
const lettering = `
<path d="M0 75 28 1H51L78 75H56L39 23 22 75Z"/>
<path fill="var(--ember)" d="m31 66 8-23 8 23Z"/>
<path d="M84 1h20v57h36v17H84zM132 1h65v17h-22v57h-21V18h-22z"/>
<path d="M206 1h61v17h-41v12h34v15h-34v13h41v17h-61z"/>
<path d="${letterR}"/><path transform="translate(79)" d="${letterR}"/>
<path d="M435 13 447 1h53l12 12v50l-12 12h-53l-12-12zM456 21v34l3 3h29l3-3V21l-3-3h-29z"/>
`;
export const cardSeal = `<span class="card-back" aria-hidden="true">${crest}
  <svg viewBox="0 0 512 76" fill="currentColor" fill-rule="evenodd">${lettering}</svg>
</span>`;

export const logo = `<svg class="wordmark" viewBox="0 0 512 76" role="img" aria-label="ALTERRO">
<defs>
<linearGradient id="stamp-metal" x2="0%" y2="100%">
  <stop stop-color="#fff5db"/><stop offset=".46" stop-color="#dfd5ba"/>
  <stop offset=".51" stop-color="#cdc4ad"/><stop offset="1" stop-color="#958971"/>
</linearGradient>
<pattern id="worn-stamp" patternUnits="userSpaceOnUse" width="512" height="76">
  <rect width="512" height="76" fill="url(#stamp-metal)"/>
  <image href="./pbr/recovery/concrete_floor_02/color.avif" width="512" height="76"
    preserveAspectRatio="xMidYMid slice" style="mix-blend-mode:overlay"/>
</pattern>
</defs>
<g fill="url(#worn-stamp)" fill-rule="evenodd">${lettering}</g></svg>`;
