/**
 * بيبني رسالة الترحيب اللي البوت بيبعتها لنفسه بعد الربط.
 * كل بلوك اختياري: اللي فاضي بيتشال، عشان الرسالة تفضل قصيرة ومظبوطة.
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

  blocks.push(`🌙 أهلاً بيك في ${botName}\n\nرقمك بقى متوصل، والبوت جاهز يشتغل معاك.`);

  if (whatItDoes) blocks.push(`*البوت بيعمل إيه*\n${whatItDoes}`);

  if (categories.length) {
    blocks.push(`*الأقسام*\n${categories.map((c) => `• ${c}`).join('\n')}`);
  }

  if (menuCommand) blocks.push(`*إزاي تفتح المنيو*\nاكتب: ${menuCommand}`);

  if (developerName) blocks.push(`*المطور*\n${developerName} — كارت التواصل تحت 👇`);

  if (channelLink) blocks.push(`*القناة*\n${channelLink}`);

  blocks.push('محتاج مساعدة في أي وقت؟ اكتب /help');
  return blocks.join('\n\n');
}
