import { useEffect, useRef } from 'react';

interface TetSceneCanvasProps {
  layer: 'back' | 'front';
  active: boolean;
  burstTrigger?: { x: number; y: number; seq: number } | null;
}

type ShellKind = 'willow' | 'chrysanthemum' | 'dahlia' | 'crackle';
type PaletteKey = 'gold' | 'champagne' | 'peach' | 'ruby';

interface ColorStop {
  core: string;
  mid: string;
  ember: string;
  glow: string;
}

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  wobblePhase: number;
  palette: PaletteKey;
  shell: ShellKind;
  trail: Array<{ x: number; y: number }>;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  depth: number;
  palette: ColorStop;
  drag: number;
  gravity: number;
  strobe: boolean;
  strobePhase: number;
  crackleAtEnd: boolean;
  trailMax: number;
  history: Array<{ x: number; y: number }>;
}

interface EmberDust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

interface FlashBloom {
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  glow: string;
}

interface Star {
  x: number;
  y: number;
  size: number;
  phase: number;
  speed: number;
}

interface SkyLantern {
  x: number;
  y: number;
  vy: number;
  size: number;
  phase: number;
  alpha: number;
}

interface FloatingPetal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  angle: number;
  spin: number;
  flip: number;
  flipSpeed: number;
  kind: 'dao' | 'mai';
  alpha: number;
}

const PALETTES: Record<PaletteKey, ColorStop> = {
  gold: {
    core: '#fffef4',
    mid: '#ffd96b',
    ember: '#e86f1c',
    glow: '255, 212, 112',
  },
  champagne: {
    core: '#ffffff',
    mid: '#ffe9b0',
    ember: '#d98c36',
    glow: '255, 228, 165',
  },
  peach: {
    core: '#fff7fb',
    mid: '#ffa8cf',
    ember: '#e8437f',
    glow: '255, 162, 204',
  },
  ruby: {
    core: '#fff9e6',
    mid: '#ffcf5c',
    ember: '#ff5247',
    glow: '255, 178, 108',
  },
};

const SHELL_SEQUENCE: ShellKind[] = ['willow', 'chrysanthemum', 'dahlia', 'crackle', 'willow'];
const PALETTE_SEQUENCE: PaletteKey[] = ['gold', 'champagne', 'peach', 'ruby', 'gold'];

