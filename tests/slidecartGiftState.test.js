import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const slidecartPath = new URL(
  '../extensions/slidecart/assets/slidecart.js',
  import.meta.url,
);

class FakeClassList {
  values = new Set();

  add(...values) {
    values.forEach((value) => this.values.add(value));
  }

  remove(...values) {
    values.forEach((value) => this.values.delete(value));
  }

  contains(value) {
    return this.values.has(value);
  }
}

class FakeElement {
  constructor(id = '') {
    this.id = id;
    this.classList = new FakeClassList();
    this.style = {
      setProperty(name, value) {
        this[name] = value;
      },
      removeProperty(name) {
        delete this[name];
      },
    };
    this.attributes = new Map();
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  querySelector() {
    return null;
  }

  querySelectorAll() {
    return [];
  }

  matches() {
    return false;
  }

  closest() {
    return null;
  }
}

function loadSlidecartHooks({ nativeFetch, timer } = {}) {
  const changes = [];
  const listeners = new Map();
  const drawer = new FakeElement('awc-slidecart');
  const overlay = new FakeElement('awc-slidecart-overlay');
  const elements = new Map([
    ['awc-slidecart', drawer],
    ['awc-slidecart-overlay', overlay],
    ['awc-cart-title', new FakeElement('awc-cart-title')],
    ['awc-progress-text', new FakeElement('awc-progress-text')],
    ['awc-progress-fill', new FakeElement('awc-progress-fill')],
    ['awc-tier-row', new FakeElement('awc-tier-row')],
    ['awc-lines', new FakeElement('awc-lines')],
    ['awc-subtotal', new FakeElement('awc-subtotal')],
    ['awc-sticky-hint', new FakeElement('awc-sticky-hint')],
    ['awc-order-note', new FakeElement('awc-order-note')],
    ['awc-note-details', new FakeElement('awc-note-details')],
  ]);
  const progressTrack = new FakeElement('progress-track');
  const window = {
    location: { search: '' },
    Shopify: { shop: 'alywillow.myshopify.com' },
    __awcSlidecartTestMode: true,
    setInterval: () => 1,
    clearInterval: () => {},
  };
  const document = {
    readyState: 'complete',
    activeElement: null,
    documentElement: { classList: new FakeClassList() },
    body: { classList: new FakeClassList() },
    getElementById: (id) => elements.get(id) || null,
    querySelector: (selector) => selector === '.awc-progress-track' ? progressTrack : null,
    querySelectorAll: () => [],
    addEventListener: (type, listener) => {
      const existing = listeners.get(type) || [];
      existing.push(listener);
      listeners.set(type, existing);
    },
  };

  const fetch = async (url, options = {}) => {
    if (url === '/cart/change.js') {
      changes.push(JSON.parse(options.body));
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ items: [] }),
        headers: { get: () => null },
      };
    }
    if (nativeFetch) return nativeFetch(url, options);
    throw new Error(`Unexpected fetch in test: ${url}`);
  };
  window.fetch = fetch;

  const source = fs.readFileSync(slidecartPath, 'utf8').replace(
    /\}\)\(\);\s*$/,
    `window.__awcSlidecartTestHooks = { enforceOneGift, bindCartTriggers, patchNetworkCartListeners, render, getProxyConfig, shouldCloseFromSwipe };\n})();`,
  );

  vm.runInNewContext(source, {
    window,
    document,
    fetch,
    console,
    URLSearchParams,
    Intl,
    setTimeout,
    clearTimeout,
    Date,
    Element: FakeElement,
    HTMLElement: FakeElement,
    HTMLAnchorElement: FakeElement,
    HTMLDialogElement: FakeElement,
    HTMLTextAreaElement: FakeElement,
    HTMLDetailsElement: FakeElement,
    setInterval: () => 1,
    clearInterval: () => {},
    ...(timer ? { setTimeout: timer } : {}),
  });

  return {
    hooks: window.__awcSlidecartTestHooks,
    changes,
    listeners,
    drawer,
    overlay,
    elements,
    window,
  };
}

test('duplicate cleanup keeps the gift selected in cart attributes', async () => {
  const { hooks, changes } = loadSlidecartHooks();
  const cart = {
    attributes: { _awc_reward_choice: 'gift:222' },
    items: [
      { key: 'gift-a', variant_id: 111, quantity: 1, properties: { _awc_free_gift: '1' } },
      { key: 'gift-b', variant_id: 222, quantity: 1, properties: { _awc_free_gift: '1' } },
      { key: 'paid-line', variant_id: 333, quantity: 1, properties: {} },
    ],
  };

  const changed = await hooks.enforceOneGift(cart);

  assert.equal(changed, true);
  assert.deepEqual(changes, [{ id: 'gift-a', quantity: 0 }]);
});

