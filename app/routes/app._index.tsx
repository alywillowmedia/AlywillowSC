import { useEffect, useState } from 'react';
import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { useFetcher, useLoaderData } from 'react-router';
import { useAppBridge } from '@shopify/app-bridge-react';
import { authenticate } from '../shopify.server';
import {
  getOrCreateSlidecartSettings,
  saveSlidecartSettings,
  scheduleTiers,
} from '../models.slidecart.server';
import {
  isValidDate,
  pickActiveSchedule,
  scheduleStatus,
  todayInTimezone,
  type ScheduleStatus,
} from '../slidecart-schedule';
import styles from '../styles/slidecart-admin.module.css';

type VariantOption = {
  value: string;
  gid: string;
  label: string;
  image: string;
  price: string;
  available: boolean;
};

type TierForm = {
  tierIndex: number;
  enabled: boolean;
  requiredSubtotalCents: number;
  rewardLabel: string;
  rewardType: string;
  giftVariantId: string;
  giftVariantGid: string;
  giftTitle: string;
  giftImageUrl: string;
  giftPrice: string;
};

type SettingsForm = {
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
  tiers: TierForm[];
  schedules: ScheduleForm[];
};

type ScheduleForm = {
  key: string;
  name: string;
  enabled: boolean;
  startDate: string;
  endDate: string;
  cartTitle: string;
  customText: string;
  progressIntro: string;
  giftChooserText: string;
  discountCtaNote: string;
  tiers: TierForm[];
};

type LoaderData = {
  settings: SettingsForm;
  variantOptions: VariantOption[];
  timezone: string;
};

const MAX_SCHEDULES = 20;

type ActionData = {
  ok: boolean;
  error?: string;
  warning?: string;
};

const REWARD_TYPE_GIFT = 'gift';
const REWARD_TYPE_FREE_SHIPPING = 'free_shipping';
const SHIPPING_DISCOUNT_TITLE = 'Alywillow Slidecart Free Shipping';
const SHIPPING_DISCOUNT_FUNCTION_HANDLE = 'free-gift-discount';
const SHIPPING_DISCOUNT_METAFIELD_NAMESPACE = '$app:free-gift-discount';
const SHIPPING_DISCOUNT_METAFIELD_KEY = 'function-configuration';

function toTierForm(tier: {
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
}): TierForm {
  return {
    tierIndex: tier.tierIndex,
    enabled: tier.enabled,
    requiredSubtotalCents: tier.requiredSubtotalCents,
    rewardLabel: tier.rewardLabel,
    rewardType: tier.rewardType || REWARD_TYPE_GIFT,
    giftVariantId: tier.giftVariantId,
    giftVariantGid: tier.giftVariantGid || '',
    giftTitle: tier.giftTitle,
    giftImageUrl: tier.giftImageUrl || '',
    giftPrice: tier.giftPrice || '',
  };
}

function toFormSettings(settings: Awaited<ReturnType<typeof getOrCreateSlidecartSettings>>): SettingsForm {
  return {
    enabled: settings.enabled,
    cartTitle: settings.cartTitle,
    customText: settings.customText,
    progressIntro: settings.progressIntro,
    giftChooserText: settings.giftChooserText,
    discountCtaNote: settings.discountCtaNote,
    maxFreeGifts: settings.maxFreeGifts,
    buttonFillColor: settings.buttonFillColor,
    buttonTextColor: settings.buttonTextColor,
    panelBackground: settings.panelBackground,
    tiers: settings.tiers.map(toTierForm),
    schedules: settings.schedules.map((schedule) => ({
      key: `saved-${schedule.id}`,
      name: schedule.name,
      enabled: schedule.enabled,
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      cartTitle: schedule.cartTitle,
      customText: schedule.customText,
      progressIntro: schedule.progressIntro,
      giftChooserText: schedule.giftChooserText,
      discountCtaNote: schedule.discountCtaNote,
      tiers: scheduleTiers(schedule.tiers).map(toTierForm),
    })),
  };
}

function gidToLegacyId(gid: string) {
  const id = String(gid || '').split('/').pop() || '0';
  return /^\d+$/.test(id) ? id : '0';
}

