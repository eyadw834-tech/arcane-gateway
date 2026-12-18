/**
 * رسالة الترحيب اللي البوت بيبعتها لنفسه بعد الربط.
 * قصيرة، بلوكات صغيرة، وبعامية زي ما البوت بيتكلم.
 * أي بلوك فاضي بيتشال.
 */
const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/** ٦ بدل 6 — زي ما بنكتب في واتساب */
function arabicDigits(value) {
  return String(value)
    .split('')
    .map((digit) => ARABIC_DIGITS[Number(digit)] ?? digit)
    .join('');
}

export function buildWelcomeText({
  botName = 'ARCANE',
  whatItDoes = '',
  categories = [],
  menuCommand = '',
  developerName = '',
  channelLink = '',
  categoryLimit = 4
} = {}) {
  const blocks = [];

  blocks.push(`🌙 أهلاً بيك في ${botName}\n\nرقمك بقى متوصل والبوت جاهز`);

  if (whatItDoes) blocks.push(`*بيعمل إيه*\n${whatItDoes}`);

  if (categories.length) {
    const shown = categories.slice(0, categoryLimit);
    const rest = categories.length - shown.length;
    const lines = shown.map((c) => `• ${c}`);
    if (rest > 0) lines.push(`و ${arabicDigits(rest)} أقسام تانية في ${menuCommand}`);
    blocks.push(`*الأقسام*\n${lines.join('\n')}`);
  }

  if (menuCommand) blocks.push(`*المنيو*\nابعت ${menuCommand} وهتلاقي كل حاجة`);

  if (developerName) blocks.push(`*المطور*\n${developerName}\nالكارت تحت 👇`);

  if (channelLink) blocks.push(`*القناة*\n${channelLink}`);

  blocks.push('تحت أمرك في أي وقت 🌙');
  return blocks.join('\n\n');
}

export const DEFAULT_CATEGORIES = [
  'الذكاء الاصطناعي',
  'التحميل',
  'الترفيه',
  'الالعاب',
  'المجموعات',
  'المعلومات',
  'الوسائط',
  'الحمايه',
  'الملصقات',
  'الادوات'
];

export const DEFAULT_MENU_COMMAND = '.اوامر';
export const DEFAULT_CHANNEL = 'https://whatsapp.com/channel/0029Vb9QSn0DzgT6GXjQLf0h';
export const DEFAULT_PITCH = 'مساعد ذكي على واتساب في الخاص والجروبات';