test('duplicate cleanup normalizes the selected gift quantity to one', async () => {
  const { hooks, changes } = loadSlidecartHooks();
  const cart = {
    attributes: { _awc_reward_choice: 'gift:222' },
    items: [
      { key: 'gift-b', variant_id: 222, quantity: 3, properties: { _awc_free_gift: '1' } },
    ],
  };

  const changed = await hooks.enforceOneGift(cart);

  assert.equal(changed, true);
  assert.deepEqual(changes, [{ id: 'gift-b', quantity: 1 }]);
});

test('cart intent opens the drawer without waiting for cart synchronization', async () => {
  const { hooks, listeners, drawer } = loadSlidecartHooks();
  let finishReload;
  const reloadPending = new Promise((resolve) => {
    finishReload = resolve;
  });
  hooks.bindCartTriggers(() => reloadPending);

  const target = new FakeElement();
  target.closest = (selector) => {
    if (selector === '#awc-slidecart, #awc-slidecart-overlay') return null;
    if (selector === 'a[href*="/cart"]') return target;
    return null;
  };
  const event = {
    target,
    preventDefault() {},
    stopPropagation() {},
    stopImmediatePropagation() {},
    composedPath: () => [target],
  };

  const clickPromise = listeners.get('click')[0](event);

  assert.equal(drawer.classList.contains('open'), true);
  finishReload();
  await clickPromise;
});

test('multiple cart mutation observers coalesce into one synchronization timer', async () => {
  const scheduled = [];
  const timer = (callback) => {
    scheduled.push(callback);
    return scheduled.length;
  };
  const nativeFetch = async () => ({ ok: true, status: 200 });
  const { hooks, window } = loadSlidecartHooks({ nativeFetch, timer });
  let reloads = 0;
  hooks.patchNetworkCartListeners(async () => {
    reloads += 1;
  });

  await Promise.all([
    window.fetch('/cart/add.js', { method: 'POST' }),
    window.fetch('/cart/add.js', { method: 'POST' }),
  ]);

  assert.equal(scheduled.length, 1);
  await scheduled[0]();
  assert.equal(reloads, 1);
});

test('reward choices stay hidden until authoritative configuration is ready', async () => {
  const { hooks, elements } = loadSlidecartHooks();
  const settings = {
    cartTitle: 'Your Cart',
    currency: 'USD',
    customText: 'Choose one gift',
    giftChooserText: 'Choose reward:',
    progressIntro: 'Add [amount] to unlock [reward].',
    tiers: [
      {
        id: 'tier-1',
        rewardType: 'gift',
        rewardLabel: 'BREATHE Inhaler',
        requiredSubtotalCents: 10000,
        gift: { variantId: 111, title: 'BREATHE Inhaler', image: '' },
      },
    ],
  };
  const cart = {
    item_count: 1,
    items_subtotal_price: 12500,
    total_price: 12500,
    items: [
      {
        key: 'paid',
        variant_id: 999,
        quantity: 1,
        product_title: 'Bar Cleansers – Set of 10',
        final_line_price: 12500,
        original_line_price: 12500,
        properties: {},
      },
    ],
  };

  await hooks.render(settings, cart, { optimistic: true, rewardsReady: false });

  const lines = elements.get('awc-lines').innerHTML;
  assert.doesNotMatch(lines, /data-gift-variant-id/);
  assert.match(lines, /Loading reward options/);
});

test('redesigned gift chooser shows unlocked and future locked rewards after cart items', async () => {
  const { hooks, elements } = loadSlidecartHooks();
  const settings = {
    cartTitle: 'Your Cart',
    currency: 'USD',
    customText: '',
    giftChooserText: 'Choose reward:',
    progressIntro: 'Add [amount] to unlock [reward].',
    tiers: [
      {
        id: 'tier-1',
        rewardType: 'gift',
        rewardLabel: 'BREATHE Inhaler',
        requiredSubtotalCents: 10000,
        gift: { variantId: 111, title: 'BREATHE Inhaler', image: '' },
      },
      {
        id: 'tier-2',
        rewardType: 'gift',
        rewardLabel: 'Forest Trio Set',
        requiredSubtotalCents: 14400,
        gift: { variantId: 222, title: 'Forest Trio Set', image: '' },
      },
    ],
  };
  const cart = {
    item_count: 1,
    items_subtotal_price: 12500,
    total_price: 12500,
    items: [
      {
        key: 'paid',
        variant_id: 999,
        quantity: 1,
        product_title: 'Bar Cleansers – Set of 10',
        final_line_price: 12500,
        original_line_price: 12500,
        properties: {},
      },
    ],
  };

  await hooks.render(settings, cart, { optimistic: true, rewardsReady: true });

  const lines = elements.get('awc-lines').innerHTML;
  assert.ok(lines.indexOf('Bar Cleansers') < lines.indexOf('awc-gifts'));
  assert.match(lines, /Choose your free gift/);
  assert.match(lines, /Unlock at \$144\.00/);
  assert.match(lines, /is-locked/);
  assert.match(lines, /disabled aria-disabled="true"/);
});

