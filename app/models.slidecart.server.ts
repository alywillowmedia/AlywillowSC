import prisma from './db.server';
import { pickActiveSchedule, todayInTimezone } from './slidecart-schedule';

export type SlidecartTierInput = {
  tierIndex: number;
  enabled: boolean;
  requiredSubtotalCents: number;
  rewardLabel: string;
  rewardType: string;
  giftVariantId: string;
  giftVariantGid?: string;
  giftTitle: string;
  giftImageUrl?: string;
  giftPrice?: string;
};

export type SlidecartSettingsInput = {
  enabled: boolean;
  cartTitle: string;
  customText: string;
  progressIntro: string;
  giftChooserText: string;
  discountCtaNote: string;
  maxFreeGifts: number;
  buttonFillColor: string;
  buttonTextColor: string;
  panelBackground: string;
  timezone: string;
  tiers: SlidecartTierInput[];
  schedules: SlidecartScheduleInput[];
};

export type SlidecartScheduleInput = {
  name: string;
  enabled: boolean;
  startDate: string;
  endDate: string;
  cartTitle: string;
  customText: string;
  progressIntro: string;
  giftChooserText: string;
  discountCtaNote: string;
  tiers: SlidecartTierInput[];
};

const SETTINGS_INCLUDE = {
  tiers: { orderBy: { tierIndex: 'asc' as const } },
  schedules: { orderBy: [{ startDate: 'asc' as const }, { id: 'asc' as const }] },
};

const DEFAULT_TIERS: SlidecartTierInput[] = [
  {
    tierIndex: 1,
    enabled: true,
    requiredSubtotalCents: 7500,
    rewardLabel: 'Stress Relief Inhaler',
    rewardType: 'gift',
    giftVariantId: '0',
    giftVariantGid: '',
    giftTitle: 'Stress Relief Inhaler',
    giftImageUrl: '',
    giftPrice: '',
  },
  {
    tierIndex: 2,
    enabled: true,
    requiredSubtotalCents: 10000,
    rewardLabel: 'LL Bar',
    rewardType: 'gift',
    giftVariantId: '0',
    giftVariantGid: '',
    giftTitle: 'Lemon Laughs Nutrient Bar Cleanser',
    giftImageUrl: '',
    giftPrice: '',
  },
  {
    tierIndex: 3,
    enabled: true,
    requiredSubtotalCents: 15000,
    rewardLabel: 'Sweet Magic Spritzer',
    rewardType: 'gift',
    giftVariantId: '0',
    giftVariantGid: '',
    giftTitle: 'Sweet Magic Spritzer',
    giftImageUrl: '',
    giftPrice: '',
  },
  {
    tierIndex: 4,
    enabled: true,
    requiredSubtotalCents: 20000,
    rewardLabel: 'Wildwood Level 5 Moisturizer',
    rewardType: 'gift',
    giftVariantId: '0',
    giftVariantGid: '',
    giftTitle: 'Wildwood Level 5 Moisturizer',
    giftImageUrl: '',
    giftPrice: '',
  },
];

const DEFAULT_SETTINGS: Omit<SlidecartSettingsInput, 'tiers' | 'schedules' | 'timezone'> = {
  enabled: true,
  cartTitle: 'Your Cart',
  customText: 'Choose ONE free gift! *Qualifying orders only.*',
  progressIntro: "You're only [amount] away from getting [reward] for free!",
  giftChooserText: 'Choose reward:',
  discountCtaNote: 'Add discount code at checkout',
  maxFreeGifts: 1,
  buttonFillColor: '#000000',
  buttonTextColor: '#FFFFFF',
  panelBackground: '#f3f3f3',
};

function gidToLegacyVariantId(gid: string) {
  const raw = String(gid || '').split('/').pop() || '0';
  return /^\d+$/.test(raw) ? Number(raw) : 0;
}

export async function getOrCreateSlidecartSettings(shop: string) {
  const existing = await prisma.slidecartSettings.findUnique({
    where: { shop },
    include: SETTINGS_INCLUDE,
  });

  if (existing) {
    return existing;
  }

  return prisma.slidecartSettings.create({
    data: {
      shop,
      ...DEFAULT_SETTINGS,
      tiers: {
        create: DEFAULT_TIERS,
      },
    },
    include: SETTINGS_INCLUDE,
  });
}

