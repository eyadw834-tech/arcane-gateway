/**
 * رسالة الترحيب اللي البوت بيبعتها لنفسه بعد الربط.
 * قصيرة، بلوكات صغيرة، وبعامية زي ما البوت بيتكلم.
 * أي بلوك فاضي بيتشال.
 */
export function buildWelcomeText({
  botName = 'ARCANE',
  whatItDoes = '',
  categories = [],
  menuCommand = '',
  developerName = '',
  channelLink = ''
} = {}) {
  const blocks = [];

  blocks.push(`🌙 أهلاً بيك في ${botName}\n\nرقمك بقى متوصل والبوت جاهز`);

  if (whatItDoes) blocks.push(`*بيعمل إيه*\n${whatItDoes}`);

  if (categories.length) {
    blocks.push(`*الأقسام*\n${categories.map((c) => `• ${c}`).join('\n')}`);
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