test('reward tracker is placed in the checkout footer immediately before subtotal', () => {
  const source = fs.readFileSync(slidecartPath, 'utf8');
  const shellStart = source.indexOf('drawer.innerHTML = `');
  const shellEnd = source.indexOf('`;', shellStart);
  const shell = source.slice(shellStart, shellEnd);

  const footerIndex = shell.indexOf('<div class="awc-foot">');
  const progressIndex = shell.indexOf('<div class="awc-progress">');
  const subtotalIndex = shell.indexOf('<div id="awc-subtotal">');

  assert.ok(footerIndex >= 0);
  assert.ok(footerIndex < progressIndex);
  assert.ok(progressIndex < subtotalIndex);
});

test('mobile swipe closes only for an intentional rightward drag or flick', () => {
  const { hooks } = loadSlidecartHooks();

  assert.equal(hooks.shouldCloseFromSwipe(110, 12, 420, 430), true);
  assert.equal(hooks.shouldCloseFromSwipe(54, 5, 70, 430), true);
  assert.equal(hooks.shouldCloseFromSwipe(48, 90, 80, 430), false);
  assert.equal(hooks.shouldCloseFromSwipe(-140, 4, 180, 430), false);
  assert.equal(hooks.shouldCloseFromSwipe(35, 3, 500, 430), false);
});

