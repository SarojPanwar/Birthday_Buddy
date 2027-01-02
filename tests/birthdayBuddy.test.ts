import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultReminderText,
  buildReminderDedupeKey,
  computeBirthdayDetails,
  computeNextReminderUtc,
  isLeapYear,
  isValidCalendarDay,
  resolveObservedDate,
} from '../src/server/services/birthdayMath.ts';

describe('Birthday Buddy — calendar & leap-year calculations', () => {
  it('identifies leap years accurately', () => {
    assert.equal(isLeapYear(2024), true);
    assert.equal(isLeapYear(2025), false);
    assert.equal(isLeapYear(2000), true);
    assert.equal(isLeapYear(1900), false);
    assert.equal(isLeapYear(2028), true);
  });

  it('validates calendar days including Feb 29', () => {
    assert.equal(isValidCalendarDay(2, 29), true);
    assert.equal(isValidCalendarDay(2, 30), false);
    assert.equal(isValidCalendarDay(4, 31), false);
    assert.equal(isValidCalendarDay(12, 31), true);
    assert.equal(isValidCalendarDay(13, 1), false);
  });

  it('observes Feb 29 birthdays on Feb 28 in non-leap years', () => {
    assert.deepEqual(resolveObservedDate(2, 29, 2024), { month: 2, day: 29 });
    assert.deepEqual(resolveObservedDate(2, 29, 2025), { month: 2, day: 28 });
    assert.deepEqual(resolveObservedDate(2, 29, 2027), { month: 2, day: 28 });
    assert.deepEqual(resolveObservedDate(2, 29, 2028), { month: 2, day: 29 });
  });

  it('handles year transition countdown from late December to early January', () => {
    const ref = new Date('2026-12-29T10:00:00Z');
    const result = computeBirthdayDetails(1, 2, 1996, 'UTC', ref);
    assert.equal(result.targetYear, 2027);
    assert.equal(result.daysUntil, 4);
    assert.equal(result.isToday, false);
    assert.equal(result.turningAge, 31);
    assert.equal(result.nextBirthdayDate, '2027-01-02');
  });

  it('recognizes today birthday and calculates optional age cleanly', () => {
    const ref = new Date('2026-05-14T15:00:00Z');
    const withYear = computeBirthdayDetails(5, 14, 1994, 'UTC', ref);
    assert.equal(withYear.isToday, true);
    assert.equal(withYear.daysUntil, 0);
    assert.equal(withYear.turningAge, 32);

    const withoutYear = computeBirthdayDetails(5, 14, null, 'UTC', ref);
    assert.equal(withoutYear.isToday, true);
    assert.equal(withoutYear.turningAge, null);
  });
});

describe('Birthday Buddy — timezone-aware recurring scheduler & deduplication', () => {
  it('computes exact UTC trigger time for Asia/Kolkata (UTC+5:30)', () => {
    const ref = new Date('2026-06-01T00:00:00Z');
    const { nextRunAtUtc, targetBirthdayYear } = computeNextReminderUtc({
      birthMonth: 6,
      birthDay: 15,
      daysBefore: 1,
      notifyTime: '09:00',
      timezone: 'Asia/Kolkata',
      referenceNow: ref,
    });
    // 2026-06-14 09:00 IST == 2026-06-14 03:30 UTC
    assert.equal(targetBirthdayYear, 2026);
    assert.equal(nextRunAtUtc.toISOString(), '2026-06-14T03:30:00.000Z');
  });

  it('automatically rolls reminder to next year once current year trigger passed', () => {
    const ref = new Date('2026-06-14T04:00:00Z');
    const { nextRunAtUtc, targetBirthdayYear } = computeNextReminderUtc({
      birthMonth: 6,
      birthDay: 15,
      daysBefore: 1,
      notifyTime: '09:00',
      timezone: 'Asia/Kolkata',
      referenceNow: ref,
    });
    assert.equal(targetBirthdayYear, 2027);
    assert.equal(nextRunAtUtc.toISOString(), '2027-06-14T03:30:00.000Z');
  });

  it('handles DST offset shift cleanly for America/New_York', () => {
    const winterRef = new Date('2026-01-01T00:00:00Z');
    const winterRun = computeNextReminderUtc({
      birthMonth: 1,
      birthDay: 15,
      daysBefore: 0,
      notifyTime: '09:00',
      timezone: 'America/New_York',
      referenceNow: winterRef,
    });
    // EST is UTC-5
    assert.equal(winterRun.nextRunAtUtc.toISOString(), '2026-01-15T14:00:00.000Z');

    const summerRef = new Date('2026-07-01T00:00:00Z');
    const summerRun = computeNextReminderUtc({
      birthMonth: 7,
      birthDay: 15,
      daysBefore: 0,
      notifyTime: '09:00',
      timezone: 'America/New_York',
      referenceNow: summerRef,
    });
    // EDT is UTC-4
    assert.equal(summerRun.nextRunAtUtc.toISOString(), '2026-07-15T13:00:00.000Z');
  });

  it('generates deterministic idempotent dedupe keys per reminder and birthday year', () => {
    assert.equal(buildReminderDedupeKey(42, 2027, 0), 'rem:42:2027:0');
    assert.equal(buildReminderDedupeKey(42, 2027, 7), 'rem:42:2027:7');
    assert.notEqual(
      buildReminderDedupeKey(42, 2027, 0),
      buildReminderDedupeKey(42, 2028, 0),
    );
  });

  it('prefers custom reminder message when provided', () => {
    const custom = buildDefaultReminderText({
      personName: 'Aarav',
      daysBefore: 1,
      customMessage: 'Call Aarav at 8 AM sharp!',
      turningAge: 28,
    });
    assert.equal(custom.body, 'Call Aarav at 8 AM sharp!');
    assert.equal(custom.title, "Aarav's birthday is tomorrow");
  });
});

