/**
 * بياخد رقم مكتوب بأي شكل ويرجّع أرقام بس بكود الدولة.
 * مثال: "+20 101 234 5678" -> "201012345678"
 */
export function normalizeNumber(input) {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  let s = String(input).trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  else if (s.startsWith('00')) s = s.slice(2);
  if (!/^\d{8,15}$/.test(s)) return null;
  // الرقم لازم يبدأ بكود دولة، مش بصفر محلي
  if (s.startsWith('0')) return null;
  return s;
}

export function maskNumber(number) {
  if (!number || number.length < 7) return '••••';
  return `+${number.slice(0, 3)}••••${number.slice(-3)}`;
}

export function prettyNumber(number) {
  return number ? `+${number}` : '';
}