test('mobile swipe owns horizontal touch movement without pointer cancellation', () => {
  const source = fs.readFileSync(slidecartPath, 'utf8');
  const swipeStart = source.indexOf('function bindSwipeToClose');
  const swipeEnd = source.indexOf('function buildShell', swipeStart);
  const swipeSource = source.slice(swipeStart, swipeEnd);

  assert.match(swipeSource, /addEventListener\('touchmove'/);
  assert.match(swipeSource, /\{ passive: false \}/);
  assert.match(swipeSource, /event\.preventDefault\(\)/);
  assert.doesNotMatch(swipeSource, /pointercancel/);
});

test('cart item list is locked to vertical scrolling while the gift carousel stays horizontal', () => {
  const stylesheetSource = fs.readFileSync(
    new URL('../extensions/slidecart/assets/slidecart.css', import.meta.url),
    'utf8',
  );

  assert.match(stylesheetSource, /\.awc-lines \{[\s\S]*?overflow-x: hidden;/);
  assert.match(stylesheetSource, /\.awc-gift-row \{[\s\S]*?overflow-x: auto;/);
});

test('gift replacement removes the existing line before adding the new gift', () => {
  const source = fs.readFileSync(slidecartPath, 'utf8');
  const handlerStart = source.indexOf("lines.querySelectorAll('.awc-gift-btn')");
  const handlerEnd = source.indexOf('const rewardChoiceResult', handlerStart);
  const handler = source.slice(handlerStart, handlerEnd);

  const removeIndex = handler.indexOf('cartChangeById(existingGift.key, 0)');
  const addIndex = handler.indexOf('cartAddGift(variantId)');

  assert.ok(removeIndex >= 0, 'gift handler should remove an existing gift');
  assert.ok(addIndex >= 0, 'gift handler should add the selected gift');
  assert.ok(removeIndex < addIndex, 'existing gift must be removed before the selected gift is added');
});

test('reward controls are guarded while a reward selection is pending', () => {
  const source = fs.readFileSync(slidecartPath, 'utf8');

  assert.match(source, /let giftSelectionPending = false/);
  assert.match(source, /if \(giftSelectionPending\) return/);
  assert.match(
    source,
    /const disabled = giftSelectionPending \|\| locked \|\| soldOut/,
    'gift buttons should be disabled while selection is pending',
  );
});

test('cart reloads reject snapshots that began before a newer optimistic mutation', () => {
  const source = fs.readFileSync(slidecartPath, 'utf8');
  const reloadStart = source.indexOf('const reload = (cartOverride = null) =>');
  const reloadEnd = source.indexOf('bindCartTriggers(reload)', reloadStart);
  const reloadSource = source.slice(reloadStart, reloadEnd);

  assert.match(reloadSource, /const expectedMutationId = optimisticMutationId/);
  assert.match(reloadSource, /expectedMutationId !== optimisticMutationId/);
  assert.match(reloadSource, /await cartGet\(\)/);
});

test('configuration starts the direct fallback without waiting for a slow proxy', async () => {
  const requests = [];
  const directConfig = { enabled: true, tiers: [{ id: 'tier-1' }] };
  const nativeFetch = async (url) => {
    requests.push(url);
    if (String(url).startsWith('https://alywillowsc.vercel.app/')) {
      return {
        ok: true,
        text: async () => JSON.stringify(directConfig),
      };
    }
    return new Promise(() => {});
  };
  const { hooks } = loadSlidecartHooks({ nativeFetch });

  const configPromise = hooks.getProxyConfig(
    '/apps/awc-slidecart',
    'https://alywillowsc.vercel.app',
  );
  await Promise.resolve();

  assert.ok(
    requests.some((url) => String(url).startsWith('https://alywillowsc.vercel.app/')),
    'the direct config request should start in parallel with the configured proxy',
  );
  assert.equal(JSON.stringify(await configPromise), JSON.stringify(directConfig));
});

const bundleSettings = {
  cartTitle: 'Your Cart',
  currency: 'USD',
  customText: '',
  giftChooserText: 'Choose reward:',
  progressIntro: 'Add [amount] to unlock [reward].',
  tiers: [],
};

function bundleCart(overrides = {}) {
  return {
    item_count: 1,
    items_subtotal_price: 6000,
    total_price: 6000,
    items: [
      {
        key: 'bundle-line',
        variant_id: 555,
        quantity: 1,
        product_title: 'Custom Product Bundle',
        variant_title: 'Build 82A3E161',
        image: null,
        url: '/products/custom-product-bundle?variant=555&picks=a"b',
        final_line_price: 6000,
        original_line_price: 6000,
        properties: {
          'Bar Cleanser': 'Dragonfly',
          UDC: 'Firefly',
          Empty: '',
          _bundle: 'abc123',
        },
        ...overrides,
      },
    ],
  };
}

async function renderLines(cart) {
  const { hooks, elements } = loadSlidecartHooks();
  await hooks.render(bundleSettings, cart, { optimistic: true, rewardsReady: true });
  return elements.get('awc-lines').innerHTML;
}

test('bundle line lists its picks and hides private or empty properties', async () => {
  const lines = await renderLines(bundleCart());

  assert.match(lines, /Bar Cleanser:<\/span>\s*Dragonfly/);
  assert.match(lines, /UDC:<\/span>\s*Firefly/);
  assert.doesNotMatch(lines, /_bundle/);
  assert.doesNotMatch(lines, /abc123/);
  assert.doesNotMatch(lines, /Empty:/);
});

test('bundle line hides the generated variant title', async () => {
  const lines = await renderLines(bundleCart());

  assert.doesNotMatch(lines, /Build 82A3E161/);
});

test('non-bundle line still shows its variant title and visible properties', async () => {
  const lines = await renderLines(bundleCart({
    variant_title: 'Lavender',
    properties: { Engraving: '<b>Mom</b>', _hidden: 'x' },
  }));

  assert.match(lines, /awc-line-meta">Lavender</);
  assert.match(lines, /Engraving:<\/span>\s*&lt;b&gt;Mom&lt;\/b&gt;/);
  assert.doesNotMatch(lines, /_hidden/);
});

test('line without an image renders a placeholder instead of an empty img', async () => {
  const lines = await renderLines(bundleCart());

  assert.doesNotMatch(lines, /<img src=""/);
  assert.match(lines, /awc-line-image-empty/);

  const withImage = await renderLines(bundleCart({ image: 'https://cdn.example/b.jpg' }));
  assert.match(withImage, /<img src="https:\/\/cdn\.example\/b\.jpg"/);
  assert.doesNotMatch(withImage, /awc-line-image-empty/);
});

test('bundle line title links to the builder so the bundle can be edited', async () => {
  const lines = await renderLines(bundleCart());

  assert.match(lines, /<a class="awc-line-title-link" href="\/products\/custom-product-bundle\?variant=555&amp;picks=a&quot;b">Custom Product Bundle<\/a>/);

  const plain = await renderLines(bundleCart({ properties: {} }));
  assert.doesNotMatch(plain, /awc-line-title-link/);
});