export async function saveSlidecartSettings(shop: string, input: SlidecartSettingsInput) {
  const existing = await getOrCreateSlidecartSettings(shop);

  return prisma.$transaction(async (tx) => {
    await tx.slidecartTier.deleteMany({ where: { settingsId: existing.id } });

    await tx.slidecartSettings.update({
      where: { id: existing.id },
      data: {
        enabled: input.enabled,
        cartTitle: input.cartTitle,
        customText: input.customText,
        progressIntro: input.progressIntro,
        giftChooserText: input.giftChooserText,
        discountCtaNote: input.discountCtaNote,
        maxFreeGifts: input.maxFreeGifts,
        buttonFillColor: input.buttonFillColor,
        buttonTextColor: input.buttonTextColor,
        panelBackground: input.panelBackground,
        timezone: input.timezone || 'UTC',
      },
    });

    await tx.slidecartSchedule.deleteMany({ where: { settingsId: existing.id } });
    if (input.schedules.length) {
      await tx.slidecartSchedule.createMany({
        data: input.schedules.map((schedule) => ({
          settingsId: existing.id,
          name: schedule.name,
          enabled: schedule.enabled,
          startDate: schedule.startDate,
          endDate: schedule.endDate,
          cartTitle: schedule.cartTitle,
          customText: schedule.customText,
          progressIntro: schedule.progressIntro,
          giftChooserText: schedule.giftChooserText,
          discountCtaNote: schedule.discountCtaNote,
          tiers: schedule.tiers,
        })),
      });
    }

    await tx.slidecartTier.createMany({
      data: input.tiers.map((tier) => ({
        settingsId: existing.id,
        tierIndex: tier.tierIndex,
        enabled: tier.enabled,
        requiredSubtotalCents: tier.requiredSubtotalCents,
        rewardLabel: tier.rewardLabel,
        rewardType: tier.rewardType === 'free_shipping' ? 'free_shipping' : 'gift',
        giftVariantId: tier.giftVariantId,
        giftVariantGid: tier.giftVariantGid || '',
        giftTitle: tier.giftTitle,
        giftImageUrl: tier.giftImageUrl || '',
        giftPrice: tier.giftPrice || '',
      })),
    });

    return tx.slidecartSettings.findUniqueOrThrow({
      where: { id: existing.id },
      include: SETTINGS_INCLUDE,
    });
  });
}

type StoredTier = {
  tierIndex: number;
  enabled: boolean;
  requiredSubtotalCents: number;
  rewardLabel: string;
  rewardType: string;
  giftVariantId: string;
  giftVariantGid?: string | null;
  giftTitle: string;
  giftImageUrl?: string | null;
  giftPrice?: string | null;
};

/** Schedule tiers are stored as JSON; coerce defensively. */
export function scheduleTiers(value: unknown): SlidecartTierInput[] {
  if (!Array.isArray(value)) return [];
  return value.map((tier: any, index) => ({
    tierIndex: Number(tier?.tierIndex) || index + 1,
    enabled: Boolean(tier?.enabled),
    requiredSubtotalCents: Math.max(0, Number(tier?.requiredSubtotalCents) || 0),
    rewardLabel: String(tier?.rewardLabel || ''),
    rewardType: tier?.rewardType === 'free_shipping' ? 'free_shipping' : 'gift',
    giftVariantId: String(tier?.giftVariantId || '0'),
    giftVariantGid: String(tier?.giftVariantGid || ''),
    giftTitle: String(tier?.giftTitle || ''),
    giftImageUrl: String(tier?.giftImageUrl || ''),
    giftPrice: String(tier?.giftPrice || ''),
  }));
}

function tierVariantId(tier: StoredTier) {
  // Support legacy rows where only giftVariantGid was stored.
  // Frontend gift selection requires a numeric variantId.
  return Number(tier.giftVariantId || '0') > 0
    ? Number(tier.giftVariantId || '0')
    : gidToLegacyVariantId(tier.giftVariantGid || '');
}

function tiersToProxyConfig(tiers: StoredTier[]) {
  return tiers
    .filter((tier) => tier.enabled)
    .map((tier) => ({
      variantId: tierVariantId(tier),
      rewardLabel: tier.rewardLabel,
      rewardType: tier.rewardType === 'free_shipping' ? 'free_shipping' : 'gift',
      requiredSubtotalCents: tier.requiredSubtotalCents,
      id: `tier-${tier.tierIndex}`,
      gift: {
        variantId: tierVariantId(tier),
        title: tier.giftTitle || tier.rewardLabel,
        image: tier.giftImageUrl || '',
        price: tier.giftPrice || '',
      },
    }));
}

export function settingsToProxyConfig(
  settings: Awaited<ReturnType<typeof getOrCreateSlidecartSettings>>,
  now: Date = new Date(),
) {
  const today = todayInTimezone(settings.timezone, now);
  const active = pickActiveSchedule(settings.schedules, today);
  const text = active ?? settings;

  return {
    enabled: settings.enabled,
    activeSchedule: active ? active.name : null,
    cartTitle: text.cartTitle,
    customText: text.customText,
    progressIntro: text.progressIntro,
    giftChooserText: text.giftChooserText,
    discountCtaNote: text.discountCtaNote,
    maxFreeGifts: settings.maxFreeGifts,
    buttonFillColor: settings.buttonFillColor,
    buttonTextColor: settings.buttonTextColor,
    panelBackground: settings.panelBackground,
    tiers: tiersToProxyConfig(active ? scheduleTiers(active.tiers) : settings.tiers),
  };
}
