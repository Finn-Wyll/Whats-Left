// Interruptible springs, parameterised the way Apple does it:
// damping ratio (1 = no overshoot) and response (seconds to reach the target).
// A SpringValue always continues from its live value and velocity, so it can
// be retargeted or grabbed mid-flight without a jump.

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

export class SpringValue {
  constructor(value, onUpdate) {
    this.value = value;
    this.velocity = 0;
    this.target = value;
    this.onUpdate = onUpdate;
    this.frame = 0;
  }

  to(target, { damping = 1, response = 0.4, velocity, precision = 0.01, onRest } = {}) {
    this.target = target;
    if (velocity !== undefined) this.velocity = velocity;
    if (reduceMotion.matches) return this.jump(target, onRest);
    const k = (2 * Math.PI / response) ** 2;
    const c = (4 * Math.PI * damping) / response;
    let last = performance.now();
    cancelAnimationFrame(this.frame);
    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 1 / 30);
      last = now;
      // Sub-step for stability with stiff springs.
      for (let i = 0; i < 4; i++) {
        const a = -k * (this.value - this.target) - c * this.velocity;
        this.velocity += a * (dt / 4);
        this.value += this.velocity * (dt / 4);
      }
      if (Math.abs(this.value - this.target) < precision && Math.abs(this.velocity) < precision * 10) {
        this.value = this.target;
        this.velocity = 0;
        this.onUpdate(this.value);
        onRest?.();
        return;
      }
      this.onUpdate(this.value);
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
    return this;
  }

  jump(value, onRest) {
    cancelAnimationFrame(this.frame);
    this.value = this.target = value;
    this.velocity = 0;
    this.onUpdate(value);
    onRest?.();
    return this;
  }

  stop() {
    cancelAnimationFrame(this.frame);
  }
}

// Where a flick would come to rest (Apple's scroll-deceleration projection).
export function project(velocity, rate = 0.998) {
  return ((velocity / 1000) * rate) / (1 - rate);
}

// Progressive resistance past a boundary.
export function rubberband(overshoot, dimension, c = 0.55) {
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot));
}

// Enter: slide + fade from a direction, on a critically damped spring.
export function enter(el, { x = 0, y = 12, response = 0.45, delay = 0 } = {}) {
  if (reduceMotion.matches) {
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
    return;
  }
  el.style.opacity = '0';
  el.style.transform = `translate(${x}px, ${y}px)`;
  setTimeout(() => {
    const s = new SpringValue(1, (p) => {
      el.style.opacity = String(Math.max(0, Math.min(1, 1 - p)));
      el.style.transform = p < 0.001 ? '' : `translate(${x * p}px, ${y * p}px)`;
    });
    s.to(0, { response, precision: 0.001 });
  }, delay);
}

export { reduceMotion };
