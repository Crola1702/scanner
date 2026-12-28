export const FILTER_NAMES = { magic: 'Mejorado', gray: 'Grises', bw: 'Blanco y negro', original: 'Original' };

export function preferredFilter() {
  const saved = localStorage.getItem('filter');
  return saved in FILTER_NAMES ? saved : 'magic';
}
export const rememberFilter = (filter) => localStorage.setItem('filter', filter);