import {
  buildSurpriseDedupeKey,
  buildWhatsAppShareUrl,
  formatDistanceKm,
  formatRecipientAddressLine,
  haversineDistanceKm,
  normalizePhoneDigits,
  sanitizeExternalUrl,
} from '../src/shared/geo.ts';
import { CARD_TEMPLATES } from '../src/shared/cardTemplates.ts';
import { CARD_CATEGORIES } from '../src/shared/types.ts';
import { birthdayInputSchema, cardInputSchema } from '../src/server/validators.ts';

describe('Birthday Buddy — geospatial distance, shops & safe links', () => {
  it('computes accurate Haversine distance between Dehradun and New Delhi', () => {
    const km = haversineDistanceKm(30.3165, 78.0322, 28.6139, 77.209);
    assert.ok(km > 195 && km < 215, `Expected ~205 km, got ${km}`);
    assert.equal(formatDistanceKm(0.45), '450 m away');
    assert.equal(formatDistanceKm(3.26), '3.3 km away');
  });

  it('sanitizes external shop and card URLs against unsafe schemes', () => {
    assert.equal(sanitizeExternalUrl('https://bakery.example.com/order'), 'https://bakery.example.com/order');
    assert.equal(sanitizeExternalUrl('http://shop.example.com'), 'http://shop.example.com/');
    assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>'), null);
    assert.equal(sanitizeExternalUrl('not a url'), null);
  });

  it('builds safe prefilled WhatsApp share links with card URL', () => {
    assert.equal(normalizePhoneDigits('+91 98765-43210'), '919876543210');
    const url = buildWhatsAppShareUrl({
      phone: '+91 98765 43210',
      message: 'Happy Birthday, Anjali!',
      cardUrl: 'https://example.com/card/abcdef1234567890abcdef12',
    });
    assert.ok(url.startsWith('https://wa.me/919876543210?text='));
    assert.ok(url.includes(encodeURIComponent('Happy Birthday, Anjali!')));
    assert.ok(url.includes(encodeURIComponent('https://example.com/card/abcdef1234567890abcdef12')));
  });

  it('formats recipient delivery addresses and generates stable surprise dedupe keys', () => {
    const line = formatRecipientAddressLine({
      deliveryAddress: '12 Connaught Place',
      city: 'New Delhi',
      state: 'Delhi',
      pinCode: '110001',
    });
    assert.equal(line, '12 Connaught Place, New Delhi, Delhi, 110001');
    assert.equal(
      buildSurpriseDedupeKey(15, '2027-01-15T00:00:00.000Z'),
      'surprise:15:2027-01-15T00:00',
    );
  });
});

