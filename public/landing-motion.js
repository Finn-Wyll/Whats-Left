// Landing page motion, built on anime.js. Loaded only when the person has not
// asked for reduced motion. Every animation here explains something: the
// headline arrives, cards are dealt, the name filter is shown working, and the
// round's timeline is drawn as you read down it.
import { animate, stagger, spring, onScroll, utils } from '/vendor/anime/anime.esm.min.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];

// Critically damped by default (no overshoot), like a UI spring with damping 1.
// A spring binds to the one animation it eases, so each call makes a new one.
const settle = () => spring({ bounce: 0, duration: 700 });
const rise = () => spring({ bounce: 0, duration: 900 });
// Once settled, drop the inline transform and opacity: leftovers would override
// :active press feedback. (utils.cleanInlineStyles would restore the hidden
// starting state set with utils.set, so clear the properties directly.)
const clean = (self) => {
  for (const el of self.targets) {
    el.style.removeProperty('transform');
    el.style.removeProperty('opacity');
  }
};

// Wraps each word in a clipping mask so it can rise into place.
function splitWords(el) {
  if (!el.dataset.split) {
    el.dataset.split = '1';
    const walk = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === Node.TEXT_NODE) {
          const frag = document.createDocumentFragment();
          for (const part of child.textContent.split(/(\s+)/)) {
            if (!part) continue;
            if (/^\s+$/.test(part)) {
              frag.append(part);
              continue;
            }
            const mask = document.createElement('span');
            mask.className = 'wm';
            const word = document.createElement('span');
            word.className = 'wi';
            word.textContent = part;
            mask.append(word);
            frag.append(mask);
          }
          child.replaceWith(frag);
        } else if (child.nodeType === Node.ELEMENT_NODE && child.tagName !== 'BR') {
          walk(child);
        }
      }
    };
    walk(el);
  }
  return $$('.wi', el);
}

function riseWords(el, start = 0) {
  const words = splitWords(el);
  utils.set(words, { y: '110%' });
  return animate(words, { y: '0%', delay: stagger(65, { start }), ease: rise(), onComplete: clean });
}

function fadeUp(targets, start = 0, step = 60) {
  const els = (Array.isArray(targets) ? targets : $$(targets)).filter((el) => el && !el.hidden);
  if (!els.length) return;
  // CSS transitions (buttons have them) would smear every frame; pause them.
  for (const el of els) el.style.transition = 'none';
  utils.set(els, { opacity: 0, y: 18 });
  animate(els, {
    opacity: 1,
    y: 0,
    delay: stagger(step, { start }),
    ease: settle(),
    onComplete: (self) => {
      clean(self);
      for (const el of els) el.style.transition = '';
    },
  });
}

// First view of the landing page: headline, copy, buttons, then the deck is dealt.
export function intro({ dealDeck }) {
  riseWords($('.hero .display'), 80);
  fadeUp(['.hero .lede'].map((s) => $(s)), 380);
  fadeUp($$('.hero-actions > .btn'), 480, 70);
  dealDeck(260);
  fadeUp([$('.deck-next')], 950);
}

// Runs once per element, the first time it is mostly on screen.
function whenSeen(el, run, threshold = 0.35) {
  if (!el) return;
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      run();
    },
    { threshold, rootMargin: '0px 0px -8% 0px' },
  );
  io.observe(el);
}

// Hide below-the-fold pieces now, so they can arrive when scrolled to.
function belowFold(el) {
  return el && el.getBoundingClientRect().top > innerHeight * 0.92;
}

export function scroll({ typeDemo, countPeople }) {
  // Name filter: the heading rises, the card lifts in, then the message types itself.
  const filter = $('.filter');
  const ftitle = $('.filter .title');
  const card = $('.filter-demo');
  if (belowFold(filter)) {
    utils.set(splitWords(ftitle), { y: '110%' });
    utils.set([$('.filter .body'), card], { opacity: 0, y: 24 });
  }
  whenSeen(filter, () => {
    animate($$('.wi', ftitle), { y: '0%', delay: stagger(65), ease: rise(), onComplete: clean });
    animate($('.filter .body'), { opacity: 1, y: 0, delay: 260, ease: settle(), onComplete: clean });
    animate(card, { opacity: 1, y: 0, delay: 120, ease: settle(), onComplete: clean });
    setTimeout(typeDemo, 650);
  }, 0.3);

  // Round: heading and steps arrive in order; the line is drawn as you scroll.
  const round = $('.round');
  const rtitle = $('.round .title');
  const steps = $$('.timeline li');
  if (belowFold(round)) {
    utils.set(splitWords(rtitle), { y: '110%' });
    utils.set([$('.round > .body'), ...steps], { opacity: 0, y: 20 });
  }
  whenSeen(round, () => {
    animate($$('.wi', rtitle), { y: '0%', delay: stagger(65), ease: rise(), onComplete: clean });
    animate($('.round > .body'), { opacity: 1, y: 0, delay: 200, ease: settle(), onComplete: clean });
  }, 0.15);
  whenSeen($('.timeline'), () => {
    animate(steps, { opacity: 1, y: 0, delay: stagger(110), ease: settle(), onComplete: clean });
  }, 0.2);

  const line = $('.timeline');
  if (line) {
    utils.set(line, { '--draw': 0 });
    animate(line, {
      '--draw': [0, 1],
      ease: 'linear',
      autoplay: onScroll({ target: line, enter: 'bottom top', leave: 'bottom bottom', sync: 0.3 }),
    });
  }

  whenSeen($('#round-live'), countPeople, 0.6);
}

// A name turning into a black bar: the bar grows from the left over the word.
export function growBar(bar) {
  animate(bar, { scaleX: [0, 1], ease: spring({ bounce: 0, duration: 450 }), onComplete: clean });
}

export function count(el, to) {
  const n = { v: 0 };
  const region = el.closest('[aria-live]');
  region?.setAttribute('aria-busy', 'true');
  animate(n, {
    onComplete: () => region?.removeAttribute('aria-busy'),
    v: to,
    duration: 1100,
    ease: 'outExpo',
    modifier: utils.round(0),
    onUpdate: () => (el.textContent = String(n.v)),
  });
}