function extractImageUrl(value: any): string {
  const firstImage = Array.isArray(value?.images)
    ? value.images[0]
    : value?.images?.edges?.[0]?.node;

  return String(
    value?.image?.url ||
      value?.image?.src ||
      value?.image?.originalSrc ||
      value?.image?.transformedSrc ||
      value?.featuredImage?.url ||
      value?.featuredImage?.src ||
      value?.featuredImage?.originalSrc ||
      value?.featuredImage?.transformedSrc ||
      value?.featured_image?.url ||
      value?.featured_image?.src ||
      value?.featured_image?.originalSrc ||
      value?.featured_image?.transformedSrc ||
      value?.images?.[0]?.url ||
      value?.images?.[0]?.src ||
      value?.images?.[0]?.originalSrc ||
      value?.images?.[0]?.transformedSrc ||
      value?.images?.edges?.[0]?.node?.url ||
      value?.images?.edges?.[0]?.node?.src ||
      value?.images?.edges?.[0]?.node?.originalSrc ||
      value?.images?.edges?.[0]?.node?.transformedSrc ||
      firstImage?.url ||
      firstImage?.src ||
      firstImage?.originalSrc ||
      firstImage?.transformedSrc ||
      '',
  );
}

function extractPrice(value: any): string {
  return String(value?.price?.amount || value?.price || '');
}

function variantOptionFromNode(variant: any, product: any): VariantOption | null {
  if (!variant?.id) return null;
  const productTitle = product?.title ?? variant?.product?.title ?? 'Product';
  const variantTitle = variant?.title || 'Default';

  return {
    value: String(variant?.legacyResourceId ?? gidToLegacyId(String(variant.id || ''))),
    gid: String(variant.id || ''),
    label: `${productTitle} - ${variantTitle}`,
    image: extractImageUrl({
      image: variant?.image,
      featuredImage: product?.featuredImage || variant?.product?.featuredImage,
      images: product?.images || variant?.product?.images,
    }),
    price: extractPrice(variant),
    available: Boolean(variant?.availableForSale ?? true),
  };
}

function normalizeRewardType(value: unknown) {
  return String(value || '') === REWARD_TYPE_FREE_SHIPPING
    ? REWARD_TYPE_FREE_SHIPPING
    : REWARD_TYPE_GIFT;
}

function shippingTiersForFunction(tiers: TierForm[]) {
  return tiers
    .filter((tier) => tier.enabled && normalizeRewardType(tier.rewardType) === REWARD_TYPE_FREE_SHIPPING)
    .map((tier) => ({
      id: `tier-${tier.tierIndex}`,
      requiredSubtotalCents: Math.max(0, Number(tier.requiredSubtotalCents) || 0),
      rewardLabel: tier.rewardLabel || 'Free shipping',
    }));
}

function buildFreeShippingFunctionConfig(settings: Pick<SettingsForm, 'tiers'> & {
  schedules: Array<Pick<ScheduleForm, 'enabled' | 'startDate' | 'endDate' | 'tiers'>>;
}) {
  // The function reads shop.localTime.date and picks the live schedule itself,
  // so schedules start and end without anyone re-saving.
  return {
    tiers: shippingTiersForFunction(settings.tiers),
    schedules: settings.schedules
      .filter((schedule) => schedule.enabled)
      .map((schedule) => ({
        enabled: true,
        startDate: schedule.startDate,
        endDate: schedule.endDate,
        tiers: shippingTiersForFunction(schedule.tiers),
      })),
  };
}

