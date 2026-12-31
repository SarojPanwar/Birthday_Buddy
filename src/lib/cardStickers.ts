import { clamp, mixHex, STICKER_MAP } from '../shared/cardScene.ts';

/**
 * Renders any Birthday Buddy sticker as crisp, vibrant vector artwork onto a 2D canvas
 * inside a local box centered at (0, 0) with size (width, height).
 * Identical across iOS, Android, macOS, and Windows — zero emoji font inconsistency.
 */
export function drawVectorSticker(
  ctx: CanvasRenderingContext2D,
  stickerId: string,
  width: number,
  height: number,
  tint?: string | null,
): void {
  const meta = STICKER_MAP[stickerId];
  const primary = tint || meta?.defaultTint || '#e11d48';
  const size = Math.min(width, height);
  const s = size / 120; // Normalized 120x120 drawing space

  ctx.save();
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  switch (stickerId) {
    case 'balloon-ruby':
    case 'balloon-gold':
    case 'balloon-sky':
      drawSingleBalloon(ctx, primary);
      break;
    case 'balloon-bouquet':
      drawBalloonBouquet(ctx, primary);
      break;
    case 'cake-tier':
      drawBirthdayCake(ctx, primary);
      break;
    case 'cupcake':
      drawCupcake(ctx, primary);
      break;
    case 'heart-gloss':
      drawGlossHeart(ctx, primary, 0, -2, 1.0);
      break;
    case 'hearts-pair':
      drawGlossHeart(ctx, mixHex(primary, '#fb7185', 0.35), -20, 10, 0.56);
      ctx.save();
      ctx.translate(16, -12);
      ctx.rotate(0.22);
      drawGlossHeart(ctx, primary, 0, 0, 0.68);
      ctx.restore();
      break;
    case 'star-gold':
      drawStarShape(ctx, 0, 0, 5, 48, 22, primary);
      break;
    case 'sparkles':
      drawSparkleCluster(ctx, primary);
      break;
    case 'crown':
      drawCrown(ctx, primary);
      break;
    case 'gift-box':
      drawGiftBox(ctx, primary);
      break;
    case 'ribbon-bow':
      drawRibbonBow(ctx, primary);
      break;
    case 'party-hat':
      drawPartyHat(ctx, primary);
      break;
    case 'flower-bloom':
      drawBlossomFlower(ctx, primary);
      break;
    case 'flower-rose':
      drawRoseBouquet(ctx, primary);
      break;
    case 'candle-single':
      drawSingleCandle(ctx, primary);
      break;
    case 'candles-trio':
      drawCandleTrio(ctx, primary);
      break;
    case 'confetti-burst':
      drawConfettiBurst(ctx, primary);
      break;
    case 'party-popper':
      drawPartyPopper(ctx, primary);
      break;
    case 'confetti-ribbon':
      drawStreamerSwirl(ctx, primary);
      break;
    default:
      drawStarShape(ctx, 0, 0, 5, 44, 20, primary);
  }

  ctx.restore();
}

