import { Bot, InlineKeyboard } from 'grammy';
import fs from 'node:fs/promises';
import path from 'node:path';
import { STATUS } from '../worker/manager.js';
import { prettyNumber } from '../shared/util/phone.js';

const STEPS = [
  '١) افتح واتساب على الموبايل',
  '٢) الإعدادات ← الأجهزة المرتبطة',
  '٣) دوس "ربط جهاز" ← "الربط برقم الهاتف"',
  '٤) اكتب الكود اللي فوق'
].join('\n');

const STATUS_AR = {
  [STATUS.starting]: 'بنجهز الجلسة',
  [STATUS.waiting]: 'مستني الكود يتكتب في واتساب',
  [STATUS.connected]: 'متوصل ✅',
  [STATUS.reconnecting]: 'بيحاول يرجع يتوصل',
  [STATUS.loggedOut]: 'اتفصل من واتساب',
  [STATUS.disconnected]: 'مقفول',
  [STATUS.expired]: 'الكود انتهى',
  [STATUS.failed]: 'فشل',
  [STATUS.replaced]: 'اتفتح من جهاز تاني',
  worker_down: 'السيرفر واقع'
};

const BINDINGS_FILE = path.resolve('./data/telegram-bindings.json');

async function loadBindings(logger) {
  try {
    const raw = await fs.readFile(BINDINGS_FILE, 'utf8');
    return new Map(Object.entries(JSON.parse(raw)));
  } catch (err) {
    if (err.code !== 'ENOENT') logger.warn({ err: err.message }, 'could not read telegram bindings');
    return new Map();
  }
}

async function saveBindings(bindings) {
  await fs.mkdir(path.dirname(BINDINGS_FILE), { recursive: true, mode: 0o700 });
  await fs.writeFile(BINDINGS_FILE, JSON.stringify(Object.fromEntries(bindings), null, 2), { mode: 0o600 });
}

function codeMessage(number, code, ttlMs, workerLabel) {
  const minutes = Math.max(1, Math.round(ttlMs / 60000));
  return [
    `كود الربط لرقم ${prettyNumber(number)}:`,
    '',
    `\`${code}\``,
    '',
    'خطوات الربط في واتساب:',
    STEPS,
    '',
    `الكود بيخلص خلال ${minutes} دقيقة تقريبًا. لو خلص اطلب كود جديد من الزرار اللي تحت.`,
    workerLabel ? `\nالجلسة بتاعتك شغالة على: ${workerLabel}` : '',
    '',
    'احنا عمرنا ما بنطلب باسورد واتساب — الكود بس هو اللي بيدخل.'
  ]
    .filter(Boolean)
    .join('\n');
}

