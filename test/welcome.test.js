import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWelcomeText, DEFAULT_CATEGORIES } from '../src/shared/welcome.js';

test('رسالة الترحيب فيها كل الحاجات الحقيقية', () => {
  const text = buildWelcomeText({
    botName: 'ARCANE',
    whatItDoes: 'مساعد ذكي على واتساب في الخاص والجروبات',
    categories: DEFAULT_CATEGORIES,
    menuCommand: '.اوامر',
    developerName: 'Eyad Wael',
    channelLink: 'https://whatsapp.com/channel/0029Vb9QSn0DzgT6GXjQLf0h'
  });

  assert.match(text, /ARCANE/);
  assert.match(text, /\.اوامر/);
  assert.doesNotMatch(text, /\/menu/);
  assert.doesNotMatch(text, /\/help/);
  assert.match(text, /0029Vb9QSn0DzgT6GXjQLf0h/);
  for (const category of DEFAULT_CATEGORIES.slice(0, 4)) assert.ok(text.includes(category), category);
  assert.doesNotMatch(text, /الوسائط/, 'باقي الأقسام مش متعددة');
  assert.match(text, /و ٦ أقسام تانية في \.اوامر/);
  assert.ok(text.split('\n\n').length <= 8, 'الرسالة مش طويلة');
});

test('البلوكات الفاضية بتتشال', () => {
  const text = buildWelcomeText({ botName: 'ARCANE' });
  assert.doesNotMatch(text, /الأقسام/);
  assert.doesNotMatch(text, /القناة/);
});
