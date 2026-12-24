<script setup lang="ts">
/**
 * CAFÉ MIRA — the demo's second website: a menu, a basket, and an honest answer about checkout
 * (`cafe.ts` says why it exists and what it may promise).
 *
 * It is the CAFÉ's own website, like `StudioVela.vue` is the studio's: its own palette, its own
 * English copy, its own navigation, client-routed under `/demo/cafe`. The companion in the corner is
 * the shipped widget; it can answer from the menu, open the page an answer came from and outline the
 * dish — and the visitor presses Add, because the widget never clicks for anybody.
 *
 * THE BASKET IS THE SITE'S, and it lives in this tab's session storage so it survives moving between
 * the café's pages. "Send the order request" is labelled as the demo's simulation of the website
 * chat's planned basket (website-chat plan P3): it files the order in the café's inbox — which the
 * Owner view shows — and says, in the basket, that paying from the chat is coming.
 */
import { computed, ref, watch } from "vue";
import { goTo } from "../mini/nav.js";
import {
  CAFE_FACTS,
  CAFE_NAME,
  CAFE_ROUTES,
  MENU,
  MENU_SECTIONS,
  addToBasket,
  basketCount,
  basketLines,
  basketTotal,
  cafePageFor,
  euro,
  itemsIn,
  orderText,
  removeFromBasket,
  type Basket,
} from "./cafe.js";

const props = defineProps<{ url: string }>();
const emit = defineEmits<{ (e: "order", text: string): void }>();

const page = computed(() => cafePageFor(props.url));