export async function startTelegramBot({ service, registry, config, logger }) {
  if (!config.telegramToken) {
    logger.info('TELEGRAM_BOT_TOKEN is empty — telegram bot disabled, web stays up');
    return null;
  }

  const bot = new Bot(config.telegramToken);
  const bindings = await loadBindings(logger);
  const isAdmin = (ctx) => config.telegramAdminId && String(ctx.from?.id) === config.telegramAdminId;

  bot.catch((err) => {
    logger.error({ err: err.message, update: err.ctx?.update?.update_id }, 'telegram handler error');
  });

  bot.command('start', (ctx) =>
    ctx.reply(
      [
        'أهلاً 👋 ده بوت ربط ARCANE.',
        '',
        'ابعت رقم واتساب بتاعك بكود الدولة (من غير + ومن غير صفر في الأول)،',
        'مثال: 201234567890',
        '',
        'وهنبعتلك كود تكتبه في واتساب عند "الأجهزة المرتبطة ← الربط برقم الهاتف".',
        '',
        'أوامر: /status /disconnect /help'
      ].join('\n')
    )
  );

  bot.command('help', (ctx) =>
    ctx.reply(
      [
        'ابعت رقمك بكود الدولة وهتاخد كود ربط.',
        '',
        '/status — حالة الربط بتاعك',
        '/disconnect — تفصل الجلسة وتمسحها',
        '/id — ايدي تليجرام بتاعك',
        '',
        'لو الكود خلص، ابعت رقمك تاني أو دوس "كود جديد".'
      ].join('\n')
    )
  );

  bot.command('id', (ctx) => ctx.reply(`ايديك في تليجرام: ${ctx.from.id}`));

  bot.command('status', async (ctx) => {
    const ticket = bindings.get(String(ctx.chat.id));
    if (!ticket) return ctx.reply('مفيش رقم مربوط بالشات ده. ابعت رقمك الأول.');
    try {
      const snap = await service.status(ticket);
      return ctx.reply(
        `رقم ${snap.number}\nالحالة: ${STATUS_AR[snap.status] || snap.status}\nالسيرفر: ${snap.worker?.label || '-'}`
      );
    } catch {
      return ctx.reply('مفيش جلسة شغالة للرقم ده. ابعت رقمك تاني لو عايز تربط من جديد.');
    }
  });

  bot.command('disconnect', async (ctx) => {
    const ticket = bindings.get(String(ctx.chat.id));
    if (!ticket) return ctx.reply('مفيش رقم مربوط بالشات ده.');
    await service.disconnect(ticket).catch(() => null);
    bindings.delete(String(ctx.chat.id));
    await saveBindings(bindings);
    return ctx.reply('تم قطع الاتصال ومسح الجلسة. لو عايز ترجع، ابعت رقمك تاني.');
  });

  bot.command('admin', async (ctx) => {
    if (!isAdmin(ctx)) {
      return ctx.reply(
        config.telegramAdminId
          ? 'الأمر ده للأدمن بس.'
          : 'مفيش TELEGRAM_ADMIN_ID متسجل، فالأوامر الإدارية مقفولة. حط ايديك في المتغيرات.'
      );
    }
    const data = await service.overview();
    const lines = [
      `الجلسات: ${data.used}/${data.cap} — ووركرز شغالين: ${data.workers} — متوصلين: ${data.sessions.filter((s) => s.status === 'connected').length}`
    ];
    for (const worker of data.workers) {
      lines.push(
        `• ${worker.label} — ${worker.live}/${worker.cap} — ${worker.status === 'up' ? 'شغال' : 'واقع'}`
      );
    }
    if (!data.sessions.length) {
      lines.push('', 'مفيش جلسات دلوقتي.');
      return ctx.reply(lines.join('\n'));
    }
    const keyboard = new InlineKeyboard();
    for (const session of data.sessions.slice(0, 20)) {
      lines.push('', `+${session.number} — ${STATUS_AR[session.status] || session.status} — ${session.workerLabel}`);
      keyboard.text(`اقفل +${session.number.slice(0, 3)}…${session.number.slice(-3)}`, `kill:${session.number}`).row();
    }
    return ctx.reply(lines.join('\n'), { reply_markup: keyboard });
  });

  bot.on('message:text', async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) return;

    await ctx.reply('تمام، بجهز الكود…');
    try {
      const result = await service.pair(text, { surface: 'telegram', chatId: String(ctx.chat.id) });
      bindings.set(String(ctx.chat.id), result.ticket);
      await saveBindings(bindings);

      if (result.status === STATUS.connected) {
        return ctx.reply(`رقم ${result.number} متوصل بالفعل ✅`);
      }
      if (result.status === STATUS.waiting && result.code) {
        return ctx.reply(codeMessage(result.number, result.code, config.codeTtlMs, result.worker?.label), {
          parse_mode: 'Markdown',
          reply_markup: new InlineKeyboard()
            .text('🔄 كود جديد', `refresh:${result.ticket}`)
            .text('🔌 قطع الاتصال', `disconnect:${result.ticket}`)
        });
      }
      return ctx.reply('الجلسة بتتجهز، هبعتلك الكود أول ما ييجي.');
    } catch (err) {
      return ctx.reply(err.message || 'حصل خطأ، جرب تاني.');
    }
  });

  bot.callbackQuery(/^refresh:(.+)$/, async (ctx) => {
    const ticket = ctx.match[1];
    await ctx.answerCallbackQuery();
    try {
      const snap = await service.refresh(ticket);
      return ctx.reply(codeMessage(snap.number, snap.code, config.codeTtlMs, snap.worker?.label), {
        parse_mode: 'Markdown',
        reply_markup: new InlineKeyboard()
          .text('🔄 كود جديد', `refresh:${ticket}`)
          .text('🔌 قطع الاتصال', `disconnect:${ticket}`)
      });
    } catch (err) {
      return ctx.reply(err.message || 'مش قادر أطلع كود جديد، جرب تاني.');
    }
  });

  bot.callbackQuery(/^disconnect:(.+)$/, async (ctx) => {
    const ticket = ctx.match[1];
    await ctx.answerCallbackQuery();
    await service.disconnect(ticket).catch(() => null);
    for (const [chatId, bound] of bindings) {
      if (bound === ticket) bindings.delete(chatId);
    }
    await saveBindings(bindings);
    return ctx.reply('تم قطع الاتصال ومسح الجلسة.');
  });

  bot.callbackQuery(/^kill:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) {
      await ctx.answerCallbackQuery({ text: 'الأمر ده للأدمن بس', show_alert: true });
      return;
    }
    await ctx.answerCallbackQuery({ text: 'بتحاول تقفل…' });
    try {
      await service.kill(ctx.match[1]);
      return ctx.editMessageText(`تم قفل جلسة +${ctx.match[1].slice(0, 3)}…${ctx.match[1].slice(-3)}`);
    } catch {
      return ctx.editMessageText('مش لاقي الجلسة دي، يمكن اتقفلت خلاص.');
    }
  });

  // إشعارات الحالة
  const notifyTicket = async (ticket, text) => {
    const chatIds = [...bindings.entries()].filter(([, t]) => t === ticket).map(([id]) => id);
    for (const chatId of chatIds) {
      try {
        await bot.api.sendMessage(chatId, text);
      } catch (err) {
        logger.warn({ err: err.message }, 'could not notify telegram chat');
      }
    }
  };

  registry.on('session_event', async ({ type, session }) => {
    if (!session?.ticket) return;
    if (type === 'connected') {
      await notifyTicket(session.ticket, 'تم الربط ✅\nالجلسة بقت شغالة مع ARCANE.');
    } else if (type === 'logged_out') {
      await notifyTicket(session.ticket, 'الجلسة اتفصلت من واتساب (اتشالت من الأجهزة المرتبطة).');
    } else if (type === 'failed') {
      await notifyTicket(session.ticket, 'حصلت مشكلة في الجلسة. ابعت رقمك تاني لو عايز تربط من جديد.');
    } else if (type === 'expired') {
      await notifyTicket(session.ticket, 'الكود انتهى من غير ما يتكتب. ابعت رقمك تاني عشان كود جديد.');
    } else if (type === 'disconnected' && session.settings?.notifyOnDrop) {
      await notifyTicket(session.ticket, 'الجلسة وقفت. تقدر ترجعها من صفحة إدارة جلستك أو تربط من جديد.');
    }
  });

  registry.on('worker_down', async (worker) => {
    const lines = `⚠️ السيرفر ${worker.label} وقع. ${worker.live} جلسة عليه بقت مش متاحة — أي حد منهم يقدر يربط من جديد.`;
    for (const chatId of bindings.keys()) {
      try {
        await bot.api.sendMessage(chatId, lines);
      } catch {
        /* ignore */
      }
    }
  });

  const me = await bot.api.getMe();
  logger.info({ username: me.username, id: me.id }, 'telegram bot authenticated');
  bot.start({ drop_pending_updates: true, onStart: (info) => logger.info({ username: info.username }, 'telegram polling started') });
  return bot;
}
