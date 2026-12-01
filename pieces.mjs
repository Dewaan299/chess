const shapes = {
  p: '<circle cx="24" cy="15" r="7"/><path d="M19 23h10l2 12H17zM14 36h20v5H14z"/>',
  r: '<path d="M12 8h6v6h4V8h4v6h4V8h6v12l-5 4 2 12H15l2-12-5-4zM12 37h24v5H12z"/>',
  n: '<path d="m14 36 3-10 10-7-7-1-6 5-5-4L22 8l9 1 5 10-2 17zM12 37h25v5H12z"/><circle cx="25" cy="14" r="1.5" fill="currentColor" stroke="none"/><path d="m21 9 1-5 5 5"/>',
  b: '<path d="M24 7c-15 11-13 19-4 23l-4 6h16l-4-6c9-4 11-12-4-23zM12 37h24v5H12z"/><path d="m25 14-5 8" fill="none"/>',
  q: '<path d="m11 18 7 7 6-13 6 13 7-7-5 18H16zM13 37h22v5H13z"/><circle cx="10" cy="15" r="3"/><circle cx="24" cy="9" r="3"/><circle cx="38" cy="15" r="3"/>',
  k: '<path d="M24 4v12m-5-7h10" fill="none" stroke-width="3.5"/><path d="M24 18c-12-13-20 4-9 13l2 5h14l2-5c11-9 3-26-9-13zM13 37h22v5H13z"/>'
};
export function pieceSvg(type, color) {
  const light = color === 'w';
  return `<svg class="piece" viewBox="0 0 48 48" aria-hidden="true" style="color:${light ? '#263b50' : '#f0e6d6'}"><g fill="${light ? '#fff9ec' : '#21364a'}" stroke="${light ? '#263b50' : '#c3d4df'}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">${shapes[type] || ''}</g></svg>`;
}
export const PIECE_NAMES = {p:'بيدق',r:'رخ',n:'حصان',b:'فيل',q:'وزير',k:'ملك'};