export function TetSceneCanvas({ layer, active, burstTrigger }: TetSceneCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const spawnRef = useRef<((nx: number, ny: number) => void) | null>(null);

  useEffect(() => {
    if (!burstTrigger || !active) return;
    spawnRef.current?.(burstTrigger.x, burstTrigger.y);
  }, [burstTrigger, active]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      return;
    }
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(canvas);

    const rockets: Rocket[] = [];
    const sparks: Spark[] = [];
    const embers: EmberDust[] = [];
    const flashes: FlashBloom[] = [];
    let shellIndex = 0;

    const stars: Star[] = layer === 'back'
      ? Array.from({ length: 22 }, () => ({
          x: Math.random(),
          y: 0.04 + Math.random() * 0.48,
          size: 0.7 + Math.random() * 1.15,
          phase: Math.random() * Math.PI * 2,
          speed: 1.2 + Math.random() * 2.0,
        }))
      : [];

    const skyLanterns: SkyLantern[] = layer === 'back'
      ? Array.from({ length: 4 }, (_, i) => ({
          x: ((i + 0.5) / 4) * (width || 400) + (Math.random() - 0.5) * 40,
          y: Math.random() * (height || 500),
          vy: 6.5 + Math.random() * 5,
          size: 4.5 + Math.random() * 3,
          phase: Math.random() * Math.PI * 2,
          alpha: 0.2 + Math.random() * 0.22,
        }))
      : [];

    const petals: FloatingPetal[] = layer === 'front'
      ? Array.from({ length: 13 }, (_, i) => ({
          x: Math.random() * (width || 440),
          y: Math.random() * (height || 560),
          vx: (Math.random() - 0.3) * 15,
          vy: 14 + Math.random() * 15,
          size: 4.2 + Math.random() * 3.8,
          angle: Math.random() * Math.PI * 2,
          spin: (Math.random() - 0.5) * 1.6,
          flip: Math.random() * Math.PI * 2,
          flipSpeed: 1.4 + Math.random() * 1.9,
          kind: i % 2 === 0 ? 'dao' : 'mai',
          alpha: 0.65 + Math.random() * 0.26,
        }))
      : [];

    /**
     * Generates a physically plausible 3D-projected aerial firework shell detonation.
     * Sampling on a 3D sphere eliminates the artificial "flat 2D wheel" appearance.
     */
    const detonateShell = (bx: number, by: number, shell: ShellKind, paletteKey: PaletteKey, power = 1) => {
      const palette = PALETTES[paletteKey];
      const scale = Math.max(0.82, Math.min(1.28, Math.min(width, height) / 390)) * power;

      // Intense incandescent flash + wide atmospheric crimson-gold halo
      flashes.push({
        x: bx,
        y: by,
        radius: Math.max(width, height) * 0.3 * power,
        life: 0,
        maxLife: 0.55,
        glow: palette.glow,
      });

      const isWillow = shell === 'willow';
      const isDahlia = shell === 'dahlia';
      const isCrackle = shell === 'crackle';
      const count = isDahlia ? 32 : isWillow ? 52 : 64;
      const baseSpeed = (isDahlia ? 155 : isWillow ? 128 : 138) * scale;

      // Fibonacci-jittered 3D sphere directions for authentic depth clustering
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < count; i++) {
        const yUnit = 1 - (i / Math.max(1, count - 1)) * 2;
        const radiusAtY = Math.sqrt(Math.max(0, 1 - yUnit * yUnit));
        const theta = goldenAngle * i + (Math.random() - 0.5) * 0.28;

        const dx = Math.cos(theta) * radiusAtY;
        const dy = yUnit + (Math.random() - 0.5) * 0.08;
        const dz = Math.sin(theta) * radiusAtY; // -1 (back) .. +1 (front)

        const speedJitter = 0.84 + Math.random() * 0.28;
        const speed = baseSpeed * speedJitter;
        const depthScale = 0.72 + (dz + 1) * 0.22; // 0.72 .. 1.16

        sparks.push({
          x: bx,
          y: by,
          vx: dx * speed,
          vy: dy * speed,
          life: 0,
          maxLife: (isWillow ? 1.85 : isDahlia ? 1.35 : 1.5) + Math.random() * 0.45,
          size: (isDahlia ? 2.2 : isWillow ? 1.45 : 1.6) * scale * depthScale,
          depth: depthScale,
          palette,
          drag: isWillow ? 0.946 : isDahlia ? 0.958 : 0.948,
          gravity: (isWillow ? 64 : 44) * scale,
          strobe: isWillow || isCrackle,
          strobePhase: Math.random() * Math.PI * 2,
          crackleAtEnd: isCrackle && i % 2 === 0,
          trailMax: isWillow ? 16 : isDahlia ? 13 : 10,
          history: [{ x: bx, y: by }],
        });
      }

      // Inner contrasting pistil ring for chrysanthemum & willow shells
      if (shell === 'chrysanthemum' || shell === 'willow') {
        const innerPalette = paletteKey === 'peach' ? PALETTES.champagne : PALETTES.gold;
        const innerCount = 24;
        for (let i = 0; i < innerCount; i++) {
          const yUnit = 1 - (i / (innerCount - 1)) * 2;
          const rAtY = Math.sqrt(Math.max(0, 1 - yUnit * yUnit));
          const theta = goldenAngle * i + 0.5;
          const speed = baseSpeed * (0.42 + Math.random() * 0.14);
          sparks.push({
            x: bx,
            y: by,
            vx: Math.cos(theta) * rAtY * speed,
            vy: yUnit * speed,
            life: 0,
            maxLife: 0.9 + Math.random() * 0.25,
            size: 1.25 * scale,
            depth: 0.95,
            palette: innerPalette,
            drag: 0.935,
            gravity: 34 * scale,
            strobe: true,
            strobePhase: i * 0.8,
            crackleAtEnd: false,
            trailMax: 8,
            history: [{ x: bx, y: by }],
          });
        }
      }
    };

    const launchRocket = () => {
      if (!width || !height) return;
      const shell = SHELL_SEQUENCE[shellIndex % SHELL_SEQUENCE.length];
      const palette = PALETTE_SEQUENCE[shellIndex % PALETTE_SEQUENCE.length];
      shellIndex += 1;

      // Favor upper-left, upper-right, and upper-center skies around 2027 & mascot
      const lanes = [0.18, 0.82, 0.34, 0.68, 0.24, 0.76];
      const laneX = lanes[shellIndex % lanes.length];
      const startX = width * Math.max(0.12, Math.min(0.88, laneX + (Math.random() - 0.5) * 0.12));

      rockets.push({
        x: startX,
        y: height * 0.88,
        vx: (Math.random() - 0.5) * 20,
        vy: -(height * (0.68 + Math.random() * 0.18)),
        targetY: height * (0.11 + Math.random() * 0.24),
        wobblePhase: Math.random() * Math.PI * 2,
        palette,
        shell,
        trail: [],
      });
    };

    spawnRef.current = (nx: number, ny: number) => {
      if (!width || !height) return;
      const px = nx * width;
      const py = ny * height;
      if (layer === 'back') {
        const shell = SHELL_SEQUENCE[shellIndex % SHELL_SEQUENCE.length];
        const palette = PALETTE_SEQUENCE[shellIndex % PALETTE_SEQUENCE.length];
        shellIndex += 1;
        detonateShell(px, py, shell, palette, 1.05);
      } else {
        for (let i = 0; i < 6; i++) {
          const angle = Math.random() * Math.PI * 2;
          petals.push({
            x: px,
            y: py,
            vx: Math.cos(angle) * (24 + Math.random() * 32),
            vy: Math.sin(angle) * (18 + Math.random() * 22) - 10,
            size: 4.5 + Math.random() * 3.8,
            angle: Math.random() * Math.PI * 2,
            spin: (Math.random() - 0.5) * 3.6,
            flip: Math.random() * Math.PI * 2,
            flipSpeed: 2.6 + Math.random() * 2,
            kind: i % 2 === 0 ? 'dao' : 'mai',
            alpha: 0.92,
          });
        }
        if (petals.length > 30) {
          petals.splice(0, petals.length - 30);
        }
      }
    };

    // Seed two stately realistic bursts in the upper sky right away
    if (layer === 'back' && width && height) {
      detonateShell(width * 0.23, height * 0.17, 'willow', 'gold', 0.96);
      detonateShell(width * 0.78, height * 0.21, 'chrysanthemum', 'peach', 0.92);
    }

    let rafId = 0;
    let lastTime = performance.now();
    let nextLaunch = 0.85;
    let elapsed = 0;

    const drawFrame = (dt: number) => {
      if (!ctx || !width || !height) return;
      ctx.clearRect(0, 0, width, height);
      elapsed += dt;

      if (layer === 'back') {
        // 0. Subtle twinkling night stars
        for (const st of stars) {
          const twinkle = 0.18 + 0.54 * (0.5 + 0.5 * Math.sin(elapsed * st.speed + st.phase));
          ctx.fillStyle = `rgba(255, 242, 200, ${twinkle.toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(st.x * width, st.y * height, st.size, 0, Math.PI * 2);
          ctx.fill();
        }

        // 1. Distant rising warm sky lanterns
        for (const lantern of skyLanterns) {
          lantern.y -= lantern.vy * dt;
          const swayX = Math.sin(elapsed * 0.8 + lantern.phase) * 8;
          if (lantern.y < -24) {
            lantern.y = height + 20;
            lantern.x = Math.random() * width;
          }
          const lx = lantern.x + swayX;
          const ly = lantern.y;
          const glow = ctx.createRadialGradient(lx, ly, 0, lx, ly, lantern.size * 2.6);
          glow.addColorStop(0, `rgba(255, 224, 130, ${lantern.alpha})`);
          glow.addColorStop(0.5, `rgba(255, 138, 56, ${lantern.alpha * 0.42})`);
          glow.addColorStop(1, 'rgba(255, 120, 40, 0)');
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(lx, ly, lantern.size * 2.6, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgba(255, 232, 158, ${lantern.alpha * 1.35})`;
          ctx.beginPath();
          ctx.roundRect(lx - lantern.size * 0.38, ly - lantern.size * 0.52, lantern.size * 0.76, lantern.size * 1.05, 2);
          ctx.fill();
        }

        // 2. Periodic realistic shell launches
        nextLaunch -= dt;
        if (nextLaunch <= 0) {
          launchRocket();
          nextLaunch = 1.55 + Math.random() * 1.25;
        }

        // 3. Atmospheric detonation sky illumination + hot core flash
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = flashes.length - 1; i >= 0; i--) {
          const flash = flashes[i];
          flash.life += dt;
          if (flash.life >= flash.maxLife) {
            flashes.splice(i, 1);
            continue;
          }
          const p = flash.life / flash.maxLife;
          const fade = Math.pow(1 - p, 2.2);

          // Wide atmospheric light scatter
          const halo = ctx.createRadialGradient(flash.x, flash.y, 0, flash.x, flash.y, flash.radius * (0.75 + p * 0.4));
          halo.addColorStop(0, `rgba(${flash.glow}, ${(fade * 0.38).toFixed(3)})`);
          halo.addColorStop(0.45, `rgba(${flash.glow}, ${(fade * 0.14).toFixed(3)})`);
          halo.addColorStop(1, `rgba(${flash.glow}, 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(flash.x, flash.y, flash.radius * (0.75 + p * 0.4), 0, Math.PI * 2);
          ctx.fill();

          // Brief white-hot detonation core flash
          if (p < 0.32) {
            const coreAlpha = (1 - p / 0.32) * 0.82;
            const coreR = 14 + p * 28;
            const coreG = ctx.createRadialGradient(flash.x, flash.y, 0, flash.x, flash.y, coreR);
            coreG.addColorStop(0, `rgba(255, 254, 245, ${coreAlpha.toFixed(3)})`);
            coreG.addColorStop(1, 'rgba(255, 224, 150, 0)');
            ctx.fillStyle = coreG;
            ctx.beginPath();
            ctx.arc(flash.x, flash.y, coreR, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // 4. Rising shells with gentle wobble & shedding fuse embers
        ctx.lineCap = 'round';
        for (let i = rockets.length - 1; i >= 0; i--) {
          const r = rockets[i];
          r.trail.push({ x: r.x, y: r.y });
          if (r.trail.length > 11) r.trail.shift();

          const wobble = Math.sin(elapsed * 16 + r.wobblePhase) * 18;
          r.x += (r.vx + wobble) * dt;
          r.y += r.vy * dt;
          r.vy += 155 * dt;

          // Shed tiny fuse sparks behind ascending rocket
          if (Math.random() < 0.65) {
            embers.push({
              x: r.x + (Math.random() - 0.5) * 2,
              y: r.y + 2,
              vx: (Math.random() - 0.5) * 16,
              vy: 14 + Math.random() * 24,
              life: 0,
              maxLife: 0.25 + Math.random() * 0.22,
              size: 0.9 + Math.random() * 0.7,
              color: '#ffdf8c',
            });
          }

          if (r.trail.length > 1) {
            const head = r.trail[r.trail.length - 1];
            const tail = r.trail[0];
            const rg = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
            rg.addColorStop(0, 'rgba(255, 190, 96, 0)');
            rg.addColorStop(1, 'rgba(255, 246, 210, 0.88)');
            ctx.strokeStyle = rg;
            ctx.lineWidth = 1.9;
            ctx.beginPath();
            ctx.moveTo(r.trail[0].x, r.trail[0].y);
            for (let t = 1; t < r.trail.length; t++) {
              ctx.lineTo(r.trail[t].x, r.trail[t].y);
            }
            ctx.stroke();

            ctx.fillStyle = '#fffef2';
            ctx.beginPath();
            ctx.arc(head.x, head.y, 1.8, 0, Math.PI * 2);
            ctx.fill();
          }

          if (r.y <= r.targetY || r.vy >= -28) {
            detonateShell(r.x, r.y, r.shell, r.palette, 0.95 + Math.random() * 0.16);
            rockets.splice(i, 1);
          }
        }

        // 5. Realistic glowing multi-segment firework trails with thermal color cooling
        for (let i = sparks.length - 1; i >= 0; i--) {
          const s = sparks[i];
          s.life += dt;
          if (s.life >= s.maxLife) {
            // Crackle micro-pops at end of life
            if (s.crackleAtEnd) {
              for (let c = 0; c < 4; c++) {
                const a = Math.random() * Math.PI * 2;
                const sp = 16 + Math.random() * 26;
                embers.push({
                  x: s.x,
                  y: s.y,
                  vx: Math.cos(a) * sp,
                  vy: Math.sin(a) * sp,
                  life: 0,
                  maxLife: 0.22 + Math.random() * 0.18,
                  size: 1.1 + Math.random() * 0.7,
                  color: '#fff9de',
                });
              }
            }
            sparks.splice(i, 1);
            continue;
          }

          const dragPow = Math.pow(s.drag, dt * 60);
          s.vx *= dragPow;
          s.vy = s.vy * dragPow + s.gravity * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.history.push({ x: s.x, y: s.y });
          if (s.history.length > s.trailMax) s.history.shift();

          const p = s.life / s.maxLife;
          // Realistic thermal brightness + subtle glitter strobe near tail
          const strobeFactor = s.strobe && p > 0.55
            ? 0.35 + 0.65 * Math.pow(0.5 + 0.5 * Math.sin(elapsed * 34 + s.strobePhase), 2)
            : 0.84 + 0.16 * Math.sin(elapsed * 20 + s.strobePhase);
          const alpha = Math.max(0, Math.pow(1 - p, 1.45) * strobeFactor * Math.min(1, s.depth));

          // Cooling color progression: white-hot core -> rich mid tone -> warm ember
          const tipColor = p < 0.22 ? s.palette.core : p < 0.7 ? s.palette.mid : s.palette.ember;

          if (s.history.length > 1) {
            const head = s.history[s.history.length - 1];
            const tail = s.history[0];

            // Outer soft glowing trail halo
            const outerGrad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
            outerGrad.addColorStop(0, `rgba(${s.palette.glow}, 0)`);
            outerGrad.addColorStop(0.55, `rgba(${s.palette.glow}, ${(alpha * 0.26).toFixed(3)})`);
            outerGrad.addColorStop(1, `rgba(${s.palette.glow}, ${(alpha * 0.62).toFixed(3)})`);

            ctx.strokeStyle = outerGrad;
            ctx.lineWidth = Math.max(1.8, s.size * 2.5 * (1 - p * 0.45));
            ctx.beginPath();
            ctx.moveTo(s.history[0].x, s.history[0].y);
            for (let k = 1; k < s.history.length; k++) {
              ctx.lineTo(s.history[k].x, s.history[k].y);
            }
            ctx.stroke();

            // Crisp luminous inner filament streak
            const innerGrad = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y);
            innerGrad.addColorStop(0, 'rgba(255, 240, 190, 0)');
            innerGrad.addColorStop(0.4, s.palette.ember);
            innerGrad.addColorStop(1, tipColor);

            ctx.globalAlpha = Math.min(1, alpha * 0.95);
            ctx.strokeStyle = innerGrad;
            ctx.lineWidth = Math.max(0.75, s.size * (1 - p * 0.5));
            ctx.beginPath();
            ctx.moveTo(s.history[0].x, s.history[0].y);
            for (let k = 1; k < s.history.length; k++) {
              ctx.lineTo(s.history[k].x, s.history[k].y);
            }
            ctx.stroke();
          }

          // Incandescent star head
          ctx.globalAlpha = Math.min(1, alpha);
          ctx.fillStyle = p < 0.65 ? '#fffef6' : tipColor;
          ctx.beginPath();
          ctx.arc(s.x, s.y, Math.max(0.65, s.size * 0.78 * (1 - p * 0.4)), 0, Math.PI * 2);
          ctx.fill();
        }

        // 6. Fuse sparks & crackle micro-embers
        for (let i = embers.length - 1; i >= 0; i--) {
          const e = embers[i];
          e.life += dt;
          if (e.life >= e.maxLife) {
            embers.splice(i, 1);
            continue;
          }
          e.x += e.vx * dt;
          e.y += e.vy * dt;
          e.vy += 45 * dt;
          const a = Math.max(0, 1 - e.life / e.maxLife);
          ctx.globalAlpha = a * 0.9;
          ctx.fillStyle = e.color;
          ctx.beginPath();
          ctx.arc(e.x, e.y, e.size * (1 - (e.life / e.maxLife) * 0.5), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else {
        // Front layer: 3D-tumbling vibrant hoa đào & hoa mai petals
        const wind = Math.sin(elapsed * 0.55) * 13;
        for (const p of petals) {
          p.x += (p.vx + wind) * dt;
          p.y += p.vy * dt;
          p.vx *= Math.pow(0.985, dt * 60);
          p.vy = Math.min(32, p.vy + 6 * dt);
          p.angle += p.spin * dt;
          p.flip += p.flipSpeed * dt;

          if (p.y > height + 18) {
            p.y = -14;
            p.x = Math.random() * width;
            p.vy = 14 + Math.random() * 15;
            p.vx = (Math.random() - 0.3) * 14;
          }
          if (p.x > width + 20) p.x = -16;
          if (p.x < -20) p.x = width + 16;

          const scaleY = 0.35 + 0.65 * Math.abs(Math.cos(p.flip));
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.angle);
          ctx.scale(1, scaleY);
          ctx.globalAlpha = p.alpha;

          const grad = ctx.createRadialGradient(-p.size * 0.25, -p.size * 0.2, 0, 0, 0, p.size * 1.15);
          if (p.kind === 'dao') {
            grad.addColorStop(0, '#fff5f9');
            grad.addColorStop(0.55, '#ffa6c9');
            grad.addColorStop(1, '#f05690');
          } else {
            grad.addColorStop(0, '#fffde3');
            grad.addColorStop(0.55, '#ffe64d');
            grad.addColorStop(1, '#f7a800');
          }
          ctx.fillStyle = grad;

          ctx.beginPath();
          ctx.moveTo(0, -p.size);
          ctx.bezierCurveTo(p.size * 0.95, -p.size * 0.7, p.size * 0.9, p.size * 0.65, 0, p.size);
          ctx.bezierCurveTo(-p.size * 0.9, p.size * 0.65, -p.size * 0.95, -p.size * 0.7, 0, -p.size);
          ctx.fill();
          ctx.restore();
        }
      }
    };

    if (!active) {
      // Pre-step a graceful bloom for reduced-motion users
      for (let i = 0; i < 18; i++) {
        drawFrame(0.025);
      }
      return () => {
        ro?.disconnect();
      };
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      drawFrame(dt);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      spawnRef.current = null;
    };
  }, [layer, active]);

  return <canvas ref={canvasRef} className={`tet-scene-canvas tet-scene-canvas--${layer}`} aria-hidden="true" />;
}