/** Namespaced like the demo's other keys; a storage that throws is a basket that forgets. */
const BASKET_KEY = "00mini.demo.cafe.basket";
function readBasket(): Basket {
  try {
    const raw = typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(BASKET_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? (parsed as Basket) : {};
  } catch {
    return {};
  }
}
const basket = ref<Basket>(readBasket());
watch(basket, (next) => {
  try {
    sessionStorage.setItem(BASKET_KEY, JSON.stringify(next));
  } catch {
    /* private mode: the basket lives for this page only */
  }
});

const lines = computed(() => basketLines(basket.value));
const count = computed(() => basketCount(basket.value));
const total = computed(() => basketTotal(basket.value));
const basketOpen = ref(false);
/** The order request the visitor just sent, shown back to them once. */
const sent = ref<string | null>(null);

function qty(id: string): number {
  return basket.value[id] ?? 0;
}
function add(id: string): void {
  basket.value = addToBasket(basket.value, id);
  sent.value = null;
}
function remove(id: string): void {
  basket.value = removeFromBasket(basket.value, id);
}
function send(): void {
  if (!count.value) return;
  const text = orderText(basket.value);
  emit("order", text);
  sent.value = text;
  basket.value = {};
}

/** Today's bake on the home page: the bakery section, which is what a morning visitor came for. */
const bake = computed(() => itemsIn("Bakery"));
const DIET_LABEL: Record<string, string> = { vegan: "Vegan", vegetarian: "Vegetarian", "gluten-free": "Gluten-free" };
</script>

<template>
  <div class="mira">
    <header class="mira-head">
      <a class="mira-mark" href="/demo/cafe" @click.prevent="goTo('/demo/cafe')">
        {{ CAFE_NAME }}
        <em>coffee · breakfast · bakery</em>
      </a>
      <nav class="mira-nav" :aria-label="CAFE_NAME">
        <a
          v-for="route in CAFE_ROUTES"
          :key="route.id"
          :href="route.path"
          :aria-current="route.id === page.id ? 'page' : undefined"
          @click.prevent="goTo(route.path)"
          >{{ route.label }}</a
        >
      </nav>
      <button type="button" class="mira-basket-btn" :aria-label="`Basket, ${count} items`" @click="basketOpen = true">
        Basket <span class="mira-count">{{ count }}</span>
      </button>
    </header>

    <main class="mira-main">
      <!-- ── home ──────────────────────────────────────────────────────────────────────────── -->
      <template v-if="page.id === 'home'">
        <section class="mira-hero">
          <div class="mira-hero-say">
            <h1 class="mira-display">Coffee from half seven. Bread from before that.</h1>
            <p class="mira-lead">
              A small café by the tram stop: one roaster, a short breakfast menu, and a bakery that is
              usually sold out by noon.
            </p>
            <a class="mira-cta" href="/demo/cafe/menu" @click.prevent="goTo('/demo/cafe/menu')">See the menu</a>
          </div>
          <div class="mira-hero-card" aria-label="Today's bake">
            <p class="mira-card-kicker">Today's bake</p>
            <ul class="mira-bake">
              <li v-for="item in bake" :key="item.id">
                <span class="mira-bake-name">{{ item.name }}</span>
                <span class="mira-bake-price">{{ euro(item.price) }}</span>
                <button type="button" class="mira-add" :aria-label="`Add ${item.name}`" @click="add(item.id)">Add</button>
              </li>
            </ul>
          </div>
        </section>
      </template>

      <!-- ── menu ──────────────────────────────────────────────────────────────────────────── -->
      <template v-else-if="page.id === 'menu'">
        <h1 class="mira-display">Menu</h1>
        <p class="mira-lead">Everything is made here, most of it this morning. Oat milk costs nothing extra.</p>
        <section v-for="section in MENU_SECTIONS" :key="section" class="mira-section" :aria-label="section">
          <h2 class="mira-h2">{{ section }}</h2>
          <ul class="mira-items">
            <li v-for="item in itemsIn(section)" :id="`dish-${item.id}`" :key="item.id" class="mira-item">
              <div class="mira-item-main">
                <p class="mira-item-name">
                  {{ item.name }}
                  <span v-for="d in item.diet" :key="d" class="mira-tag">{{ DIET_LABEL[d] }}</span>
                </p>
                <p class="mira-item-line">{{ item.line }}</p>
              </div>
              <span class="mira-item-price">{{ euro(item.price) }}</span>
              <span class="mira-qty">
                <button v-if="qty(item.id)" type="button" class="mira-step" :aria-label="`One fewer ${item.name}`" @click="remove(item.id)">−</button>
                <span v-if="qty(item.id)" class="mira-qty-n">{{ qty(item.id) }}</span>
                <button type="button" class="mira-add" :aria-label="`Add ${item.name}`" @click="add(item.id)">{{ qty(item.id) ? "+" : "Add" }}</button>
              </span>
            </li>
          </ul>
        </section>
        <p class="mira-note">{{ MENU.length }} things on the menu today.</p>
      </template>

      <!-- ── visit ─────────────────────────────────────────────────────────────────────────── -->
      <template v-else>
        <h1 class="mira-display">Visit</h1>
        <p class="mira-lead">{{ CAFE_FACTS.address }}.</p>
        <dl class="mira-hours">
          <template v-for="h in CAFE_FACTS.hours" :key="h.days">
            <dt>{{ h.days }}</dt>
            <dd>{{ h.time }}</dd>
          </template>
        </dl>
        <p class="mira-body">{{ CAFE_FACTS.seats }}</p>
        <p class="mira-body">{{ CAFE_FACTS.access }}</p>
      </template>
    </main>

    <!-- ── the basket ───────────────────────────────────────────────────────────────────────── -->
    <div v-if="basketOpen" class="mira-scrim" @click="basketOpen = false" />
    <aside v-if="basketOpen" class="mira-basket" role="dialog" aria-modal="false" aria-label="Basket">
      <header class="mira-basket-head">
        <h2 class="mira-h2">Your basket</h2>
        <button type="button" class="mira-close" aria-label="Close the basket" @click="basketOpen = false">×</button>
      </header>
      <p v-if="sent" class="mira-sent" role="status">
        <strong>Sent to the café (simulated).</strong> {{ sent }} The café sees it in Owner view, above.
      </p>
      <p v-else-if="!lines.length" class="mira-body">Nothing here yet. Add something from the menu.</p>
      <ul v-if="lines.length" class="mira-lines">
        <li v-for="line in lines" :key="line.item.id">
          <span class="mira-line-name">{{ line.qty }} × {{ line.item.name }}</span>
          <span class="mira-line-total">{{ euro(line.total) }}</span>
          <span class="mira-qty">
            <button type="button" class="mira-step" :aria-label="`One fewer ${line.item.name}`" @click="remove(line.item.id)">−</button>
            <button type="button" class="mira-step" :aria-label="`One more ${line.item.name}`" @click="add(line.item.id)">+</button>
          </span>
        </li>
      </ul>
      <p v-if="lines.length" class="mira-total"><span>Total</span> <strong>{{ euro(total) }}</strong></p>
      <button v-if="lines.length" type="button" class="mira-cta mira-send" @click="send">Send the order request</button>
      <!-- The one sentence this basket must never leave out: what checkout does today, and what is coming. -->
      <p class="mira-demo-note">
        <strong>Demo.</strong> Paying from the chat is coming: the website chat will send the café your order and send you
        a payment link. Today this basket sends the order request only, and no money moves.
      </p>
    </aside>
  </div>
</template>

<style>
/* Unscoped and prefixed `mira-`, like Studio Vela's `vela-`: the widget's shadow root inherits none of it. */
.mira {
  --mira-paper: #fbf6ef;
  --mira-ink: #2a211b;
  --mira-dim: #6b5d52;
  --mira-line: #eadfd2;
  --mira-clay: #9c4221;
  --mira-card: #f3e7d8;
  --mira-display: "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif;
  min-height: 100%;
  background: var(--mira-paper);
  color: var(--mira-ink);
  font-family: var(--font-sans);
}
@media (prefers-color-scheme: dark) {
  .mira {
    --mira-paper: #1a1512;
    --mira-ink: #f1e7dc;
    --mira-dim: #b9a898;
    --mira-line: #33291f;
    --mira-clay: #e8835a;
    --mira-card: #241c16;
  }
}
.mira-head {
  display: flex;
  align-items: center;
  gap: 12px 20px;
  flex-wrap: wrap;
  max-width: 62rem;
  margin: 0 auto;
  padding: 22px 24px 16px;
  border-bottom: 1px solid var(--mira-line);
}
.mira-mark {
  color: inherit;
  text-decoration: none;
  font: 600 22px/1.1 var(--mira-display);
}
.mira-mark em {
  display: block;
  font: 400 10.5px/1.6 var(--font-sans);
  font-style: normal;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--mira-dim);
}
.mira-nav {
  margin-inline-start: auto;
  display: flex;
  gap: 18px;
}
.mira-nav a {
  color: var(--mira-dim);
  text-decoration: none;
  font-size: 14px;
  padding-bottom: 2px;
  border-bottom: 1px solid transparent;
}
.mira-nav a:hover {
  color: var(--mira-ink);
}
.mira-nav a[aria-current="page"] {
  color: var(--mira-clay);
  border-bottom-color: var(--mira-clay);
}
.mira-basket-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 1px solid var(--mira-line);
  border-radius: 999px;
  padding: 6px 12px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font: 500 13.5px/1.2 var(--font-sans);
}
.mira-count {
  min-width: 1.4em;
  border-radius: 999px;
  padding: 1px 6px;
  background: var(--mira-clay);
  color: var(--mira-paper);
  font-size: 12px;
  text-align: center;
}
.mira-main {
  max-width: 62rem;
  margin: 0 auto;
  padding: 36px 24px 120px;
}
.mira-display {
  margin: 0;
  max-width: 20ch;
  font: 600 clamp(30px, 4.2vw, 46px) / 1.1 var(--mira-display);
}
.mira-lead {
  margin: 14px 0 0;
  max-width: 38rem;
  color: var(--mira-dim);
  font-size: 16px;
  line-height: 1.6;
}
.mira-body {
  margin: 12px 0 0;
  font-size: 15px;
  line-height: 1.6;
}
.mira-cta {
  display: inline-block;
  margin-top: 22px;
  border: 0;
  border-radius: 999px;
  padding: 11px 20px;
  background: var(--mira-clay);
  color: var(--mira-paper);
  cursor: pointer;
  text-decoration: none;
  font: 600 14px/1.2 var(--font-sans);
}
.mira-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 40px;
  align-items: center;
}
.mira-hero-card {
  border-radius: 18px;
  padding: 20px;
  background: var(--mira-card);
}
.mira-card-kicker {
  margin: 0 0 10px;
  color: var(--mira-clay);
  font: 600 11px/1.4 var(--font-sans);
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.mira-bake {
  margin: 0;
  padding: 0;
  list-style: none;
}
.mira-bake li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 0;
  border-top: 1px solid var(--mira-line);
}
.mira-bake li:first-child {
  border-top: 0;
}
.mira-bake-name {
  flex: 1 1 auto;
  font: 600 16px/1.3 var(--mira-display);
}
.mira-bake-price,
.mira-item-price,
.mira-line-total {
  font-variant-numeric: tabular-nums;
  color: var(--mira-dim);
  font-size: 14px;
}
.mira-add,
.mira-step {
  border: 1px solid var(--mira-clay);
  border-radius: 999px;
  padding: 4px 12px;
  background: transparent;
  color: var(--mira-clay);
  cursor: pointer;
  font: 600 12.5px/1.3 var(--font-sans);
}
.mira-step {
  padding: 3px 9px;
}
.mira-section {
  margin-top: 34px;
}
.mira-h2 {
  margin: 0 0 8px;
  font: 600 22px/1.2 var(--mira-display);
}
.mira-items {
  margin: 0;
  padding: 0;
  list-style: none;
}
.mira-item {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 14px 0;
  border-top: 1px solid var(--mira-line);
}
.mira-item-main {
  flex: 1 1 auto;
  min-width: 0;
}
.mira-item-name {
  margin: 0;
  font-size: 15.5px;
  font-weight: 600;
}
.mira-tag {
  display: inline-block;
  margin-inline-start: 6px;
  border-radius: 999px;
  padding: 0 7px;
  background: var(--mira-card);
  color: var(--mira-dim);
  font: 500 11px/1.7 var(--font-sans);
  vertical-align: 0.1em;
}
.mira-item-line {
  margin: 3px 0 0;
  color: var(--mira-dim);
  font-size: 14px;
  line-height: 1.5;
}
.mira-qty {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}
.mira-qty-n {
  min-width: 1.2em;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.mira-note {
  margin-top: 26px;
  color: var(--mira-dim);
  font-size: 13px;
}
.mira-hours {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 20px;
  margin: 24px 0 8px;
  font-size: 15px;
}
.mira-hours dt {
  color: var(--mira-dim);
}
.mira-hours dd {
  margin: 0;
  font-variant-numeric: tabular-nums;
}

/* The basket: a drawer against the end edge, under the demo bar, full width on a phone. */
.mira-scrim {
  position: fixed;
  inset: 0;
  z-index: 14;
  background: rgb(0 0 0 / 22%);
}
.mira-basket {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 15;
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: min(380px, 100%);
  padding: 64px 20px 24px;
  overflow-y: auto;
  background: var(--mira-paper);
  color: var(--mira-ink);
  box-shadow: -12px 0 40px rgb(0 0 0 / 18%);
}
.mira-basket-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.mira-close {
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
  font-size: 24px;
  line-height: 1;
}
.mira-lines {
  margin: 0;
  padding: 0;
  list-style: none;
}
.mira-lines li {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 0;
  border-top: 1px solid var(--mira-line);
}
.mira-line-name {
  flex: 1 1 auto;
  font-size: 14.5px;
}
.mira-total {
  display: flex;
  justify-content: space-between;
  margin: 4px 0 0;
  padding-top: 10px;
  border-top: 1px solid var(--mira-line);
  font-size: 15px;
}
.mira-send {
  align-self: stretch;
  margin-top: 4px;
  text-align: center;
}
.mira-sent {
  margin: 0;
  border-radius: 12px;
  padding: 12px;
  background: var(--mira-card);
  font-size: 14px;
  line-height: 1.55;
}
.mira-demo-note {
  margin: 8px 0 0;
  border: 1px dashed var(--mira-line);
  border-radius: 12px;
  padding: 10px 12px;
  color: var(--mira-dim);
  font-size: 13px;
  line-height: 1.55;
}
.mira :focus-visible {
  outline: 2px solid var(--mira-clay);
  outline-offset: 2px;
  border-radius: 6px;
}
@media (max-width: 640px) {
  .mira-hero {
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
  }
  .mira-head {
    padding: 16px 16px 12px;
  }
  .mira-main {
    padding: 26px 16px 110px;
  }
  .mira-nav {
    order: 3;
    width: 100%;
    margin-inline-start: 0;
  }
  .mira-basket-btn {
    margin-inline-start: auto;
  }
  .mira-item {
    flex-wrap: wrap;
    gap: 8px 12px;
  }
  .mira-item-main {
    flex-basis: 100%;
  }
  .mira-qty {
    margin-inline-start: auto;
  }
}
</style>
