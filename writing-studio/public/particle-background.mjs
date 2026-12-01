export const particleCount = width => width < 720 ? 800 : 2200;

export function mountParticleBackground(win = window, doc = document) {
  const canvas = doc.getElementById('particleCanvas');
  const button = doc.getElementById('particleMotion');
  const ctx = canvas?.getContext('2d', { alpha: true });
  if (!ctx) { if (button) button.hidden = true; return; }
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  let width, height, points = [], frame = 0, time = 0, last = 0, spread = 0;
  let paused = reduced.matches, down = false;
  const mouse = { x: -1000, y: -1000 };
  function resize() {
    width = win.innerWidth; height = win.innerHeight;
    const dpr = Math.min(win.devicePixelRatio || 1, 2);
    canvas.width = width * dpr; canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    points = Array.from({ length: particleCount(width) }, (_, i) => ({
      angle: i * 2.399963, radius: Math.sqrt((i + .5) / particleCount(width)), depth: Math.sin(i * 12.9898), bright: i % 7 === 0
    }));
    draw();
  }
  function draw() {
    ctx.clearRect(0, 0, width, height);
    const scale = Math.min(width * .48, 490);
    const cx = width < 720 ? width * .77 : width * .74;
    const cy = Math.min(height * .34, 285);
    for (const p of points) {
      const angle = p.angle + time * .085 + p.radius * 3.8;
      const radius = p.radius * scale * (1 + spread * .65);
      let x = cx + Math.cos(angle) * radius;
      let y = cy + Math.sin(angle) * radius * .43 + p.depth * (24 + spread * 85);
      const dx = x - mouse.x, dy = y - mouse.y, distance = Math.hypot(dx, dy);
      if (!paused && distance < 130 && distance > .1) {
        const force = (1 - distance / 130) ** 2 * 35;
        x += dx / distance * force; y += dy / distance * force;
      }
      const shimmer = .7 + Math.sin(time * .8 + p.angle) * .3;
      ctx.fillStyle = p.bright ? `rgba(177,243,255,${.65 * shimmer})` : `rgba(54,175,227,${(.18 + p.radius * .3) * shimmer})`;
      ctx.beginPath(); ctx.arc(x, y, p.bright ? 1.65 : .85, 0, Math.PI * 2); ctx.fill();
    }
  }
  function animate(now) {
    frame = 0;
    if (paused || doc.hidden) return;
    if (now - last >= 32) {
      time += Math.min((now - last) / 1000, .05); last = now;
      spread += ((down ? 1 : 0) - spread) * .09;
      draw();
    }
    frame = win.requestAnimationFrame(animate);
  }
  function sync() {
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0; down = false; last = 0;
    const stopped = paused;
    if (button) {
      button.textContent = stopped ? '粒子 · 静态' : '粒子 · 动态';
      button.setAttribute('aria-pressed', String(!stopped));
      button.setAttribute('aria-label', stopped ? '开启粒子动画' : '暂停粒子动画');
    }
    if (stopped) { spread = 0; draw(); }
    if (!stopped && !doc.hidden) frame = win.requestAnimationFrame(animate);
  }
  win.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    mouse.x = event.clientX; mouse.y = event.clientY;
  }, { passive: true });
  win.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch' || event.button !== 0) return;
    if (event.target?.closest('button,a,input,textarea,select,label,[role="button"],[contenteditable]')) return;
    down = true;
  }, { passive: true });
  const release = () => { down = false; };
  win.addEventListener('pointerup', release, { passive: true });
  win.addEventListener('pointercancel', release, { passive: true });
  win.addEventListener('blur', () => { release(); mouse.x = -1000; mouse.y = -1000; });
  win.addEventListener('resize', resize, { passive: true });
  doc.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', () => { paused = reduced.matches; sync(); });
  button?.addEventListener('click', () => { paused = !paused; sync(); });
  resize(); sync();
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') mountParticleBackground();