async function syncFreeShippingDiscount(admin: any, settings: Parameters<typeof buildFreeShippingFunctionConfig>[0]) {
  const config = buildFreeShippingFunctionConfig(settings);
  const hasFreeShippingTier =
    config.tiers.length > 0 || config.schedules.some((schedule) => schedule.tiers.length > 0);

  const existingResponse = await admin.graphql(`#graphql
    query SlidecartShippingDiscount {
      discountNodes(first: 25, query: "type:app method:automatic") {
        nodes {
          id
          discount {
            ... on DiscountAutomaticApp {
              title
            }
          }
        }
      }
    }
  `);
  const existingJson = await existingResponse.json();
  if (existingJson?.errors?.length) {
    throw new Error(existingJson.errors.map((error: any) => error.message).join(', '));
  }
  const existingDiscount = (existingJson?.data?.discountNodes?.nodes ?? []).find((node: any) => {
    return node?.discount?.title === SHIPPING_DISCOUNT_TITLE;
  });

  // Nothing to create; but an existing discount still gets its config updated
  // so removed shipping tiers stop applying.
  if (!hasFreeShippingTier && !existingDiscount?.id) return;

  const automaticAppDiscount = {
    title: SHIPPING_DISCOUNT_TITLE,
    functionHandle: SHIPPING_DISCOUNT_FUNCTION_HANDLE,
    discountClasses: ['SHIPPING'],
    startsAt: new Date().toISOString(),
    combinesWith: {
      orderDiscounts: false,
      productDiscounts: false,
      shippingDiscounts: false,
    },
    metafields: [
      {
        namespace: SHIPPING_DISCOUNT_METAFIELD_NAMESPACE,
        key: SHIPPING_DISCOUNT_METAFIELD_KEY,
        type: 'json',
        value: JSON.stringify(config),
      },
    ],
  };

  const mutation = existingDiscount?.id
    ? `#graphql
      mutation SlidecartUpdateShippingDiscount($id: ID!, $automaticAppDiscount: DiscountAutomaticAppInput!) {
        discountAutomaticAppUpdate(id: $id, automaticAppDiscount: $automaticAppDiscount) {
          automaticAppDiscount {
            discountId
            title
          }
          userErrors {
            field
            message
          }
        }
      }
    `
    : `#graphql
      mutation SlidecartCreateShippingDiscount($automaticAppDiscount: DiscountAutomaticAppInput!) {
        discountAutomaticAppCreate(automaticAppDiscount: $automaticAppDiscount) {
          automaticAppDiscount {
            discountId
            title
          }
          userErrors {
            field
            message
          }
        }
      }
    `;

  const response = await admin.graphql(
    mutation,
    existingDiscount?.id
      ? { variables: { id: existingDiscount.id, automaticAppDiscount } }
      : { variables: { automaticAppDiscount } },
  );
  const json = await response.json();
  if (json?.errors?.length) {
    throw new Error(json.errors.map((error: any) => error.message).join(', '));
  }
  const payload = existingDiscount?.id
    ? json?.data?.discountAutomaticAppUpdate
    : json?.data?.discountAutomaticAppCreate;
  const userErrors = payload?.userErrors ?? [];
  if (userErrors.length) {
    throw new Error(userErrors.map((error: any) => error.message).join(', '));
  }
}

async function fetchShopTimezone(admin: any): Promise<string> {
  const response = await admin.graphql(`#graphql
    query SlidecartShopTimezone {
      shop {
        ianaTimezone
      }
    }
  `);
  const json = await response.json();
  return String(json?.data?.shop?.ianaTimezone || 'UTC');
}

function normalizeTiers(rawTiers: TierForm[] | undefined) {
  return (rawTiers || [])
    .slice(0, 4)
    .map((tier, index) => ({
      tierIndex: index + 1,
      enabled: Boolean(tier.enabled),
      requiredSubtotalCents: Math.max(0, Number(tier.requiredSubtotalCents) || 0),
      rewardLabel: String(tier.rewardLabel || `Tier ${index + 1}`),
      rewardType: normalizeRewardType(tier.rewardType),
      giftVariantId: String(tier.giftVariantId || '0'),
      giftVariantGid: String(tier.giftVariantGid || ''),
      giftTitle: String(tier.giftTitle || tier.rewardLabel || `Tier ${index + 1} Gift`),
      giftImageUrl: String(tier.giftImageUrl || ''),
      giftPrice: String(tier.giftPrice || ''),
    }));
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const settings = await getOrCreateSlidecartSettings(session.shop);
  const timezone = await fetchShopTimezone(admin).catch(() => settings.timezone || 'UTC');

  const productsResponse = await admin.graphql(`#graphql
    query SlidecartVariants {
      products(first: 50, sortKey: TITLE) {
        edges {
          node {
            title
            featuredImage {
              url
            }
            images(first: 1) {
              edges {
                node {
                  url
                }
              }
            }
            variants(first: 50) {
              edges {
                node {
                  id
                  legacyResourceId
                  title
                  displayName
                  availableForSale
                  image {
                    url
                  }
                  price
                }
              }
            }
          }
        }
      }
    }
  `);

  const productsJson = await productsResponse.json();

  const quickVariantOptions: VariantOption[] =
    productsJson?.data?.products?.edges?.flatMap((edge: any) => {
      return (edge?.node?.variants?.edges ?? [])
        .map((variantEdge: any) => variantOptionFromNode(variantEdge?.node, edge?.node))
        .filter(Boolean);
    }) ?? [];

  const selectedVariantGids = [
    ...new Set(
      [...settings.tiers, ...settings.schedules.flatMap((schedule) => scheduleTiers(schedule.tiers))]
        .map((tier) => String(tier.giftVariantGid || '').trim())
        .filter(Boolean),
    ),
  ];

  let selectedVariantOptions: VariantOption[] = [];
  if (selectedVariantGids.length) {
    const selectedResponse = await admin.graphql(
      `#graphql
        query SlidecartSelectedVariants($ids: [ID!]!) {
          nodes(ids: $ids) {
            ... on ProductVariant {
              id
              legacyResourceId
              title
              availableForSale
              image {
                url
              }
              price
              product {
                title
                featuredImage {
                  url
                }
                images(first: 1) {
                  edges {
                    node {
                      url
                    }
                  }
                }
              }
            }
          }
        }
      `,
      { variables: { ids: selectedVariantGids } },
    );
    const selectedJson = await selectedResponse.json();
    selectedVariantOptions = (selectedJson?.data?.nodes ?? [])
      .map((node: any) => variantOptionFromNode(node, node?.product))
      .filter(Boolean);
  }

  const variantOptions = [...selectedVariantOptions, ...quickVariantOptions].filter((option, index, all) => {
    return option && all.findIndex((candidate) => candidate.gid === option.gid) === index;
  });

  return {
    settings: toFormSettings(settings),
    variantOptions,
    timezone,
  } satisfies LoaderData;
};