describe('Birthday Buddy — digital card catalog & validators', () => {
  it('provides at least one template for every required card category', () => {
    const expected = [
      'Friends',
      'Family',
      'Parents',
      'Siblings',
      'Romantic',
      'Funny',
      'Minimalist',
      'Professional',
      'Kids',
    ];
    for (const cat of expected) {
      assert.ok(CARD_CATEGORIES.includes(cat as (typeof CARD_CATEGORIES)[number]));
      assert.ok(
        CARD_TEMPLATES.some((t) => t.category === cat),
        `Missing template for category ${cat}`,
      );
    }
  });

  it('validates optional private delivery address fields on birthday records', () => {
    const ok = birthdayInputSchema.safeParse({
      personName: 'Anjali',
      birthMonth: 5,
      birthDay: 14,
      birthYear: 1995,
      relationship: 'Friend',
      fullName: 'Anjali Sharma',
      email: 'anjali@example.com',
      city: 'New Delhi',
      state: 'Delhi',
      pinCode: '110001',
      latitude: 28.6139,
      longitude: 77.209,
    });
    assert.equal(ok.success, true);

    const badCoords = birthdayInputSchema.safeParse({
      personName: 'Anjali',
      birthMonth: 5,
      birthDay: 14,
      latitude: 140,
    });
    assert.equal(badCoords.success, false);
  });

  it('rejects unsafe photo MIME types and malformed colors in card editor payload', () => {
    const badPhoto = cardInputSchema.safeParse({
      title: 'Test Card',
      category: 'Friends',
      templateId: 'friends-confetti-pop',
      recipientName: 'Anjali',
      message: 'Happy Birthday!',
      photoDataUrl: 'data:image/svg+xml;base64,PHN2Zz4=',
    });
    assert.equal(badPhoto.success, false);

    const badColor = cardInputSchema.safeParse({
      title: 'Test Card',
      category: 'Friends',
      templateId: 'friends-confetti-pop',
      recipientName: 'Anjali',
      message: 'Happy Birthday!',
      bgColor: 'red',
    });
    assert.equal(badColor.success, false);
  });

  it('builds safe social media share links and rejects email_card surprises', async () => {
    const { buildSocialShareUrls } = await import('../src/shared/geo.ts');
    const links = buildSocialShareUrls({
      phone: '+91 98765 43210',
      message: 'Happy Birthday!',
      cardUrl: 'https://example.com/card/abcdef1234567890abcdef12',
    });
    assert.ok(links.whatsapp.startsWith('https://wa.me/919876543210?text='));
    assert.ok(links.telegram.startsWith('https://t.me/share/url?'));
    assert.ok(links.facebook?.startsWith('https://www.facebook.com/sharer/sharer.php?'));
    assert.ok(links.x.startsWith('https://twitter.com/intent/tweet?'));
    assert.ok(links.linkedin?.startsWith('https://www.linkedin.com/sharing/share-offsite/?'));
    assert.ok(links.sms.startsWith('sms:?body='));

    const unsafeLinks = buildSocialShareUrls({
      message: 'Happy Birthday!',
      cardUrl: 'javascript:alert(1)',
    });
    assert.equal(unsafeLinks.facebook, null);
    assert.equal(unsafeLinks.linkedin, null);

    const { surpriseInputSchema } = await import('../src/server/validators.ts');
    const rejectedEmailCard = surpriseInputSchema.safeParse({
      birthdayId: 1,
      surpriseType: 'email_card',
      title: 'Midnight email',
      scheduledFor: '2027-01-10T00:00:00.000Z',
      timezone: 'Asia/Kolkata',
    });
    assert.equal(rejectedEmailCard.success, false);

    const acceptedWhatsapp = surpriseInputSchema.safeParse({
      birthdayId: 1,
      surpriseType: 'whatsapp_reminder',
      title: 'Midnight WhatsApp wish',
      scheduledFor: '2027-01-10T00:00:00.000Z',
      timezone: 'Asia/Kolkata',
    });
    assert.equal(acceptedWhatsapp.success, true);
  });

  it('detects Android, iOS, iPadOS, and desktop platforms with exact WhatsApp fallback URLs', async () => {
    const {
      WHATSAPP_FALLBACK_URLS,
      buildWhatsAppClickToChatUrl,
      buildWhatsAppWebFallbackUrl,
      detectWhatsAppPlatform,
      formatWhatsAppCopyText,
      getWhatsAppFallbackOption,
    } = await import('../src/lib/whatsappShare.ts');

    assert.equal(
      detectWhatsAppPlatform('Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/120.0 Mobile'),
      'android',
    );
    assert.equal(
      detectWhatsAppPlatform('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1'),
      'ios',
    );
    assert.equal(
      detectWhatsAppPlatform('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5),
      'ios',
    );
    assert.equal(
      detectWhatsAppPlatform('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0', 'Win32', 0),
      'desktop',
    );

    const androidFb = getWhatsAppFallbackOption('android');
    assert.equal(
      androidFb.url,
      'https://play.google.com/store/apps/details?id=com.whatsapp',
    );
    assert.equal(androidFb.actionLabel, 'Install WhatsApp');

    const iosFb = getWhatsAppFallbackOption('ios');
    assert.equal(
      iosFb.url,
      'https://apps.apple.com/app/whatsapp-messenger/id310633997',
    );
    assert.equal(iosFb.actionLabel, 'Install WhatsApp');

    const desktopFb = getWhatsAppFallbackOption('desktop');
    assert.equal(desktopFb.url, WHATSAPP_FALLBACK_URLS.desktop);
    assert.equal(desktopFb.actionLabel, 'Open WhatsApp Web');

    const deepLink = buildWhatsAppClickToChatUrl({
      phone: '+91 98765 43210',
      message: 'Happy Birthday, Anjali!',
      cardUrl: 'https://example.com/card/abcdef1234567890abcdef12',
    });
    assert.ok(deepLink.startsWith('https://wa.me/919876543210?text='));

    const webFallback = buildWhatsAppWebFallbackUrl({
      phone: '+91 98765 43210',
      message: 'Happy Birthday, Anjali!',
      cardUrl: 'https://example.com/card/abcdef1234567890abcdef12',
    });
    assert.ok(webFallback.startsWith('https://web.whatsapp.com/send?phone=919876543210&text='));

    const copyText = formatWhatsAppCopyText(
      'Happy Birthday, Anjali!',
      'https://example.com/card/abcdef1234567890abcdef12',
    );
    assert.ok(copyText.includes('Happy Birthday, Anjali!'));
    assert.ok(copyText.includes('https://example.com/card/abcdef1234567890abcdef12'));
  });
});

describe('Birthday Buddy — V2 card scene studio & serialization', () => {
  it('converts legacy card fields into a 600x800 V2 scene with positioned stickers and text layers', async () => {
    const {
      CARD_CANVAS_HEIGHT,
      CARD_CANVAS_WIDTH,
      buildSceneFromLegacyCard,
      extractSummaryFromScene,
    } = await import('../src/shared/cardScene.ts');

    const scene = buildSceneFromLegacyCard({
      title: 'Confetti Celebration',
      category: 'Friends',
      templateId: 'friends-confetti-pop',
      recipientName: 'Priya',
      senderName: 'Rohan',
      message: 'Wishing you a joyful year ahead!',
      bgColor: '#fff1f2',
      accentColor: '#e11d48',
      textColor: '#1f1629',
      fontFamily: 'Plus Jakarta Sans',
      decorations: ['Balloons', 'Confetti', 'Cake'],
      photoDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    });

    assert.equal(scene.version, 2);
    assert.equal(scene.width, CARD_CANVAS_WIDTH);
    assert.equal(scene.height, CARD_CANVAS_HEIGHT);
    const stickers = scene.elements.filter((el) => el.type === 'sticker');
    assert.equal(stickers.length, 3);
    assert.notEqual(stickers[0].x, stickers[1].x);
    assert.ok(scene.elements.some((el) => el.type === 'photo'));

    const summary = extractSummaryFromScene(scene, {
      recipientName: 'Fallback',
      senderName: 'Fallback Sender',
      message: 'Fallback msg',
      photoDataUrl: null,
    });
    assert.equal(summary.recipientName, 'Priya');
    assert.equal(summary.senderName, 'Rohan');
    assert.equal(summary.message, 'Wishing you a joyful year ahead!');
    assert.equal(summary.photoDataUrl, 'data:image/png;base64,iVBORw0KGgo=');
  });

  it('round-trips V2 scenes through decorations_json while remaining compatible with legacy string arrays', async () => {
    const {
      buildSceneFromLegacyCard,
      parseDecorationsJson,
      serializeDecorationsJson,
    } = await import('../src/shared/cardScene.ts');

    const legacyParsed = parseDecorationsJson(JSON.stringify(['Balloons', 'Stars']));
    assert.deepEqual(legacyParsed.decorations, ['Balloons', 'Stars']);
    assert.equal(legacyParsed.scene, null);

    const scene = buildSceneFromLegacyCard({
      title: 'Minimal Card',
      category: 'Minimalist',
      recipientName: 'Maya',
      senderName: 'Kabir',
      message: 'Have the best birthday!',
      bgColor: '#f8fafc',
      accentColor: '#0284c7',
      textColor: '#0f172a',
      fontFamily: 'Fraunces',
      decorations: ['Sparkles'],
      photoDataUrl: null,
    });

    const serialized = serializeDecorationsJson(['Sparkles'], scene);
    const unpacked = parseDecorationsJson(serialized);
    assert.deepEqual(unpacked.decorations, ['Sparkles']);
    assert.ok(unpacked.scene);
    assert.equal(unpacked.scene?.version, 2);
    assert.equal(unpacked.scene?.elements.length, scene.elements.length);
  });

  it('validates V2 scenes with gradients, rotated text, cropped photos, and rejects unsafe payloads', async () => {
    const { cardSceneSchema } = await import('../src/server/validators.ts');
    const validScene = {
      version: 2 as const,
      width: 600 as const,
      height: 800 as const,
      background: {
        type: 'gradient' as const,
        color: '#ff9a9e',
        gradientFrom: '#ff9a9e',
        gradientVia: '#fecfef',
        gradientTo: '#ffe8d6',
        gradientDirection: 'diagonal' as const,
        imageDataUrl: null,
        imageFit: 'cover' as const,
        imageOpacity: 1,
        showFrame: true,
        frameColor: '#e11d48',
        showTopRibbon: true,
      },
      elements: [
        {
          id: 'txt-1',
          type: 'text' as const,
          x: 300,
          y: 180,
          width: 420,
          height: 64,
          rotation: -8,
          opacity: 0.95,
          text: 'Happy Birthday!',
          fontFamily: 'Pacifico',
          fontSize: 44,
          fontWeight: 700 as const,
          fontStyle: 'normal' as const,
          textAlign: 'center' as const,
          letterSpacing: 1,
          lineHeight: 1.2,
          color: '#2d1124',
          bgPillColor: '#ffffff',
          bgPillOpacity: 0.7,
          shadow: true,
          role: 'heading' as const,
        },
        {
          id: 'stk-1',
          type: 'sticker' as const,
          x: 110,
          y: 140,
          width: 96,
          height: 96,
          rotation: 12,
          opacity: 1,
          stickerId: 'balloon-ruby',
          label: 'Ruby Balloon',
          tint: '#f43f5e',
        },
        {
          id: 'photo-1',
          type: 'photo' as const,
          x: 300,
          y: 410,
          width: 300,
          height: 220,
          rotation: 3,
          opacity: 1,
          src: 'data:image/jpeg;base64,/9j/4AAQ',
          borderRadius: 24,
          borderWidth: 4,
          borderColor: '#ffffff',
          cropZoom: 1.4,
          cropOffsetX: 0.1,
          cropOffsetY: -0.1,
          shadow: true,
        },
      ],
    };

    assert.equal(cardSceneSchema.safeParse(validScene).success, true);

    const badPhotoMime = structuredClone(validScene);
    badPhotoMime.elements[2].src = 'data:image/svg+xml;base64,PHN2Zz4=';
    assert.equal(cardSceneSchema.safeParse(badPhotoMime).success, false);

    const badColor = structuredClone(validScene);
    badColor.background.gradientFrom = 'pink';
    assert.equal(cardSceneSchema.safeParse(badColor).success, false);

    const tooManyElements = {
      ...validScene,
      elements: Array.from({ length: 41 }, (_, idx) => ({
        ...validScene.elements[1],
        id: `stk-${idx}`,
      })),
    };
    assert.equal(cardSceneSchema.safeParse(tooManyElements).success, false);
  });
});

describe('Birthday Buddy — security allowlist & dynamic year validation', () => {
  it('allows only known HTTPS Web Push service hostnames and blocks SSRF targets', async () => {
    const { isAllowedPushEndpoint } = await import('../src/server/validators.ts');

    const allowed = [
      'https://fcm.googleapis.com/fcm/send/abc123',
      'https://android.googleapis.com/gcm/send/xyz789',
      'https://updates.push.services.mozilla.com/wpush/v2/token',
      'https://updates-autopush.stage.mozaws.net/wpush/v2/token',
      'https://web.push.apple.com/Q12345',
      'https://push.apple.com/token',
      'https://wns2-bl2p.notify.windows.com/?token=abc',
      'https://notify.windows.com/w/?token=abc',
    ];
    for (const url of allowed) {
      assert.equal(isAllowedPushEndpoint(url), true, `Expected allowed URL: ${url}`);
    }

    const rejected = [
      'http://fcm.googleapis.com/fcm/send/abc123',
      'https://127.0.0.1/push',
      'https://[::1]/push',
      'https://169.254.169.254/latest/meta-data',
      'https://2130706433/push',
      'https://0x7f000001/push',
      'https://localhost./push',
      'https://fcm.googleapis.com./fcm/send/abc',
      'https://evil-push.apple.com/token',
      'https://fcm.googleapis.com.evil.com/fcm/send/abc',
      'https://user:pass@fcm.googleapis.com/fcm/send/abc',
      'https://example.com/push',
      'not-a-url',
    ];
    for (const url of rejected) {
      assert.equal(isAllowedPushEndpoint(url), false, `Expected rejected URL: ${url}`);
    }
  });

  it('evaluates getCurrentYear dynamically across year rollovers and validates birthYear/dateOfBirth bounds', async () => {
    const { entryInputSchema, getCurrentYear } = await import('../src/server/validators.ts');

    assert.equal(getCurrentYear(new Date('2026-12-31T23:59:59.999Z')), 2026);
    assert.equal(getCurrentYear(new Date('2027-01-01T00:00:00.000Z')), 2027);
    assert.equal(getCurrentYear(new Date('2030-06-15T12:00:00.000Z')), 2030);

    const currentYear = getCurrentYear();
    const validCurrent = birthdayInputSchema.safeParse({
      personName: 'Riya',
      birthMonth: 1,
      birthDay: 1,
      birthYear: currentYear,
    });
    assert.equal(validCurrent.success, true);

    const invalidFuture = birthdayInputSchema.safeParse({
      personName: 'Riya',
      birthMonth: 1,
      birthDay: 1,
      birthYear: currentYear + 1,
    });
    assert.equal(invalidFuture.success, false);

    const validEntry = entryInputSchema.safeParse({
      name: 'Riya',
      dateOfBirth: `${currentYear}-01-01`,
      relationship: 'Friend',
    });
    assert.equal(validEntry.success, true);

    const futureEntry = entryInputSchema.safeParse({
      name: 'Riya',
      dateOfBirth: `${currentYear + 1}-01-01`,
      relationship: 'Friend',
    });
    assert.equal(futureEntry.success, false);
  });
});

describe('Birthday Buddy — MongoDB auth password hashing & validation', () => {
  it('hashes passwords securely with scrypt and verifies matches/mismatches', async () => {
    const { hashPassword, verifyPassword } = await import('../src/server/services/authService.ts');
    const hash1 = await hashPassword('CorrectHorseBattery99');
    const hash2 = await hashPassword('CorrectHorseBattery99');

    assert.ok(hash1.startsWith('scrypt:'));
    assert.notEqual(hash1, hash2, 'Each hash should use a unique random salt');
    assert.equal(await verifyPassword('CorrectHorseBattery99', hash1), true);
    assert.equal(await verifyPassword('WrongPassword99', hash1), false);
    assert.equal(await verifyPassword('CorrectHorseBattery99', 'invalid-hash'), false);
  });

  it('validates signup and login payloads cleanly', async () => {
    const { loginSchema, signupSchema } = await import('../src/server/validators.ts');

    assert.equal(
      signupSchema.safeParse({
        username: 'Anjali',
        email: 'anjali@example.com',
        password: 'StrongPassword123',
        rememberMe: true,
      }).success,
      true,
    );
    assert.equal(
      signupSchema.safeParse({
        username: 'A',
        email: 'anjali@example.com',
        password: 'StrongPassword123',
      }).success,
      false,
    );
    assert.equal(
      signupSchema.safeParse({
        username: 'Anjali',
        email: 'not-an-email',
        password: 'StrongPassword123',
      }).success,
      false,
    );
    assert.equal(
      signupSchema.safeParse({
        username: 'Anjali',
        email: 'anjali@example.com',
        password: 'short',
      }).success,
      false,
    );
    assert.equal(
      loginSchema.safeParse({
        email: 'anjali@example.com',
        password: 'any-non-empty-password',
        rememberMe: false,
      }).success,
      true,
    );
    assert.equal(
      loginSchema.safeParse({
        email: 'anjali@example.com',
        password: '',
      }).success,
      false,
    );
  });

  it('validates forgot-password and reset-password payloads cleanly', async () => {
    const { forgotPasswordSchema, resetPasswordSchema } = await import(
      '../src/server/validators.ts'
    );
    const validToken = 'a'.repeat(64);

    assert.equal(forgotPasswordSchema.safeParse({ email: 'user@example.com' }).success, true);
    assert.equal(forgotPasswordSchema.safeParse({ email: 'bad-email' }).success, false);

    assert.equal(
      resetPasswordSchema.safeParse({ token: validToken, password: 'NewStrongPassword1' }).success,
      true,
    );
    assert.equal(
      resetPasswordSchema.safeParse({ token: 'too-short', password: 'NewStrongPassword1' })
        .success,
      false,
    );
    assert.equal(
      resetPasswordSchema.safeParse({ token: validToken, password: 'short' }).success,
      false,
    );
  });

  it('sends password reset emails via Brevo HTTP API and redacts secrets from error logs', async () => {
    const { buildPasswordResetEmailHtml, buildPasswordResetUrl, sendPasswordResetEmail } =
      await import('../src/server/services/emailService.ts');

    const prevEnv = {
      BREVO_API_KEY: process.env['BREVO_API_KEY'],
      BREVO_SENDER_EMAIL: process.env['BREVO_SENDER_EMAIL'],
      BREVO_SENDER_NAME: process.env['BREVO_SENDER_NAME'],
      APP_URL: process.env['APP_URL'],
    };
    const originalFetch = globalThis.fetch;
    const originalConsoleError = console.error;

    const fakeApiKey = 'xkeysib-test-secret-key-999';
    const rawToken = 'b'.repeat(64);

    try {
      process.env['BREVO_API_KEY'] = fakeApiKey;
      process.env['BREVO_SENDER_EMAIL'] = 'sender@example.com';
      process.env['BREVO_SENDER_NAME'] = 'Birthday Buddy';
      process.env['APP_URL'] = 'https://app.example.com/';

      assert.equal(
        buildPasswordResetUrl(rawToken),
        `https://app.example.com/reset-password?token=${rawToken}`,
      );
      const html = buildPasswordResetEmailHtml(
        'https://app.example.com/reset-password?token=abc&x="1"',
      );
      assert.ok(html.includes('30 minutes'));
      assert.ok(html.includes('href="https://app.example.com/reset-password?token=abc&amp;x=&quot;1&quot;"'));

      let capturedUrl = '';
      let capturedInit: RequestInit | undefined;
      globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        capturedUrl = String(url);
        capturedInit = init;
        return new Response(JSON.stringify({ messageId: '<ok@brevo>' }), {
          status: 201,
          headers: { 'content-type': 'application/json' },
        });
      }) as typeof fetch;

      const okRes = await sendPasswordResetEmail({
        toEmail: 'user@example.com',
        rawToken,
      });
      assert.equal(okRes.ok, true);
      assert.equal(capturedUrl, 'https://api.brevo.com/v3/smtp/email');
      assert.equal(capturedInit?.method, 'POST');
      const headers = capturedInit?.headers as Record<string, string>;
      assert.equal(headers['accept'], 'application/json');
      assert.equal(headers['api-key'], fakeApiKey);
      assert.equal(headers['content-type'], 'application/json');
      const parsedBody = JSON.parse(String(capturedInit?.body));
      assert.deepEqual(parsedBody.sender, {
        name: 'Birthday Buddy',
        email: 'sender@example.com',
      });
      assert.deepEqual(parsedBody.to, [{ email: 'user@example.com' }]);
      assert.equal(parsedBody.subject, 'Reset your password');
      assert.ok(
        parsedBody.htmlContent.includes(
          `https://app.example.com/reset-password?token=${rawToken}`,
        ),
      );

      // Verify non-2xx errors log exact HTTP status and message without leaking key/token
      const loggedErrors: string[] = [];
      console.error = (...args: unknown[]) => {
        loggedErrors.push(args.map(String).join(' '));
      };
      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            code: 'unauthorized',
            message: `Invalid key ${fakeApiKey} for token ${rawToken}`,
          }),
          { status: 401, headers: { 'content-type': 'application/json' } },
        )) as typeof fetch;

      const failRes = await sendPasswordResetEmail({
        toEmail: 'user@example.com',
        rawToken,
      });
      assert.equal(failRes.ok, false);
      assert.equal(failRes.status, 401);
      assert.equal(loggedErrors.length, 1);
      assert.ok(loggedErrors[0].includes('HTTP 401'));
      assert.ok(loggedErrors[0].includes('[unauthorized]'));
      assert.ok(!loggedErrors[0].includes(fakeApiKey), 'API key must not be logged');
      assert.ok(!loggedErrors[0].includes(rawToken), 'Reset token must not be logged');
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalConsoleError;
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
  it('refuses to build a reset link or send email when APP_URL is missing or invalid', async () => {
    const { buildPasswordResetUrl, sendPasswordResetEmail } = await import(
      '../src/server/services/emailService.ts'
    );

    const prevEnv = {
      BREVO_API_KEY: process.env['BREVO_API_KEY'],
      BREVO_SENDER_EMAIL: process.env['BREVO_SENDER_EMAIL'],
      APP_URL: process.env['APP_URL'],
    };
    const originalFetch = globalThis.fetch;
    const originalConsoleError = console.error;
    const rawToken = 'c'.repeat(64);
    const fakeApiKey = 'xkeysib-test-secret-fail-closed';
    let fetchCalls = 0;
    const loggedErrors: string[] = [];

    try {
      process.env['BREVO_API_KEY'] = fakeApiKey;
      process.env['BREVO_SENDER_EMAIL'] = 'sender@example.com';
      console.error = (...args: unknown[]) => {
        loggedErrors.push(args.map(String).join(' '));
      };
      globalThis.fetch = (async () => {
        fetchCalls += 1;
        throw new Error('fetch must not be called when APP_URL is invalid');
      }) as typeof fetch;

      const invalidValues: Array<string | undefined> = [
        undefined,
        '',
        '   ',
        'MY_APP_URL',
        'javascript:alert(1)',
        'ftp://evil.example.com',
        'not-a-url',
      ];

      for (const badAppUrl of invalidValues) {
        if (badAppUrl === undefined) {
          delete process.env['APP_URL'];
        } else {
          process.env['APP_URL'] = badAppUrl;
        }
        assert.equal(buildPasswordResetUrl(rawToken), null);

        const res = await sendPasswordResetEmail({
          toEmail: 'user@example.com',
          rawToken,
        });
        assert.equal(res.ok, false);
      }

      assert.equal(fetchCalls, 0, 'Brevo API must never be called without a valid APP_URL');
      assert.equal(loggedErrors.length, invalidValues.length);
      for (const line of loggedErrors) {
        assert.ok(line.includes('APP_URL'));
        assert.ok(!line.includes(fakeApiKey), 'API key must not be logged');
        assert.ok(!line.includes(rawToken), 'Reset token must not be logged');
      }
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalConsoleError;
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});

describe('Birthday Buddy — shared scheduler eligibility, timezones & dedupe', () => {
  it('generates deterministic daily birthday dedupe keys scoped to user, entry, date, and type', async () => {
    const { buildDailyBirthdayDedupeKey } = await import(
      '../src/server/services/birthdayMath.ts'
    );

    const k1 = buildDailyBirthdayDedupeKey({
      userId: 7,
      birthdayId: 42,
      dateString: '2027-01-02',
      reminderType: 'default_daily',
    });
    const k2 = buildDailyBirthdayDedupeKey({
      userId: 7,
      birthdayId: 42,
      dateString: '2027-01-02',
      reminderType: 'default_daily',
    });
    assert.equal(k1, k2);
    assert.equal(k1, 'bday:7:42:2027-01-02:default_daily');
    assert.notEqual(
      k1,
      buildDailyBirthdayDedupeKey({
        userId: 8,
        birthdayId: 42,
        dateString: '2027-01-02',
        reminderType: 'default_daily',
      }),
    );
    assert.notEqual(
      k1,
      buildDailyBirthdayDedupeKey({
        userId: 7,
        birthdayId: 42,
        dateString: '2027-01-03',
        reminderType: 'default_daily',
      }),
    );
    assert.notEqual(
      k1,
      buildDailyBirthdayDedupeKey({
        userId: 7,
        birthdayId: 42,
        dateString: '2027-01-02',
        reminderType: 'custom',
      }),
    );
  });

  it('honors per-user timezones, 09:00 default hour, leap-year fallback, and paused reminders', async () => {
    const { evaluateDefaultBirthdayEligibility } = await import(
      '../src/server/services/scheduler.ts'
    );

    // 2027-01-02 04:00 UTC == 09:30 IST (eligible), but 2027-01-01 23:00 EST (not birthday yet)
    const refUtc = new Date('2027-01-02T04:00:00.000Z');
    const istEligible = evaluateDefaultBirthdayEligibility({
      userId: 1,
      birthdayId: 10,
      birthMonth: 1,
      birthDay: 2,
      birthYear: 1995,
      userDefaultTimezone: 'Asia/Kolkata',
      existingReminders: [],
      referenceNow: refUtc,
    });
    assert.equal(istEligible.eligible, true);
    assert.equal(istEligible.dateString, '2027-01-02');
    assert.equal(istEligible.turningAge, 32);
    assert.equal(istEligible.dedupeKey, 'bday:1:10:2027-01-02:default_daily');

    const nyNotYet = evaluateDefaultBirthdayEligibility({
      userId: 2,
      birthdayId: 11,
      birthMonth: 1,
      birthDay: 2,
      birthYear: 1995,
      userDefaultTimezone: 'America/New_York',
      existingReminders: [],
      referenceNow: refUtc,
    });
    assert.equal(nyNotYet.eligible, false);
    assert.equal(nyNotYet.reason, 'not_birthday_today');
    assert.equal(nyNotYet.dateString, '2027-01-01');

    // Before 09:00 in user's local timezone (04:00 UTC == 04:00 UTC)
    const utcTooEarly = evaluateDefaultBirthdayEligibility({
      userId: 3,
      birthdayId: 12,
      birthMonth: 1,
      birthDay: 2,
      birthYear: null,
      userDefaultTimezone: undefined, // falls back to UTC, never hardcoded IST
      existingReminders: [],
      referenceNow: refUtc,
    });
    assert.equal(utcTooEarly.eligible, false);
    assert.equal(utcTooEarly.timezone, 'UTC');
    assert.equal(utcTooEarly.reason, 'before_default_hour');

    // Paused reminder must be strictly skipped (no fallback notification!)
    const pausedSkipped = evaluateDefaultBirthdayEligibility({
      userId: 1,
      birthdayId: 10,
      birthMonth: 1,
      birthDay: 2,
      birthYear: 1995,
      userDefaultTimezone: 'Asia/Kolkata',
      existingReminders: [{ isPaused: true }],
      referenceNow: refUtc,
    });
    assert.equal(pausedSkipped.eligible, false);
    assert.equal(pausedSkipped.reason, 'has_paused_reminder');

    // Active custom reminder must skip default duplicate
    const configuredSkipped = evaluateDefaultBirthdayEligibility({
      userId: 1,
      birthdayId: 10,
      birthMonth: 1,
      birthDay: 2,
      birthYear: 1995,
      userDefaultTimezone: 'Asia/Kolkata',
      existingReminders: [{ isPaused: false }],
      referenceNow: refUtc,
    });
    assert.equal(configuredSkipped.eligible, false);
    assert.equal(configuredSkipped.reason, 'has_configured_reminder');

    // Non-leap Feb 28 observes Feb 29 birthdays; leap-year Feb 28 does not
    const nonLeapFeb28 = evaluateDefaultBirthdayEligibility({
      userId: 4,
      birthdayId: 20,
      birthMonth: 2,
      birthDay: 29,
      birthYear: 2000,
      userDefaultTimezone: 'UTC',
      existingReminders: [],
      referenceNow: new Date('2027-02-28T10:00:00.000Z'),
    });
    assert.equal(nonLeapFeb28.eligible, true);
    assert.equal(nonLeapFeb28.dateString, '2027-02-28');

    const leapFeb28 = evaluateDefaultBirthdayEligibility({
      userId: 4,
      birthdayId: 20,
      birthMonth: 2,
      birthDay: 29,
      birthYear: 2000,
      userDefaultTimezone: 'UTC',
      existingReminders: [],
      referenceNow: new Date('2028-02-28T10:00:00.000Z'),
    });
    assert.equal(leapFeb28.eligible, false);
    assert.equal(leapFeb28.reason, 'not_birthday_today');
  });

  it('claims each dedupeKey slot atomically so duplicate runs send only once', async () => {
    const { claimNotificationDedupeSlot } = await import('../src/server/services/scheduler.ts');
    type LogDoc = import('../src/server/db/mongo.ts').MongoNotificationLogDocument;

    const store = new Map<string, LogDoc>();
    let seq = 0;

    const mockLogs = {
      async insertOne(doc: LogDoc) {
        if (store.has(doc.dedupeKey)) {
          const dupErr = new Error('E11000 duplicate key error') as Error & { code: number };
          dupErr.code = 11000;
          throw dupErr;
        }
        store.set(doc.dedupeKey, { ...doc });
        return { insertedId: doc.id };
      },
      async findOneAndUpdate(
        filter: Record<string, unknown>,
        update: Record<string, unknown>,
        _options: { returnDocument: 'after' },
      ) {
        const key = String(filter['dedupeKey'] ?? '');
        const existing = store.get(key);
        if (!existing) return null;

        const orConditions = filter['$or'] as Array<Record<string, unknown>> | undefined;
        let matches = false;
        if (orConditions) {
          for (const cond of orConditions) {
            const statusCond = cond['status'];
            if (typeof statusCond === 'string' && cond['sentAt']) {
              const lt = (cond['sentAt'] as { $lt: Date }).$lt;
              if (existing.status === statusCond && existing.sentAt.getTime() < lt.getTime()) {
                matches = true;
              }
            } else if (statusCond && typeof statusCond === 'object' && '$in' in statusCond) {
              const allowed = (statusCond as { $in: string[] }).$in;
              if (allowed.includes(existing.status)) {
                matches = true;
              }
            }
          }
        }
        if (!matches) return null;

        const setFields = (update['$set'] ?? {}) as Partial<LogDoc>;
        const updated = { ...existing, ...setFields };
        store.set(key, updated);
        return updated;
      },
    };

    const deps = {
      logs: mockLogs,
      nextId: async () => {
        seq += 1;
        return seq;
      },
    };

    const baseDoc = {
      userId: 1,
      birthdayId: 10,
      reminderId: null,
      cardId: null,
      surpriseId: null,
      recipient: null,
      targetYear: 2027,
      channel: 'web_push' as const,
      title: 'Happy Birthday!',
      body: 'Wish them well.',
      attempts: 1,
      errorMessage: '',
      dedupeKey: 'bday:1:10:2027-01-02:default_daily',
    };

    const t0 = new Date('2027-01-02T09:00:00.000Z');
    // First claim succeeds
    assert.equal(await claimNotificationDedupeSlot({ ...baseDoc, sentAt: t0 }, deps), true);
    // Concurrent/immediate duplicate claim is blocked
    assert.equal(
      await claimNotificationDedupeSlot({ ...baseDoc, sentAt: new Date(t0.getTime() + 5_000) }, deps),
      false,
    );

    // Once marked sent, even much later duplicate cron runs are permanently blocked
    const record = store.get(baseDoc.dedupeKey)!;
    store.set(baseDoc.dedupeKey, { ...record, status: 'sent' });
    assert.equal(
      await claimNotificationDedupeSlot(
        { ...baseDoc, sentAt: new Date(t0.getTime() + 60 * 60_000) },
        deps,
      ),
      false,
    );

    // Failed attempt can be retried cleanly
    store.set(baseDoc.dedupeKey, { ...record, status: 'failed' });
    assert.equal(
      await claimNotificationDedupeSlot(
        { ...baseDoc, attempts: 2, sentAt: new Date(t0.getTime() + 15 * 60_000) },
        deps,
      ),
      true,
    );
  });
});

describe('Birthday Buddy — quota expiry & day key persistence helpers', () => {
  it('computes UTC day keys and 48h TTL expiry timestamps cleanly', async () => {
    const { getQuotaExpiryDate, getUtcDayKey } = await import(
      '../src/server/services/quotaService.ts'
    );

    const dayKey = getUtcDayKey(new Date('2027-01-02T23:59:59.000Z'));
    assert.equal(dayKey, '2027-01-02');
    assert.equal(getQuotaExpiryDate(dayKey).toISOString(), '2027-01-04T00:00:00.000Z');
  });
});