function drawBalloonShape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
  stringLen: number,
  tilt = 0,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);

  // Curved string
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.55)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(0, ry + 5);
  ctx.bezierCurveTo(-8, ry + stringLen * 0.35, 10, ry + stringLen * 0.7, -2, ry + stringLen);
  ctx.stroke();

  // Knot triangle
  ctx.fillStyle = mixHex(color, '#1f1629', 0.25);
  ctx.beginPath();
  ctx.moveTo(-5, ry + 6);
  ctx.lineTo(5, ry + 6);
  ctx.lineTo(0, ry - 2);
  ctx.closePath();
  ctx.fill();

  // Balloon body gradient
  const grad = ctx.createRadialGradient(-rx * 0.35, -ry * 0.35, rx * 0.1, 0, 0, Math.max(rx, ry) * 1.15);
  grad.addColorStop(0, mixHex(color, '#ffffff', 0.65));
  grad.addColorStop(0.38, color);
  grad.addColorStop(1, mixHex(color, '#1f1629', 0.22));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glossy specular highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
  ctx.beginPath();
  ctx.ellipse(-rx * 0.36, -ry * 0.34, rx * 0.22, ry * 0.34, 0.45, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSingleBalloon(ctx: CanvasRenderingContext2D, color: string): void {
  drawBalloonShape(ctx, 0, -14, 30, 37, color, 42, 0);
}

function drawBalloonBouquet(ctx: CanvasRenderingContext2D, primary: string): void {
  const c2 = mixHex(primary, '#f59e0b', 0.65);
  const c3 = mixHex(primary, '#0ea5e9', 0.72);
  drawBalloonShape(ctx, -26, -12, 22, 27, c2, 46, -0.22);
  drawBalloonShape(ctx, 26, -10, 22, 27, c3, 46, 0.22);
  drawBalloonShape(ctx, 0, -24, 26, 32, primary, 56, 0);
}

function drawFlame(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale = 1): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Soft warm glow
  const glow = ctx.createRadialGradient(0, -4, 1, 0, -4, 14);
  glow.addColorStop(0, 'rgba(253, 224, 71, 0.7)');
  glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -4, 14, 0, Math.PI * 2);
  ctx.fill();

  // Outer orange tear
  ctx.fillStyle = '#f97316';
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.bezierCurveTo(9, -2, 8, 8, 0, 8);
  ctx.bezierCurveTo(-8, 8, -9, -2, 0, -14);
  ctx.closePath();
  ctx.fill();

  // Inner yellow core
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.bezierCurveTo(4.5, -1, 4, 5.5, 0, 5.5);
  ctx.bezierCurveTo(-4, 5.5, -4.5, -1, 0, -7);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawBirthdayCake(ctx: CanvasRenderingContext2D, primary: string): void {
  // Plate
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.ellipse(0, 44, 50, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // Bottom tier
  const tierGrad = ctx.createLinearGradient(-40, 0, 40, 0);
  tierGrad.addColorStop(0, mixHex(primary, '#ffffff', 0.25));
  tierGrad.addColorStop(0.5, primary);
  tierGrad.addColorStop(1, mixHex(primary, '#1f1629', 0.16));
  ctx.fillStyle = tierGrad;
  ctx.beginPath();
  ctx.roundRect(-40, 10, 80, 34, 8);
  ctx.fill();

  // Cream stripe
  ctx.fillStyle = '#fffbeb';
  ctx.beginPath();
  ctx.roundRect(-40, 26, 80, 6, 3);
  ctx.fill();

  // Top tier
  ctx.fillStyle = mixHex(primary, '#fef08a', 0.35);
  ctx.beginPath();
  ctx.roundRect(-28, -14, 56, 26, 7);
  ctx.fill();

  // Frosting drips on top tier
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(-29, -12);
  ctx.lineTo(29, -12);
  ctx.lineTo(29, -2);
  ctx.quadraticCurveTo(21, 6, 14, -3);
  ctx.quadraticCurveTo(7, 8, 0, -2);
  ctx.quadraticCurveTo(-7, 7, -15, -3);
  ctx.quadraticCurveTo(-22, 6, -29, -2);
  ctx.closePath();
  ctx.fill();

  // Three candles
  const xs = [-14, 0, 14];
  const colors = ['#0ea5e9', '#f59e0b', '#10b981'];
  xs.forEach((x, i) => {
    ctx.fillStyle = colors[i];
    ctx.fillRect(x - 3, -32, 6, 19);
    ctx.fillStyle = '#1f1629';
    ctx.fillRect(x - 0.8, -36, 1.6, 4);
    drawFlame(ctx, x, -42, 0.72);
  });
}

function drawCupcake(ctx: CanvasRenderingContext2D, primary: string): void {
  // Wrapper
  const wGrad = ctx.createLinearGradient(-26, 6, 26, 46);
  wGrad.addColorStop(0, '#fde68a');
  wGrad.addColorStop(1, '#d97706');
  ctx.fillStyle = wGrad;
  ctx.beginPath();
  ctx.moveTo(-26, 12);
  ctx.lineTo(26, 12);
  ctx.lineTo(18, 46);
  ctx.lineTo(-18, 46);
  ctx.closePath();
  ctx.fill();

  // Wrapper pleats
  ctx.strokeStyle = 'rgba(180, 83, 9, 0.35)';
  ctx.lineWidth = 2;
  [-12, 0, 12].forEach((x) => {
    ctx.beginPath();
    ctx.moveTo(x * 1.15, 13);
    ctx.lineTo(x * 0.8, 45);
    ctx.stroke();
  });

  // Frosting swirl
  ctx.fillStyle = mixHex(primary, '#ffffff', 0.25);
  ctx.beginPath();
  ctx.ellipse(0, 10, 30, 15, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.ellipse(0, -4, 22, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = mixHex(primary, '#ffffff', 0.45);
  ctx.beginPath();
  ctx.ellipse(0, -16, 12, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Sprinkles
  const dots = [
    [-16, 8, '#facc15'],
    [14, 10, '#0ea5e9'],
    [-8, -6, '#fef08a'],
    [9, -4, '#ffffff'],
    [0, 10, '#10b981'],
  ] as const;
  for (const [dx, dy, col] of dots) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(dx, dy, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  // Cherry on top
  ctx.fillStyle = '#e11d48';
  ctx.beginPath();
  ctx.arc(0, -28, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.beginPath();
  ctx.arc(-2.5, -30.5, 2.2, 0, Math.PI * 2);
  ctx.fill();
}

function drawGlossHeart(
  ctx: CanvasRenderingContext2D,
  color: string,
  cx: number,
  cy: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const grad = ctx.createRadialGradient(-14, -18, 6, 0, 0, 56);
  grad.addColorStop(0, mixHex(color, '#ffffff', 0.55));
  grad.addColorStop(0.42, color);
  grad.addColorStop(1, mixHex(color, '#1f1629', 0.25));

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, 40);
  ctx.bezierCurveTo(-52, 8, -54, -36, -24, -40);
  ctx.bezierCurveTo(-8, -42, 0, -26, 0, -18);
  ctx.bezierCurveTo(0, -26, 8, -42, 24, -40);
  ctx.bezierCurveTo(54, -36, 52, 8, 0, 40);
  ctx.closePath();
  ctx.fill();

  // Highlight
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
  ctx.beginPath();
  ctx.ellipse(-20, -20, 8, 13, 0.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawStarShape(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outerR: number,
  innerR: number,
  color: string,
): void {
  const grad = ctx.createRadialGradient(cx - outerR * 0.25, cy - outerR * 0.3, 4, cx, cy, outerR);
  grad.addColorStop(0, mixHex(color, '#ffffff', 0.65));
  grad.addColorStop(0.45, color);
  grad.addColorStop(1, mixHex(color, '#b45309', 0.32));

  ctx.save();
  ctx.fillStyle = grad;
  ctx.strokeStyle = mixHex(color, '#78350f', 0.25);
  ctx.lineWidth = 2;
  ctx.beginPath();
  let rot = -Math.PI / 2;
  const step = Math.PI / spikes;
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawFourPointSparkle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.quadraticCurveTo(0, 0, 0, r);
  ctx.quadraticCurveTo(0, 0, -r, 0);
  ctx.quadraticCurveTo(0, 0, 0, -r);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSparkleCluster(ctx: CanvasRenderingContext2D, primary: string): void {
  drawFourPointSparkle(ctx, -10, -8, 36, primary);
  drawFourPointSparkle(ctx, -10, -8, 16, '#ffffff');
  drawFourPointSparkle(ctx, 28, -28, 18, mixHex(primary, '#ec4899', 0.45));
  drawFourPointSparkle(ctx, 26, 22, 22, mixHex(primary, '#fef08a', 0.45));
  drawFourPointSparkle(ctx, -34, 28, 14, mixHex(primary, '#0ea5e9', 0.55));
}

function drawCrown(ctx: CanvasRenderingContext2D, primary: string): void {
  const grad = ctx.createLinearGradient(0, -34, 0, 32);
  grad.addColorStop(0, mixHex(primary, '#fef9c3', 0.5));
  grad.addColorStop(0.55, primary);
  grad.addColorStop(1, mixHex(primary, '#b45309', 0.35));

  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-42, 24);
  ctx.lineTo(-46, -18);
  ctx.lineTo(-18, 2);
  ctx.lineTo(0, -32);
  ctx.lineTo(18, 2);
  ctx.lineTo(46, -18);
  ctx.lineTo(42, 24);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = mixHex(primary, '#92400e', 0.28);
  ctx.beginPath();
  ctx.roundRect(-42, 20, 84, 14, 6);
  ctx.fill();

  // Jewels
  const jewels = [
    [-46, -20, '#e11d48'],
    [0, -34, '#0ea5e9'],
    [46, -20, '#e11d48'],
  ] as const;
  jewels.forEach(([x, y, col]) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#fef08a';
  [-20, 0, 20].forEach((x) => {
    ctx.beginPath();
    ctx.arc(x, 27, 3.6, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawGiftBox(ctx: CanvasRenderingContext2D, primary: string): void {
  const ribbonColor = '#facc15';
  // Box body
  const grad = ctx.createLinearGradient(-36, -6, 36, 44);
  grad.addColorStop(0, mixHex(primary, '#ffffff', 0.2));
  grad.addColorStop(1, mixHex(primary, '#1f1629', 0.16));
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(-36, -4, 72, 48, 8);
  ctx.fill();

  // Lid
  ctx.fillStyle = mixHex(primary, '#ffffff', 0.1);
  ctx.beginPath();
  ctx.roundRect(-42, -18, 84, 20, 6);
  ctx.fill();

  // Vertical & horizontal ribbons
  ctx.fillStyle = ribbonColor;
  ctx.fillRect(-8, -18, 16, 62);
  ctx.fillRect(-36, 14, 72, 12);

  // Bow loops on top
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.ellipse(-18, -28, 18, 10, -0.35, 0, Math.PI * 2);
  ctx.ellipse(18, -28, 18, 10, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(0, -22, 8.5, 0, Math.PI * 2);
  ctx.fill();
}

function drawRibbonBow(ctx: CanvasRenderingContext2D, primary: string): void {
  // Tails
  ctx.fillStyle = mixHex(primary, '#1f1629', 0.15);
  ctx.beginPath();
  ctx.moveTo(-8, 4);
  ctx.lineTo(-32, 42);
  ctx.lineTo(-16, 34);
  ctx.lineTo(-4, 46);
  ctx.lineTo(0, 6);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(8, 4);
  ctx.lineTo(32, 42);
  ctx.lineTo(16, 34);
  ctx.lineTo(4, 46);
  ctx.lineTo(0, 6);
  ctx.closePath();
  ctx.fill();

  // Loops
  const lGrad = ctx.createRadialGradient(-20, -10, 4, -22, -6, 32);
  lGrad.addColorStop(0, mixHex(primary, '#ffffff', 0.55));
  lGrad.addColorStop(1, primary);
  ctx.fillStyle = lGrad;
  ctx.beginPath();
  ctx.ellipse(-26, -8, 24, 18, -0.25, 0, Math.PI * 2);
  ctx.ellipse(26, -8, 24, 18, 0.25, 0, Math.PI * 2);
  ctx.fill();

  // Center knot
  ctx.fillStyle = mixHex(primary, '#1f1629', 0.15);
  ctx.beginPath();
  ctx.roundRect(-12, -16, 24, 24, 8);
  ctx.fill();
}

function drawPartyHat(ctx: CanvasRenderingContext2D, primary: string): void {
  const grad = ctx.createLinearGradient(-32, 36, 32, -32);
  grad.addColorStop(0, mixHex(primary, '#ffffff', 0.25));
  grad.addColorStop(1, primary);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, -38);
  ctx.lineTo(34, 34);
  ctx.lineTo(-34, 34);
  ctx.closePath();
  ctx.fill();

  // Stripes
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(-14, -6);
  ctx.lineTo(14, -6);
  ctx.moveTo(-24, 16);
  ctx.lineTo(24, 16);
  ctx.stroke();

  // Pom pom
  ctx.fillStyle = '#fb7185';
  ctx.beginPath();
  ctx.arc(0, -40, 10, 0, Math.PI * 2);
  ctx.fill();

  // Brim dots
  ctx.fillStyle = '#fef08a';
  for (let i = -30; i <= 30; i += 12) {
    ctx.beginPath();
    ctx.arc(i, 34, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBlossomFlower(ctx: CanvasRenderingContext2D, primary: string): void {
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    const pGrad = ctx.createRadialGradient(0, -20, 4, 0, -24, 22);
    pGrad.addColorStop(0, mixHex(primary, '#ffffff', 0.65));
    pGrad.addColorStop(1, primary);
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.ellipse(0, -24, 15, 22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(0, 0, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fill();
}

function drawRoseBouquet(ctx: CanvasRenderingContext2D, primary: string): void {
  // Leaves
  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.ellipse(-26, 20, 22, 10, -0.5, 0, Math.PI * 2);
  ctx.ellipse(26, 20, 22, 10, 0.5, 0, Math.PI * 2);
  ctx.ellipse(0, 32, 10, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  const roses = [
    [-20, -4, 19, mixHex(primary, '#fb7185', 0.3)],
    [20, -2, 19, mixHex(primary, '#f472b6', 0.35)],
    [0, -18, 22, primary],
  ] as const;

  roses.forEach(([x, y, r, col]) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.62, 0.4, Math.PI * 1.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r * 0.3, 2.2, Math.PI * 1.9 + 2);
    ctx.stroke();
  });
}

function drawSingleCandle(ctx: CanvasRenderingContext2D, primary: string): void {
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.roundRect(-10, -12, 20, 56, 6);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 4;
  for (let y = 0; y <= 34; y += 14) {
    ctx.beginPath();
    ctx.moveTo(-10, y);
    ctx.lineTo(10, y - 6);
    ctx.stroke();
  }
  ctx.fillStyle = '#1f1629';
  ctx.fillRect(-1.5, -20, 3, 9);
  drawFlame(ctx, 0, -28, 1.35);
}

function drawCandleTrio(ctx: CanvasRenderingContext2D, primary: string): void {
  const colors = ['#0ea5e9', primary, '#f59e0b'];
  const offsets = [-24, 0, 24];
  const heights = [44, 52, 42];
  offsets.forEach((x, idx) => {
    const h = heights[idx];
    const top = 44 - h;
    ctx.fillStyle = colors[idx];
    ctx.beginPath();
    ctx.roundRect(x - 8, top, 16, h, 5);
    ctx.fill();
    ctx.fillStyle = '#1f1629';
    ctx.fillRect(x - 1.2, top - 7, 2.4, 7);
    drawFlame(ctx, x, top - 16, 1.0);
  });
}

function drawConfettiBurst(ctx: CanvasRenderingContext2D, primary: string): void {
  const colors = [primary, '#f43f5e', '#0ea5e9', '#10b981', '#a855f7', '#facc15'];
  const pieces = [
    [-38, -28, 12, 6, 0.5],
    [-16, -40, 10, 6, -0.4],
    [16, -38, 14, 6, 0.3],
    [38, -24, 12, 6, -0.6],
    [-42, 4, 12, 6, -0.2],
    [40, 6, 12, 6, 0.4],
    [-28, 32, 12, 6, 0.7],
    [28, 30, 12, 6, -0.5],
    [0, 38, 14, 6, 0.1],
    [-12, 4, 10, 5, -0.8],
    [12, -10, 10, 5, 0.7],
  ];
  pieces.forEach(([x, y, w, h, rot], idx) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = colors[idx % colors.length];
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 2);
    ctx.fill();
    ctx.restore();
  });

  // Dots
  [
    [-28, -10],
    [26, -12],
    [0, -22],
    [-8, 22],
    [14, 18],
  ].forEach(([x, y], idx) => {
    ctx.fillStyle = colors[(idx + 2) % colors.length];
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawPartyPopper(ctx: CanvasRenderingContext2D, primary: string): void {
  // Cone body
  ctx.save();
  ctx.rotate(-0.18);
  const grad = ctx.createLinearGradient(-40, 40, 10, -10);
  grad.addColorStop(0, mixHex(primary, '#f59e0b', 0.4));
  grad.addColorStop(1, primary);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(-42, 36);
  ctx.lineTo(-10, -14);
  ctx.lineTo(18, 14);
  ctx.closePath();
  ctx.fill();

  // Stripes
  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-26, 12);
  ctx.lineTo(-6, 26);
  ctx.moveTo(-18, -2);
  ctx.lineTo(6, 18);
  ctx.stroke();
  ctx.restore();

  // Burst ribbons & confetti
  ctx.strokeStyle = '#ec4899';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(4, -6);
  ctx.quadraticCurveTo(22, -30, 44, -22);
  ctx.stroke();

  ctx.strokeStyle = '#0ea5e9';
  ctx.beginPath();
  ctx.moveTo(10, -2);
  ctx.quadraticCurveTo(32, -8, 46, 12);
  ctx.stroke();

  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(24, -40, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#10b981';
  ctx.beginPath();
  ctx.arc(38, -8, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.rect(6, -38, 10, 6);
  ctx.fill();
}

function drawStreamerSwirl(ctx: CanvasRenderingContext2D, primary: string): void {
  const c2 = mixHex(primary, '#ec4899', 0.6);
  const c3 = mixHex(primary, '#facc15', 0.72);
  const drawWave = (yOff: number, color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-48, yOff);
    ctx.bezierCurveTo(-24, yOff - 22, -8, yOff + 22, 16, yOff - 10);
    ctx.bezierCurveTo(30, yOff - 26, 40, yOff + 8, 48, yOff - 6);
    ctx.stroke();
  };
  drawWave(-22, primary);
  drawWave(2, c2);
  drawWave(24, c3);
}

const thumbCache = new Map<string, string>();

/**
 * Generates a cached crisp PNG thumbnail URL for a sticker so the Sticker Picker UI
 * matches the exact vector artwork drawn on the card canvas.
 */
export function getStickerThumbUrl(stickerId: string, tint?: string | null): string {
  const key = `${stickerId}:${tint || 'default'}`;
  const cached = thumbCache.get(key);
  if (cached) return cached;
  if (typeof document === 'undefined') return '';
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.clearRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  drawVectorSticker(ctx, stickerId, size * 0.86, size * 0.86, tint);
  const url = canvas.toDataURL('image/png');
  thumbCache.set(key, url);
  // Keep cache bounded
  if (thumbCache.size > 80) {
    const firstKey = thumbCache.keys().next().value;
    if (firstKey) thumbCache.delete(firstKey);
  }
  return url;
}

export function clampStickerRotation(deg: number): number {
  return clamp(Math.round(deg), -180, 180);
}