export const action = async ({ request }: ActionFunctionArgs) => {
  try {
    const { admin, session } = await authenticate.admin(request);
    const formData = await request.formData();
    const payloadText = String(formData.get('config_json') || '{}');

    let payload: SettingsForm;
    try {
      payload = JSON.parse(payloadText) as SettingsForm;
    } catch {
      return { ok: false, error: 'Invalid settings payload' } satisfies ActionData;
    }

    const tiers = normalizeTiers(payload.tiers);

    if (tiers.length !== 4) {
      return { ok: false, error: 'Exactly 4 tiers are required' } satisfies ActionData;
    }

    const rawSchedules = Array.isArray(payload.schedules) ? payload.schedules : [];
    if (rawSchedules.length > MAX_SCHEDULES) {
      return { ok: false, error: `At most ${MAX_SCHEDULES} schedules are allowed` } satisfies ActionData;
    }

    const schedules = [];
    for (const [index, raw] of rawSchedules.entries()) {
      const name = String(raw.name || '').trim() || `Schedule ${index + 1}`;
      const startDate = String(raw.startDate || '');
      const endDate = String(raw.endDate || '');
      if (!isValidDate(startDate) || !isValidDate(endDate)) {
        return { ok: false, error: `"${name}" needs a start and end date` } satisfies ActionData;
      }
      if (endDate < startDate) {
        return { ok: false, error: `"${name}" ends before it starts` } satisfies ActionData;
      }
      const scheduleTierList = normalizeTiers(raw.tiers);
      if (scheduleTierList.length !== 4) {
        return { ok: false, error: `"${name}" needs exactly 4 tiers` } satisfies ActionData;
      }
      schedules.push({
        name,
        enabled: Boolean(raw.enabled),
        startDate,
        endDate,
        cartTitle: String(raw.cartTitle || 'Your Cart'),
        customText: String(raw.customText || ''),
        progressIntro: String(raw.progressIntro || "You're only [amount] away from getting [reward] for free!"),
        giftChooserText: String(raw.giftChooserText || 'Choose reward:'),
        discountCtaNote: String(raw.discountCtaNote || 'Add discount code at checkout'),
        tiers: scheduleTierList,
      });
    }

    const timezone = await fetchShopTimezone(admin).catch(() => 'UTC');

    const normalizedSettings = {
      enabled: Boolean(payload.enabled),
      cartTitle: String(payload.cartTitle || 'Your Cart'),
      customText: String(payload.customText || ''),
      progressIntro: String(payload.progressIntro || "You're only [amount] away from getting [reward] for free!"),
      giftChooserText: String(payload.giftChooserText || 'Choose reward:'),
      discountCtaNote: String(payload.discountCtaNote || 'Add discount code at checkout'),
      maxFreeGifts: 1,
      buttonFillColor: String(payload.buttonFillColor || '#000000'),
      buttonTextColor: String(payload.buttonTextColor || '#FFFFFF'),
      panelBackground: String(payload.panelBackground || '#f3f3f3'),
      timezone,
      tiers,
      schedules,
    };

    await saveSlidecartSettings(session.shop, normalizedSettings);

    try {
      await syncFreeShippingDiscount(admin, normalizedSettings);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Shopify discount sync error';
      return {
        ok: true,
        warning: `Settings saved, but free shipping discount sync failed: ${message}`,
      } satisfies ActionData;
    }

    return { ok: true } satisfies ActionData;
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown server error';
    return { ok: false, error: `Unable to save slidecart settings: ${message}` } satisfies ActionData;
  }
};

