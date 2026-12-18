export class AppError extends Error {
  constructor(code, httpStatus, message) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

export const ERRORS = {
  invalidNumber: () =>
    new AppError(
      'invalid_number',
      400,
      'الرقم مش مظبوط. اكتبه بكود الدولة من غير + ومن غير صفر في الأول، مثال: 201234567890'
    ),
  full: () =>
    new AppError(
      'full',
      503,
      'الخدمة مليانة دلوقتي. جرب تاني بعد شوية، بنقفل أقدم جلسة سايبة مكانها لوحدها.'
    ),
  noWorkers: () =>
    new AppError(
      'no_workers',
      503,
      'مفيش سيرفرات شغالة دلوقتي. جرب تاني بعد دقيقة.'
    ),
  notFound: () => new AppError('not_found', 404, 'مفيش جلسة بالكود ده'),
  alreadyConnected: () =>
    new AppError('already_connected', 409, 'الرقم ده متوصل بالفعل. افصله الأول لو عايز تربطه من جديد'),
  pairingFailed: (detail) =>
    new AppError(
      'pairing_failed',
      502,
      'واتساب مرحبش بطلب الكود. اتأكد إن الرقم صح وإنه عليه واتساب، وجرب تاني.' +
        (detail ? ` (${detail})` : '')
    ),
  rateLimited: () =>
    new AppError('rate_limited', 429, 'محاولات كتير من نفس الجهاز. استنى شوية وجرب تاني'),
  adminDisabled: () => new AppError('admin_disabled', 503, 'لوحة الأدمن مش مفعّلة (ADMIN_TOKEN فاضي)'),
  unauthorized: () => new AppError('unauthorized', 401, 'التوكن غلط'),
  workerDown: () =>
    new AppError('worker_down', 503, 'السيرفر اللي شايل الجلسة دي مش متاح دلوقتي. جرب تربط من جديد.')
};