const STATUS_BADGE: Record<ScheduleStatus, { label: string; tone: 'success' | 'info' | 'neutral' | 'warning' | 'critical' }> = {
  live: { label: 'Live now', tone: 'success' },
  upcoming: { label: 'Upcoming', tone: 'info' },
  ended: { label: 'Ended', tone: 'neutral' },
  off: { label: 'Off', tone: 'warning' },
  invalid: { label: 'Fix dates', tone: 'critical' },
};

let scheduleKeySeed = 0;
function newScheduleKey() {
  scheduleKeySeed += 1;
  return `new-${Date.now()}-${scheduleKeySeed}`;
}

function addDays(date: string, days: number) {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() + days);
  return parsed.toISOString().slice(0, 10);
}

function formatDate(date: string) {
  if (!isValidDate(date)) return date || '—';
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

type TierCardProps = {
  tier: TierForm;
  idPrefix: string;
  variantOptions: VariantOption[];
  onChange: (next: Partial<TierForm>) => void;
  onPick: () => void;
};

function TierCard({ tier, idPrefix, variantOptions, onChange, onPick }: TierCardProps) {
  return (
    <div className={styles.tierCard}>
      <div className={styles.tierHead}>
        <h3 style={{ margin: 0 }}>Tier {tier.tierIndex}</h3>
        <s-checkbox
          label="Enabled"
          checked={tier.enabled}
          onChange={(e) => onChange({ enabled: e.currentTarget.checked })}
        />
      </div>

      <div className={styles.twoCol}>
        <s-text-field
          label="Reward label"
          value={tier.rewardLabel}
          onChange={(e) => onChange({ rewardLabel: e.currentTarget.value })}
        />
        <s-text-field
          label="Threshold ($)"
          value={String(Math.round(tier.requiredSubtotalCents / 100))}
          onChange={(e) =>
            onChange({
              requiredSubtotalCents: Math.max(0, Number(e.currentTarget.value || 0) * 100),
            })
          }
        />
      </div>

      <div className={styles.rewardTypeRow}>
        <div className={styles.fieldLabel}>Reward type</div>
        <div className={styles.rewardTypeToggle}>
          <button
            type="button"
            className={`${styles.rewardTypeButton} ${
              normalizeRewardType(tier.rewardType) === REWARD_TYPE_GIFT ? styles.rewardTypeButtonActive : ''
            }`}
            onClick={() => onChange({ rewardType: REWARD_TYPE_GIFT })}
          >
            Free gift
          </button>
          <button
            type="button"
            className={`${styles.rewardTypeButton} ${
              normalizeRewardType(tier.rewardType) === REWARD_TYPE_FREE_SHIPPING ? styles.rewardTypeButtonActive : ''
            }`}
            onClick={() => onChange({ rewardType: REWARD_TYPE_FREE_SHIPPING })}
          >
            Free shipping
          </button>
        </div>
      </div>

      {normalizeRewardType(tier.rewardType) === REWARD_TYPE_GIFT ? (
        <>
          <div className={styles.pickerRow}>
            <s-button onClick={onPick}>Search & select gift in Shopify</s-button>
            <span className={styles.quickLabel}>or quick select:</span>
            <s-select
              label="Quick select gift"
              labelAccessibilityVisibility="exclusive"
              value={tier.giftVariantId}
              onChange={(e) => {
                const selected = variantOptions.find((v) => v.value === e.currentTarget.value);
                if (!selected) {
                  onChange({ giftVariantId: '0', giftVariantGid: '', giftTitle: '', giftImageUrl: '', giftPrice: '' });
                  return;
                }
                onChange({
                  giftVariantId: selected.value,
                  giftVariantGid: selected.gid,
                  giftTitle: selected.label,
                  giftImageUrl: selected.image,
                  giftPrice: selected.price,
                });
              }}
            >
              <option value="0">Select variant</option>
              {variantOptions.map((option) => (
                <option key={`${idPrefix}-${tier.tierIndex}-${option.gid}`} value={option.value}>
                  {option.label}{option.available ? '' : ' (Sold out)'}
                </option>
              ))}
            </s-select>
          </div>

          <div className={styles.preview}>
            <img
              src={tier.giftImageUrl || 'https://cdn.shopify.com/s/files/1/0533/2089/files/placeholder-images-image_medium.png'}
              alt="Gift preview"
            />
            <div>
              <div className={styles.previewTitle}>{tier.giftTitle || 'No gift selected'}</div>
              <div className={styles.previewMeta}>{tier.giftPrice ? `$${tier.giftPrice}` : 'No price'}</div>
            </div>
          </div>
        </>
      ) : (
        <div className={styles.preview}>
          <div className={styles.shippingPreviewIcon}>%</div>
          <div>
            <div className={styles.previewTitle}>Free shipping</div>
            <div className={styles.previewMeta}>Unlocks at ${Math.round(tier.requiredSubtotalCents / 100)}</div>
          </div>
        </div>
      )}
    </div>
  );
}

type TextFieldsProps = {
  value: Pick<SettingsForm, 'cartTitle' | 'progressIntro' | 'giftChooserText' | 'customText' | 'discountCtaNote'>;
  onChange: (next: Partial<TextFieldsProps['value']>) => void;
};

function DrawerTextFields({ value, onChange }: TextFieldsProps) {
  return (
    <>
      <s-text-field
        label="Cart title"
        value={value.cartTitle}
        onChange={(e) => onChange({ cartTitle: e.currentTarget.value })}
      />

      <s-text-area
        label="Progress text (use [amount] and [reward])"
        value={value.progressIntro}
        onChange={(e) => onChange({ progressIntro: e.currentTarget.value })}
      />

      <s-text-field
        label="Reward chooser heading"
        value={value.giftChooserText}
        onChange={(e) => onChange({ giftChooserText: e.currentTarget.value })}
      />

      <s-text-area
        label="Custom text block"
        value={value.customText}
        onChange={(e) => onChange({ customText: e.currentTarget.value })}
      />

      <s-text-field
        label="Checkout note"
        value={value.discountCtaNote}
        onChange={(e) => onChange({ discountCtaNote: e.currentTarget.value })}
      />
    </>
  );
}

export default function AppIndex() {
  const { settings, variantOptions, timezone } = useLoaderData<LoaderData>();
  const fetcher = useFetcher<ActionData>();
  const shopify = useAppBridge() as any;
  const [form, setForm] = useState<SettingsForm>(settings);
  const [openScheduleKey, setOpenScheduleKey] = useState<string | null>(null);
  const isSaving = fetcher.state !== 'idle';
  const variantById = new Map(variantOptions.map((option) => [option.value, option]));
  const variantByGid = new Map(variantOptions.map((option) => [option.gid, option]));
  const today = todayInTimezone(timezone);
  const liveSchedule = pickActiveSchedule(form.schedules, today);

  useEffect(() => {
    if (fetcher.data?.ok) {
      shopify.toast.show('Slidecart settings saved');
      if (fetcher.data.warning) {
        shopify.toast.show(fetcher.data.warning, { isError: true });
      }
    }
    if (fetcher.data && !fetcher.data.ok && fetcher.data.error) {
      shopify.toast.show(fetcher.data.error, { isError: true });
    }
  }, [fetcher.data, shopify]);

  useEffect(() => {
    function fillTier(tier: TierForm) {
      if (normalizeRewardType(tier.rewardType) === REWARD_TYPE_FREE_SHIPPING) return tier;
      const match = variantById.get(tier.giftVariantId) || variantByGid.get(tier.giftVariantGid);
      if (!match) return tier;

      const next = { ...tier };
      let changed = false;
      if (!next.giftImageUrl && match.image) {
        next.giftImageUrl = match.image;
        changed = true;
      }
      if (!next.giftPrice && match.price) {
        next.giftPrice = match.price;
        changed = true;
      }
      if ((!next.giftTitle || next.giftTitle.startsWith('Tier ')) && match.label) {
        next.giftTitle = match.label;
        changed = true;
      }
      return changed ? next : tier;
    }

    setForm((current) => {
      const tiers = current.tiers.map(fillTier);
      const schedules = current.schedules.map((schedule) => {
        const scheduleTiers = schedule.tiers.map(fillTier);
        return scheduleTiers.some((tier, i) => tier !== schedule.tiers[i]) ? { ...schedule, tiers: scheduleTiers } : schedule;
      });
      const changed =
        tiers.some((tier, i) => tier !== current.tiers[i]) ||
        schedules.some((schedule, i) => schedule !== current.schedules[i]);
      return changed ? { ...current, tiers, schedules } : current;
    });
  }, [variantByGid, variantById]);

  function updateTier(index: number, next: Partial<TierForm>) {
    setForm((current) => {
      const tiers = [...current.tiers];
      tiers[index] = { ...tiers[index], ...next };
      return { ...current, tiers };
    });
  }

  function updateSchedule(key: string, next: Partial<ScheduleForm>) {
    setForm((current) => ({
      ...current,
      schedules: current.schedules.map((schedule) => (schedule.key === key ? { ...schedule, ...next } : schedule)),
    }));
  }

  function updateScheduleTier(key: string, index: number, next: Partial<TierForm>) {
    setForm((current) => ({
      ...current,
      schedules: current.schedules.map((schedule) => {
        if (schedule.key !== key) return schedule;
        const tiers = [...schedule.tiers];
        tiers[index] = { ...tiers[index], ...next };
        return { ...schedule, tiers };
      }),
    }));
  }

  function addSchedule(copyFrom?: ScheduleForm) {
    const source = copyFrom ?? form;
    const startDate = copyFrom ? copyFrom.startDate : addDays(today, 1);
    const schedule: ScheduleForm = {
      key: newScheduleKey(),
      name: copyFrom ? `${copyFrom.name} (copy)` : `Promotion ${form.schedules.length + 1}`,
      enabled: true,
      startDate,
      endDate: copyFrom ? copyFrom.endDate : addDays(startDate, 6),
      cartTitle: source.cartTitle,
      customText: source.customText,
      progressIntro: source.progressIntro,
      giftChooserText: source.giftChooserText,
      discountCtaNote: source.discountCtaNote,
      tiers: source.tiers.map((tier) => ({ ...tier })),
    };
    setForm((current) => ({ ...current, schedules: [...current.schedules, schedule] }));
    setOpenScheduleKey(schedule.key);
  }

  function removeSchedule(key: string) {
    setForm((current) => ({ ...current, schedules: current.schedules.filter((schedule) => schedule.key !== key) }));
    if (openScheduleKey === key) setOpenScheduleKey(null);
  }

  async function pickGift(currentLabel: string): Promise<Partial<TierForm> | null> {
    if (!shopify?.resourcePicker) {
      shopify.toast.show('Resource picker unavailable', { isError: true });
      return null;
    }

    const selection = await shopify.resourcePicker({
      type: 'product',
      action: 'select',
      multiple: false,
      filter: { hidden: false, draft: true, archived: false, variants: true },
    });

    const product = Array.isArray(selection) ? selection[0] : selection?.selection?.[0];
    if (!product) return null;

    const variant = Array.isArray(product.variants) && product.variants.length ? product.variants[0] : null;
    if (!variant?.id) {
      shopify.toast.show('Please select a product variant', { isError: true });
      return null;
    }
    const variantGid = String(variant.id);
    const variantId = gidToLegacyId(variantGid);
    const knownVariant = variantByGid.get(variantGid) || variantById.get(variantId);
    const productTitle = String(product.title || 'Product');
    const variantTitle = String(variant.title || 'Default');
    const displayTitle = `${productTitle} - ${variantTitle}`;
    const image = knownVariant?.image || extractImageUrl({
      image: variant.image,
      featuredImage: product.featuredImage,
      images: product.images,
    });
    const price = knownVariant?.price || extractPrice(variant);

    return {
      giftVariantId: variantId,
      giftVariantGid: variantGid,
      giftTitle: displayTitle,
      giftImageUrl: image,
      giftPrice: price,
      rewardLabel: currentLabel || productTitle,
    };
  }

  const sortedSchedules = [...form.schedules].sort((a, b) => a.startDate.localeCompare(b.startDate));

  return (
    <s-page heading="Slidecart Settings">
      <s-section heading="General">
        <div className={styles.stack}>
          <s-checkbox
            label="Enable slidecart"
            checked={form.enabled}
            onChange={(e) => setForm((c) => ({ ...c, enabled: e.currentTarget.checked }))}
          />

          {liveSchedule ? (
            <s-banner tone="info">
              &ldquo;{liveSchedule.name}&rdquo; is live until {formatDate(liveSchedule.endDate)}. Its text and tiers are
              showing on the storefront instead of the defaults below.
            </s-banner>
          ) : null}

          <DrawerTextFields value={form} onChange={(next) => setForm((c) => ({ ...c, ...next }))} />
        </div>
      </s-section>

      <s-section heading="Style">
        <div className={styles.colorGrid}>
          <s-text-field
            label="Button fill color"
            value={form.buttonFillColor}
            onChange={(e) => setForm((c) => ({ ...c, buttonFillColor: e.currentTarget.value }))}
          />
          <s-text-field
            label="Button text color"
            value={form.buttonTextColor}
            onChange={(e) => setForm((c) => ({ ...c, buttonTextColor: e.currentTarget.value }))}
          />
          <s-text-field
            label="Drawer background color"
            value={form.panelBackground}
            onChange={(e) => setForm((c) => ({ ...c, panelBackground: e.currentTarget.value }))}
          />
        </div>
      </s-section>

      <s-section heading="Tier rewards">
        <div className={styles.tierGrid}>
          {form.tiers.map((tier, index) => (
            <TierCard
              key={tier.tierIndex}
              tier={tier}
              idPrefix="default"
              variantOptions={variantOptions}
              onChange={(next) => updateTier(index, next)}
              onPick={async () => {
                const next = await pickGift(tier.rewardLabel);
                if (next) updateTier(index, next);
              }}
            />
          ))}
        </div>
      </s-section>

      <s-section heading="Scheduled changes">
        <div className={styles.stack}>
          <p className={styles.scheduleHint}>
            Swap the drawer text and tiers between two dates. Dates are inclusive and use the store timezone
            ({timezone}). If schedules overlap, the one that started most recently wins. Outside every schedule the
            defaults above apply.
          </p>

          {sortedSchedules.length === 0 ? (
            <div className={styles.scheduleEmpty}>No scheduled changes yet.</div>
          ) : null}

          {sortedSchedules.map((schedule) => {
            const status = scheduleStatus(schedule, today);
            const badge = STATUS_BADGE[status];
            const isOpen = openScheduleKey === schedule.key;
            const isWinner = liveSchedule?.key === schedule.key;
            return (
              <div key={schedule.key} className={styles.scheduleCard}>
                <div className={styles.scheduleHead}>
                  <button
                    type="button"
                    className={styles.scheduleToggle}
                    aria-expanded={isOpen}
                    onClick={() => setOpenScheduleKey(isOpen ? null : schedule.key)}
                  >
                    <span className={styles.scheduleChevron} data-open={isOpen ? 'true' : 'false'}>▸</span>
                    <span className={styles.scheduleName}>{schedule.name || 'Untitled schedule'}</span>
                    <span className={styles.scheduleDates}>
                      {formatDate(schedule.startDate)} – {formatDate(schedule.endDate)}
                    </span>
                  </button>
                  <s-badge tone={badge.tone}>
                    {status === 'live' && !isWinner ? 'Overridden' : badge.label}
                  </s-badge>
                </div>

                {isOpen ? (
                  <div className={styles.scheduleBody}>
                    <div className={styles.scheduleMeta}>
                      <s-text-field
                        label="Schedule name"
                        value={schedule.name}
                        onChange={(e) => updateSchedule(schedule.key, { name: e.currentTarget.value })}
                      />
                      <s-date-field
                        label="Start date"
                        value={schedule.startDate}
                        onChange={(e) => updateSchedule(schedule.key, { startDate: e.currentTarget.value })}
                      />
                      <s-date-field
                        label="End date"
                        value={schedule.endDate}
                        onChange={(e) => updateSchedule(schedule.key, { endDate: e.currentTarget.value })}
                      />
                    </div>
                    {status === 'invalid' ? (
                      <s-banner tone="critical">Choose a start date and an end date on or after it.</s-banner>
                    ) : null}
                    <s-checkbox
                      label="Enabled"
                      checked={schedule.enabled}
                      onChange={(e) => updateSchedule(schedule.key, { enabled: e.currentTarget.checked })}
                    />

                    <h3 className={styles.scheduleSubhead}>Drawer text</h3>
                    <div className={styles.stack}>
                      <DrawerTextFields value={schedule} onChange={(next) => updateSchedule(schedule.key, next)} />
                    </div>

                    <h3 className={styles.scheduleSubhead}>Tiers</h3>
                    <div className={styles.tierGrid}>
                      {schedule.tiers.map((tier, index) => (
                        <TierCard
                          key={tier.tierIndex}
                          tier={tier}
                          idPrefix={schedule.key}
                          variantOptions={variantOptions}
                          onChange={(next) => updateScheduleTier(schedule.key, index, next)}
                          onPick={async () => {
                            const next = await pickGift(tier.rewardLabel);
                            if (next) updateScheduleTier(schedule.key, index, next);
                          }}
                        />
                      ))}
                    </div>

                    <div className={styles.scheduleActions}>
                      <s-button onClick={() => addSchedule(schedule)}>Duplicate</s-button>
                      <s-button tone="critical" onClick={() => removeSchedule(schedule.key)}>Delete schedule</s-button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}

          <div>
            <s-button
              onClick={() => addSchedule()}
              {...(form.schedules.length >= MAX_SCHEDULES ? { disabled: true } : {})}
            >
              Add scheduled change
            </s-button>
          </div>
        </div>
      </s-section>

      <fetcher.Form method="post">
        <input type="hidden" name="config_json" value={JSON.stringify(form)} />
        <s-button type="submit" variant="primary" {...(isSaving ? { loading: true } : {})}>Save settings</s-button>
      </fetcher.Form>
    </s-page>
  );
}
