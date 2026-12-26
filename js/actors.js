// ==================== 单位 / 技能 / 召唤物 / 宠物绘制（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：敌人状态叠加（drawBurning / drawFrost / drawBleed / drawSwordMark / drawIceBlock / drawEnemyParalyzed）、树木与藤蔓（drawTree / drawVines）、
//      枪口火光与血条（drawMuzzleFlash / playerOverheadBars）、玩家与士兵（drawSoldiers / drawAllPlayers）、以及飞剑 / 剑气 / 镰刀 / 召唤物 / 宠物绘制
//      （spawnSwordSlash / updateSwordSlashes / updateSwordQiFx / drawSwordSlashes / drawSwordBlade / drawScythes / drawScytheBlade / drawSummons / drawPet）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：纯绘制（updateSwordSlashes / updateSwordQiFx 只推进表现层计时），不消耗 world / combat 随机流。

// ==================== 场景植物绘制 ====================
// 二次贝塞尔取点（用于把一条曲线画成由粗到细的锥形条带）
function bezierPoint(x0, y0, cx, cy, x1, y1, t) {
  const u = 1 - t;
  return { x: u * u * x0 + 2 * u * t * cx + t * t * x1, y: u * u * y0 + 2 * u * t * cy + t * t * y1 };
}

// 锥形条带：树干 / 藤须
function drawTaper(x0, y0, cx, cy, x1, y1, w0, w1, color) {
  const N = 7;
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  let prev = { x: x0, y: y0 };
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const p = bezierPoint(x0, y0, cx, cy, x1, y1, t);
    ctx.lineWidth = Math.max(0.8, w0 + (w1 - w0) * (t - 0.5 / N));
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    prev = p;
  }
}

function drawLeaf(x, y, ang, len, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(ang);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(len * 0.5, 0, len * 0.5, len * 0.26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// 单条火舌：底部宽、顶端收成尖，带左右摆动
function drawFlameTongue(x, y, w, h, sway) {
  ctx.beginPath();
  ctx.moveTo(x - w / 2, y);
  ctx.quadraticCurveTo(x - w * 0.6 + sway * 0.5, y - h * 0.55, x + sway, y - h);
  ctx.quadraticCurveTo(x + w * 0.6 + sway * 0.5, y - h * 0.55, x + w / 2, y);
  ctx.closePath();
  ctx.fill();
}

// 点燃（V1.31 重做）：改成「从**脚底**烧起来」的真实火焰观感
// 层次（自下而上）：地面焦痕 → 贴地火池 → 一圈从脚底向上舔的火舌（外焰 / 内焰 / 白心）→ 火星 → 余烟
// 与旧版的差别：旧版光晕罩住整个身体、火舌只从腹部冒出、全程 addivite 叠加，看起来像一团发光贴纸；
// 现在火焰的**根部固定在脚底椭圆**上，人物像站在一片火里。
const BURN_FLAME_LAYERS = [
  { w: 0.60, h: 1.55, sw: 1.0, c0: [255, 84, 16, 0.74], c1: [255, 150, 40, 0.00] },   // 外焰
  { w: 0.32, h: 0.98, sw: 0.7, c0: [255, 178, 60, 0.80], c1: [255, 214, 110, 0.10] },  // 内焰
  { w: 0.16, h: 0.52, sw: 0.5, c0: [255, 248, 216, 0.88], c1: [255, 255, 240, 0.00] },  // 白心
];
const BURN_TONGUES = 7;

function drawBurning(e) {
  const t = gameTime;
  const seed = (e.x * 0.13 + e.y * 0.07) % 6.283;
  const fade = Math.min(1, e.burnT / 0.6);          // 快烧完时整体淡出
  const r = e.r;
  const fx = e.x;
  const fy = e.y + r * 0.7;                         // 脚底（碰撞圆下沿）
  const pulse = 0.5 + 0.5 * Math.sin(t * 9 + seed);

  ctx.save();
  // ① 地面焦痕（不发光，压在最底层）
  ctx.fillStyle = `rgba(26,12,4,${0.34 * fade})`;
  ctx.beginPath(); ctx.ellipse(fx, fy, r * 1.08, r * 0.44, 0, 0, Math.PI * 2); ctx.fill();
  // ①-b 地面余烬：焦痕上几颗明灭的炭火（让脚下也像「烧过」）
  for (let i = 0; i < 3; i++) {
    const a = seed + i * 2.1;
    const ex = fx + Math.cos(a) * r * 0.62, ey = fy + Math.sin(a) * r * 0.22;
    const pp = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.2 + i * 1.7 + seed));
    ctx.fillStyle = `rgba(255,${Math.round(150 + pp * 60)},${Math.round(52 + pp * 20)},${(0.38 * fade * pp).toFixed(3)})`;
    ctx.beginPath(); ctx.ellipse(ex, ey, r * 0.11, r * 0.05, 0, 0, Math.PI * 2); ctx.fill();
  }
  // ①-c 灼热光晕：包住受击者的暖色辉光（随火焰呼吸，让「正在烧」一眼可见）
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = fade * (0.5 + 0.3 * pulse);
  ctx.fillStyle = cachedGradient(ctx, `burnHalo|${r}`, (c) => {
    const g = c.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 2.1);
    g.addColorStop(0, 'rgba(255,152,52,0.28)');
    g.addColorStop(0.55, 'rgba(255,96,26,0.13)');
    g.addColorStop(1, 'rgba(255,70,10,0)');
    return g;
  });
  ctx.beginPath(); ctx.arc(0, 0, r * 2.1, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // ② 贴地火池 + ③ 火舌：合并成一次 save / lighter；渐变按局部坐标缓存复用（V1.59 性能）
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = fade;
  ctx.save();
  ctx.translate(fx, fy);
  ctx.fillStyle = cachedGradient(ctx, `burnPool|${r}`, (c) => {
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r * 1.3);
    g.addColorStop(0, 'rgba(255,164,52,0.46)');
    g.addColorStop(0.55, 'rgba(226,80,14,0.24)');
    g.addColorStop(1, 'rgba(255,60,0,0)');
    return g;
  });
  ctx.beginPath(); ctx.ellipse(0, 0, r * 1.3, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // V1.59 性能：6 根火舌的几何先算好；外焰逐根用缓存好的单位渐变 + transform 拉伸（保持摆动与渐隐），
  // 内焰 / 白心各自把 6 根舌头合并成**一条路径、一次 fill**（原来 18 次 path fill + 18 次 save/restore）
  const L0 = BURN_FLAME_LAYERS[0];
  const outerGrad = cachedGradient(ctx, `burnFlame|${L0.c0.join(',')}`, (c) => {
    const g = c.createLinearGradient(0, 0, 0, -1);
    g.addColorStop(0, `rgba(${L0.c0[0]},${L0.c0[1]},${L0.c0[2]},${L0.c0[3]})`);
    g.addColorStop(1, `rgba(${L0.c1[0]},${L0.c1[1]},${L0.c1[2]},0)`);
    return g;
  });
  const tbx = [], tby = [], tH = [], tsw = [];
  for (let i = 0; i < BURN_TONGUES; i++) {
    const a = (Math.PI * 2 / BURN_TONGUES) * i + seed;
    tbx.push(fx + Math.cos(a) * r * 0.86);
    tby.push(fy + Math.sin(a) * r * 0.34);
    const jitter = 0.64 + 0.5 * (0.5 + 0.5 * Math.sin(t * 8.5 + i * 2.17 + seed))
      + 0.2 * Math.sin(t * 15.3 + i * 1.3 + seed);
    tH.push(r * Math.max(0.35, jitter));
    tsw.push(Math.sin(t * 4.4 + i * 1.31) * r * 0.34 + Math.sin(t * 9.1 + i * 0.7 + seed) * r * 0.12);
  }
  // 外焰：归一化形状（高度 -1、底宽 W）经 transform 拉伸 / 倾斜，渐变复用缓存
  ctx.fillStyle = outerGrad;
  for (let i = 0; i < BURN_TONGUES; i++) {
    const h = tH[i] * L0.h;
    if (!(h > 0.01)) continue;
    const sw = tsw[i];
    const W = (r * L0.w) / h;
    ctx.save();
    ctx.transform(h, 0, -sw, h, tbx[i], tby[i]);
    ctx.beginPath();
    ctx.moveTo(-W / 2, 0);
    ctx.quadraticCurveTo(-W * 0.6, -0.55, 0, -1);
    ctx.quadraticCurveTo(W * 0.6, -0.55, W / 2, 0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  // 内焰 / 白心：每层合并成一条路径一次填充（纯色，无渐变）
  for (let li = 1; li < BURN_FLAME_LAYERS.length; li++) {
    const L = BURN_FLAME_LAYERS[li];
    ctx.fillStyle = `rgba(${L.c0[0]},${L.c0[1]},${L.c0[2]},${L.c0[3]})`;
    ctx.beginPath();
    for (let i = 0; i < BURN_TONGUES; i++) {
      const h = tH[i] * L.h;
      if (!(h > 0.01)) continue;
      const w = r * L.w;
      const sw = tsw[i] * L.sw;
      const bx = tbx[i], by = tby[i] - r * 0.03;
      ctx.moveTo(bx - w / 2, by);
      ctx.quadraticCurveTo(bx - w * 0.6 + sw * 0.5, by - h * 0.55, bx + sw, by - h);
      ctx.quadraticCurveTo(bx + w * 0.6 + sw * 0.5, by - h * 0.55, bx + w / 2, by);
      ctx.closePath();
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // ④ 火星：大部分顺着火焰往上飘，少量横着甩出去（更像有热气流）
  for (let i = 0; i < 7; i++) {
    const lp = (t * (0.84 + (i % 3) * 0.14) + i * 0.17 + seed * 0.5) % 1;
    const a = seed + i * 1.9;
    const drift = Math.sin(t * 2.4 + i * 2.1) * r * 0.55;
    const px = fx + Math.cos(a) * r * 0.55 + drift * lp;
    const py = fy - lp * r * (1.7 + (i % 2) * 0.5);
    const fl = 0.65 + 0.35 * Math.sin(t * 13 + i * 2.9);
    ctx.fillStyle = `rgba(255,${Math.round(206 - lp * 98)},${Math.round(104 - lp * 74)},${((1 - lp) * 0.92 * fade * fl).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(px, py, (2.3 * (1 - lp) + 0.6) * (i % 2 ? 0.8 : 1), 0, Math.PI * 2); ctx.fill();
  }

  // ⑤ 余烟：从火焰顶端飘散的暗色烟团（回到 source-over）
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 3; i++) {
    const lp = (t * 0.5 + i * 0.34 + seed) % 1;
    const sx = fx + Math.sin(t * 1.5 + i * 2.4) * r * 0.5 + (i - 1) * r * 0.18;
    const sy = fy - r * (1.0 + lp * 2.1);
    ctx.fillStyle = `rgba(72,62,56,${((1 - lp) * 0.24 * fade).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(sx, sy, r * (0.2 + lp * 0.5), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// 霜冻：寒气光晕 + 环绕冰晶 + 地面霜圈（减速中）
function drawFrost(e) {
  const t = gameTime;
  const k = Math.min(1, e.frostT / 1.2);
  const r = e.r;
  ctx.save();
  // 寒气光晕：局部坐标缓存径向渐变 + 平移后复用（V1.59）
  ctx.translate(e.x, e.y);
  ctx.globalAlpha = k;
  ctx.fillStyle = cachedGradient(ctx, `frostHalo|${r}`, (c) => {
    const g = c.createRadialGradient(0, 0, r * 0.3, 0, 0, r * 1.5);
    g.addColorStop(0, 'rgba(160,230,255,0.22)');
    g.addColorStop(1, 'rgba(160,230,255,0)');
    return g;
  });
  ctx.beginPath(); ctx.arc(0, 0, r * 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = `rgba(150,225,255,${0.55 * k})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(0, r * 0.8, r * 1.05, r * 0.38, 0, 0, Math.PI * 2); ctx.stroke();

  for (let i = 0; i < 5; i++) {
    const a = t * 1.2 + i * 1.26;
    const rr = r * (1.0 + 0.12 * Math.sin(t * 3 + i));
    const px = Math.cos(a) * rr;
    const py = Math.sin(a) * rr * 0.75;
    ctx.fillStyle = `rgba(215,245,255,${0.75 * k})`;
    ctx.beginPath();
    ctx.moveTo(px, py - 3.4); ctx.lineTo(px + 2.4, py); ctx.lineTo(px, py + 3.4); ctx.lineTo(px - 2.4, py);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// 割裂（镰刀的出血）：暗红血雾 + 滴落的血珠 + 地面血渍
function drawBleed(e) {
  const t = gameTime;
  const seed = (e.x * 0.13 + e.y * 0.07) % 6.283;
  const fade = Math.min(1, e.bleedT / 0.6);
  const r = e.r;

  ctx.save();
  // 血雾光晕：局部坐标缓存径向渐变 + 平移后复用；其余绘制同样在局部坐标内（V1.59）
  ctx.translate(e.x, e.y);
  ctx.globalAlpha = fade;
  ctx.fillStyle = cachedGradient(ctx, `bleedHalo|${r}`, (c) => {
    const g = c.createRadialGradient(0, 0, r * 0.2, 0, 0, r * 1.35);
    g.addColorStop(0, 'rgba(220,40,60,0.20)');
    g.addColorStop(1, 'rgba(160,20,40,0)');
    return g;
  });
  ctx.beginPath(); ctx.arc(0, 0, r * 1.35, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;

  // 地面血渍：一直铺在脚下，随时间脉动
  ctx.fillStyle = `rgba(120,16,28,${(0.24 + 0.08 * Math.sin(t * 4 + seed)) * fade})`;
  ctx.beginPath(); ctx.ellipse(0, r * 0.85, r * 0.85, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();

  // 滴落的血珠：循环下落，接近地面时淡出
  for (let i = 0; i < 3; i++) {
    const lp = (t * 1.1 + i * 0.34 + seed) % 1;
    const px = Math.sin(seed + i * 2.1) * r * 0.7;
    const py = r * 0.2 + lp * r * 1.1;
    ctx.fillStyle = `rgba(235,60,80,${(1 - lp) * 0.9 * fade})`;
    ctx.beginPath(); ctx.arc(px, py, 2.0 * (1 - lp * 0.5) + 0.5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// 剑印：敌人身上一圈青色剑环 + 头顶悬浮的剑形印记（旋转 + 呼吸）
function drawSwordMark(e) {
  const t = gameTime;
  const fade = Math.min(1, e.markT / 0.5);
  const s = 1 + 0.08 * Math.sin(t * 5);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // 身上的剑环：让「被标记」在怪群里一眼可辨
  ctx.strokeStyle = `rgba(150,225,255,${(0.34 + 0.14 * Math.sin(t * 4)) * fade})`;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(e.x, e.y + e.r * 0.75, e.r * 1.25, e.r * 0.45, 0, 0, Math.PI * 2); ctx.stroke();
  // 头顶印记
  ctx.translate(e.x, e.y - e.r - 16 + Math.sin(t * 3) * 2);
  ctx.rotate(Math.sin(t * 1.6) * 0.5);
  ctx.scale(s, s);
  ctx.fillStyle = `rgba(190,240,255,${0.9 * fade})`;
  ctx.beginPath();                                   // 剑身（细长菱形）
  ctx.moveTo(0, -9); ctx.lineTo(2.4, -2); ctx.lineTo(0, 7); ctx.lineTo(-2.4, -2);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(-5, -1, 10, 1.8);                     // 护手
  ctx.restore();
}

// 冰冻：把敌人整个封进一块冰里（外层霜雾 + 冰棱块体 + 内部折射面 + 底部冰凌）
function drawIceBlock(e) {
  const r = e.r * 1.5;
  const seed = (e.x * 0.13 + e.y * 0.07) % 6.283;
  const n = 7;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (Math.PI * 2 / n) * i;
    const rr = r * (0.9 + 0.13 * Math.sin(i * 2.7 + seed));
    pts.push([Math.cos(a) * rr, Math.sin(a) * rr * 1.06]);
  }
  const trace = k => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const px = e.x + p[0] * k, py = e.y + p[1] * k;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
  };

  ctx.save();

  // 外层霜雾
  const halo = ctx.createRadialGradient(e.x, e.y, r * 0.5, e.x, e.y, r * 1.55);
  halo.addColorStop(0, 'rgba(150,225,255,0.28)');
  halo.addColorStop(1, 'rgba(150,225,255,0)');
  ctx.fillStyle = halo;
  ctx.beginPath(); ctx.arc(e.x, e.y, r * 1.55, 0, Math.PI * 2); ctx.fill();

  // 冰体
  const g = ctx.createLinearGradient(e.x - r, e.y - r, e.x + r * 0.5, e.y + r);
  g.addColorStop(0, 'rgba(216,246,255,0.78)');
  g.addColorStop(0.45, 'rgba(136,212,250,0.55)');
  g.addColorStop(1, 'rgba(228,250,255,0.8)');
  ctx.fillStyle = g;
  trace(1);
  ctx.fill();

  // 内部折射面与裂纹
  ctx.save();
  trace(1);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.moveTo(e.x - r * 0.75, e.y - r * 0.15);
  ctx.lineTo(e.x + r * 0.1, e.y - r * 0.8);
  ctx.lineTo(e.x + r * 0.45, e.y + r * 0.05);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.beginPath();
  ctx.moveTo(e.x - r * 0.1, e.y + r * 0.9);
  ctx.lineTo(e.x + r * 0.7, e.y + r * 0.05);
  ctx.lineTo(e.x + r * 0.05, e.y - r * 0.1);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.moveTo(e.x - r * 0.55, e.y - r * 0.5); ctx.lineTo(e.x - r * 0.15, e.y - r * 0.05); ctx.lineTo(e.x - r * 0.5, e.y + r * 0.42);
  ctx.moveTo(e.x + r * 0.08, e.y - r * 0.72); ctx.lineTo(e.x + r * 0.42, e.y + r * 0.02); ctx.lineTo(e.x + r * 0.12, e.y + r * 0.58);
  ctx.stroke();
  ctx.restore();

  // 冰块厚度
  ctx.strokeStyle = 'rgba(110,190,235,0.55)';
  ctx.lineWidth = 3;
  trace(0.88);
  ctx.stroke();

  // 棱边高光（轻微呼吸感）
  const rim = 0.75 + 0.25 * Math.sin(gameTime * 4 + seed);
  ctx.strokeStyle = `rgba(240,252,255,${0.85 * rim})`;
  ctx.lineWidth = 2;
  trace(1);
  ctx.stroke();

  // 底部冰凌
  ctx.fillStyle = 'rgba(200,242,255,0.8)';
  for (let i = -1; i <= 1; i++) {
    const bx = e.x + i * r * 0.5;
    const by = e.y + r * 0.95;
    const bl = r * (0.18 + 0.12 * Math.abs(Math.sin(i * 2.3 + seed)));
    ctx.beginPath();
    ctx.moveTo(bx - r * 0.09, by - r * 0.05);
    ctx.lineTo(bx, by + bl);
    ctx.lineTo(bx + r * 0.09, by - r * 0.05);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// 雷电麻痹（V1.79 修订）：蓝色 / 紫电电弧在敌人身上跳动，替代原来的冰冻冰壳表现；渲染层只读
function drawEnemyParalyzed(e) {
  const r = e.r;
  const seed = (e.x * 0.13 + e.y * 0.07) % 6.283;
  const flick = 0.55 + 0.45 * Math.abs(Math.sin(gameTime * 26 + seed));
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  // 外圈电弧光晕
  ctx.strokeStyle = `rgba(120,190,255,${(0.28 * flick).toFixed(3)})`;
  ctx.lineWidth = r * 0.24;
  ctx.beginPath(); ctx.arc(e.x, e.y, r + 5, 0, Math.PI * 2); ctx.stroke();
  // 环绕的折线电弧（3~4 道，随 gameTime 跳动）
  for (let k = 0; k < 4; k++) {
    const a0 = gameTime * 6 + k * (Math.PI / 2) + seed;
    const rad = r + 7 + 4 * Math.sin(gameTime * 9 + k * 1.7 + seed);
    const x0 = e.x + Math.cos(a0) * rad, y0 = e.y + Math.sin(a0) * rad;
    const x1 = e.x + Math.cos(a0 + 0.45) * (rad + 7), y1 = e.y + Math.sin(a0 + 0.45) * (rad + 7);
    const x2 = e.x + Math.cos(a0 + 0.75) * (rad - 1), y2 = e.y + Math.sin(a0 + 0.75) * (rad - 1);
    ctx.strokeStyle = k % 2 ? `rgba(180,230,255,${(0.85 * flick).toFixed(3)})` : `rgba(140,150,255,${(0.8 * flick).toFixed(3)})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo((x0 + x1) / 2 + Math.sin(gameTime * 31 + k) * 3, (y0 + y1) / 2 + Math.cos(gameTime * 27 + k) * 3);
    ctx.lineTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  // 头顶细碎电火花（表现停顿 / 麻痹）
  for (let k = 0; k < 3; k++) {
    const ph = (gameTime * 5 + k * 0.37 + seed) % 1;
    const sx = e.x + Math.sin(gameTime * 13 + k * 2.1 + seed) * r * 0.9;
    const sy = e.y - r - 4 - ph * 12;
    ctx.fillStyle = `rgba(215,244,255,${(0.9 * (1 - ph)).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(sx, sy, 2.1 * (1 - ph * 0.4), 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

// 树木：根系 + 锥形树干 + 分层树冠；破土生长动画；长成后被靠近过久出现苏醒进度环
function drawTree(o, def) {
  const g = Math.min(1, o.grow === undefined ? 1 : o.grow);
  const s = Math.max(0.02, g * g * (3 - 2 * g));      // smoothstep：整段生长都在放大，不早早定住
  const base = o.r * 1.05;                            // 从根部向上长
  // V1.51 隐藏 BOSS 触发后：场上树木进入苏醒倒计时（复用 ag 画枯黄树冠 / 红光 / 红色进度环）
  const wakeP = (hiddenBossState && hiddenBossState.phase === 'wake' && o.wakeT !== undefined)
    ? 1 - Math.max(0, Math.min(1, o.wakeT / HIDDEN_BOSS.triggerWake)) : 0;
  // V1.89：树林庇护下（唤醒树灵）读条更快，进度环按 3.5s 计
  const aggroNeed = (forestBlessed && !treeSpiritBless) ? HIDDEN_BOSS.allyWakeTime : FLORA_CFG.tree.aggroTime;
  const ag = g < 1 ? 0 : Math.min(1, Math.max((o.aggro || 0) / aggroNeed, wakeP));
  const sway = Math.sin(gameTime * 1.4 + o.x * 0.02) * (1.2 + ag * 2.4);
  const pal = sceneFloraPalette();   // V1.75：余烬枯木 / 冰原雪树

  // 地面阴影（不随生长缩放，避免「缩成一个点」）
  ctx.fillStyle = 'rgba(0,0,0,0.20)';
  ctx.beginPath();
  ctx.ellipse(0, base * 0.62, o.r * 0.9 * s + 2, o.r * 0.3 * s + 1, 0, 0, Math.PI * 2);
  ctx.fill();

  // V1.53 美术：破土生长时溅起的泥土；苏醒时脚底透出红光
  if (g < 1) {
    const p = g;
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + o.x * 0.01;
      const rr = o.r * (0.4 + (1 - p) * 0.65);
      const lift = (1 - p) * o.r * 0.85 * (0.35 + 0.65 * Math.abs(Math.sin(i * 2.1 + o.y * 0.01)));
      ctx.fillStyle = i % 2 ? 'rgba(122,96,64,0.78)' : 'rgba(86,64,42,0.78)';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * rr, base * 0.48 - lift + Math.sin(a) * rr * 0.35, 2.2 + (i % 2), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = `rgba(140,108,72,${0.5 * (1 - p)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(0, base * 0.6, o.r * (0.42 + p * 0.3), o.r * (0.14 + p * 0.08), 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (ag > 0.02) {
    const pulse = 0.5 + 0.5 * Math.sin(gameTime * 6 + o.x * 0.03);
    const gl = ctx.createRadialGradient(0, base * 0.35, 4, 0, base * 0.35, o.r * 1.9);
    gl.addColorStop(0, `rgba(255,92,60,${0.10 + ag * 0.16 + pulse * 0.06 * ag})`);
    gl.addColorStop(1, 'rgba(255,90,60,0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.ellipse(0, base * 0.35, o.r * 1.9, o.r * 0.9, 0, 0, Math.PI * 2); ctx.fill();
  }

  ctx.save();
  ctx.translate(0, base);
  ctx.scale(s, s);
  ctx.translate(0, -base);

  // 根系
  ctx.fillStyle = pal ? pal.root : '#4a3320';
  ctx.beginPath();
  ctx.moveTo(-o.r * 0.52, -o.r * 0.02);
  ctx.quadraticCurveTo(-o.r * 0.34, -o.r * 0.5, -o.r * 0.15, -o.r * 0.58);
  ctx.lineTo(o.r * 0.15, -o.r * 0.58);
  ctx.quadraticCurveTo(o.r * 0.34, -o.r * 0.5, o.r * 0.52, -o.r * 0.02);
  ctx.lineTo(o.r * 0.22, o.r * 0.1);
  ctx.lineTo(-o.r * 0.22, o.r * 0.1);
  ctx.closePath();
  ctx.fill();

  // 树干：底部粗、顶部细，顶端随树冠摆动
  drawTaper(0, -o.r * 0.06, sway * 0.3, -o.r * 0.55, sway * 0.55, -o.r * 1.0, o.r * 0.4, o.r * 0.24, pal ? pal.trunk : '#5d3f24');
  drawTaper(-o.r * 0.09, -o.r * 0.12, sway * 0.3 - o.r * 0.07, -o.r * 0.55, sway * 0.5 - o.r * 0.07, -o.r * 0.92, o.r * 0.1, o.r * 0.05, pal ? pal.trunkHi : '#8a6338');
  if (pal && pal.frost) {   // 冰原：树干积雪高光
    ctx.fillStyle = 'rgba(235,250,255,0.72)';
    ctx.beginPath(); ctx.ellipse(-o.r * 0.04, -o.r * 0.62, o.r * 0.2, o.r * 0.07, -0.25, 0, Math.PI * 2); ctx.fill();
  }

  // 树冠：暗色底 → 主体 → 受光面（苏醒过程中逐渐枯黄）
  const cy = -o.r * 1.38;
  const live = ag > 0 ? (ag > 0.5 ? '#8f7a2e' : (pal ? pal.canopyMid : def.color)) : (pal ? pal.canopyMid : def.color);
  const canopy = (fill, k, dx, dy) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(sway * 0.55 + dx, cy + dy, o.r * 0.6 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx - o.r * 0.5 * k, cy + dy + o.r * 0.32 * k, o.r * 0.46 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx + o.r * 0.52 * k, cy + dy + o.r * 0.28 * k, o.r * 0.44 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx, cy + dy - o.r * 0.44 * k, o.r * 0.44 * k, 0, Math.PI * 2);
    ctx.fill();
  };
  canopy(pal ? pal.canopyDark : def.dark, 1.08, 0, o.r * 0.07);
  canopy(live, 1, 0, 0);
  canopy(pal ? (pal.ember ? '#f0a05a' : '#f4fcff') : '#b7e07a', 0.42, -o.r * 0.26, -o.r * 0.3);
  // V1.75 场景细节：余烬枯木的余烬光点 / 冰原雪树的白霜与冰棱
  if (pal && pal.ember) {
    for (let i = 0; i < 4; i++) {
      const ph = (gameTime * 0.5 + i * 0.27 + o.x * 0.001) % 1;
      const ex = sway * 0.55 + Math.cos(i * 1.9 + o.x * 0.01) * o.r * 0.55;
      const ey = cy + Math.sin(i * 1.9) * o.r * 0.35 - ph * o.r * 0.4;
      ctx.fillStyle = `rgba(255,150,70,${(1 - ph) * 0.75})`;
      ctx.beginPath(); ctx.arc(ex, ey, 1.6 + (i % 2) * 0.8, 0, Math.PI * 2); ctx.fill();
    }
  } else if (pal && pal.frost) {
    ctx.fillStyle = 'rgba(240,252,255,0.9)';
    ctx.beginPath(); ctx.ellipse(sway * 0.55, cy - o.r * 0.72, o.r * 0.52, o.r * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(200,238,255,0.85)';
    for (let i = -1; i <= 1; i++) {
      const ix = sway * 0.55 + i * o.r * 0.38;
      ctx.beginPath(); ctx.moveTo(ix - o.r * 0.07, cy - o.r * 0.25); ctx.lineTo(ix, cy + o.r * 0.16); ctx.lineTo(ix + o.r * 0.07, cy - o.r * 0.25); ctx.fill();
    }
  }

  // 苏醒中：树冠深处透出红光
  if (ag > 0.35) {
    ctx.fillStyle = `rgba(255,86,60,${(ag - 0.35) * 1.1})`;
    ctx.beginPath();
    ctx.arc(sway * 0.55 - o.r * 0.26, cy + o.r * 0.08, o.r * 0.12, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + o.r * 0.28, cy + o.r * 0.08, o.r * 0.12, 0, Math.PI * 2);
    ctx.fill();
    // V1.53 美术：树冠上飘起的火星
    for (let i = 0; i < 4; i++) {
      const ph = (gameTime * 0.85 + i * 0.27 + o.y * 0.001) % 1;
      const a = i * 1.7 + o.x * 0.01;
      ctx.fillStyle = `rgba(255,160,90,${(1 - ph) * 0.7 * ag})`;
      ctx.beginPath();
      ctx.arc(sway * 0.55 + Math.cos(a) * o.r * 0.7, cy + Math.sin(a) * o.r * 0.4 - ph * o.r * 1.1, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  if (g < 1) return;                                  // 生长中：不显示苏醒进度环
  if (ag > 0.02) {
    ctx.strokeStyle = `rgba(255,${Math.round(210 - ag * 170)},60,${0.35 + ag * 0.55})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, o.r + 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ag);
    ctx.stroke();
  }
  // V1.62 树灵祝福：站在树旁时显示绿色光环（减速 + 持续伤害的作用范围；纯表现）
  if (treeSpiritBless) {
    const lim = HIDDEN_BOSS.treeSpiritNearR + o.r;
    if (Math.hypot(squad.x - o.x, squad.y - o.y) <= lim) {
      const pulse = 0.5 + 0.5 * Math.sin(gameTime * 3 + o.x * 0.02);
      ctx.fillStyle = `rgba(155,224,96,${0.05 + pulse * 0.04})`;
      ctx.beginPath(); ctx.arc(0, 0, HIDDEN_BOSS.treeSpiritAuraR, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(155,224,96,${0.3 + pulse * 0.25})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 8]); ctx.lineDashOffset = -gameTime * 14;
      ctx.beginPath(); ctx.arc(0, 0, HIDDEN_BOSS.treeSpiritAuraR, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

// 藤蔓：待机藤丛 / 前摇伸出 / 缠绕玩家
function drawVines() {
  const c = FLORA_CFG.vine;
  // V1.59：视野外剔除（藤蔓最长触及约 76px + 叶片，留 120px 余量）
  const cullL = camera.x - 120, cullR = camera.x + viewW() + 120, cullT = camera.y - 140, cullB = camera.y + viewH() + 120;
  vines.forEach(v => {
    if (v.x < cullL || v.x > cullR || v.y < cullT || v.y > cullB) return;
    const growing = v.state === 'grow';
    const g = growing ? 1 - Math.max(0, v.t) / c.growTime : 1;
    const s = Math.max(0.02, 1 - Math.pow(1 - g, 3));

    ctx.save();
    ctx.translate(v.x, v.y);

    // 地面阴影
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.ellipse(0, 7, 19 * s + 2, 8 * s + 1, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.scale(s, s);

    // V1.86：藤蔓配色跟随所属场景（森林翠绿 / 余烬焦枯 / 冰原冰蓝）
    const vsc = v.scene || sceneId;
    const vpal = vinePalette(vsc);

    // 藤丛底座
    ctx.fillStyle = vpal.base;
    ctx.beginPath(); ctx.ellipse(0, 2, 15, 9.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = vpal.baseHi;
    ctx.beginPath(); ctx.ellipse(-1, -1, 11.5, 7.5, 0, 0, Math.PI * 2); ctx.fill();

    const idleSway = Math.sin(gameTime * 1.8 + v.x * 0.03) * 0.14;
    if (v.state === 'wind') {
      // 前摇：藤须朝玩家方向伸出，红色虚线为抓取范围（可跑出躲避）
      const prog = 1 - Math.max(0, v.t) / (v.windMax || c.windTime);
      const ta = Math.atan2(squad.y - v.y, squad.x - v.x);
      for (let i = 0; i < 5; i++) {
        const a = ta + (i - 2) * 0.3;
        const reach = 14 + c.grabR * prog;
        const ex = Math.cos(a) * reach, ey = Math.sin(a) * reach;
        drawTaper(0, 0, Math.cos(a) * reach * 0.45, Math.sin(a) * reach * 0.45 - 9, ex, ey, 5, 1.8, i % 2 ? vpal.stemA : vpal.stemB);
        drawLeaf(ex, ey, a, 8, vpal.leaf);
      }
      ctx.strokeStyle = `rgba(255,90,90,${0.25 + prog * 0.5})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(0, 0, Math.max(6, c.grabR * prog), 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    } else {
      // 待机：一圈带叶片的藤须
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 / 6) * i + 0.5 + idleSway;
        const len = 14 + (i % 2) * 6;
        const ex = Math.cos(a) * len, ey = Math.sin(a) * len - 4;
        drawTaper(0, 0, Math.cos(a) * len * 0.5, Math.sin(a) * len * 0.5 - 7, ex, ey, 4.4, 1.5, i % 2 ? vpal.stemB : vpal.stemA);
        drawLeaf(ex, ey, a, 7, vpal.leafHi);
      }
      // V1.51 联动：BOSS 战期间「活化的藤蔓」带一圈脉动提示
      if (hiddenBossActive) {
        // V1.53 美术：脉动外圈 + 上升的橙色火星（提示这株藤蔓已被活化）
        const vp = 0.5 + 0.5 * Math.sin(gameTime * 5 + v.x * 0.02);
        ctx.strokeStyle = `rgba(255,150,90,${0.3 + vp * 0.4})`;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, -2, 23 + vp * 3, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = `rgba(255,205,140,${0.18 + vp * 0.22})`;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 6]); ctx.lineDashOffset = -gameTime * 16;
        ctx.beginPath(); ctx.arc(0, -2, 29, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        for (let i = 0; i < 3; i++) {
          const ph = (gameTime * 0.7 + i / 3) % 1;
          ctx.fillStyle = `rgba(255,170,100,${(1 - ph) * 0.7})`;
          ctx.beginPath();
          ctx.arc(Math.sin(gameTime * 2 + i * 2.1 + v.x) * 10, -4 - ph * 26, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();

    if (v.state === 'hold') {
      // 缠住玩家：几股藤条从陷阱拉到玩家身上
      for (let i = 0; i < 3; i++) {
        const a = gameTime * 4 + i * 2.1;
        const mx = (v.x + squad.x) / 2 + Math.cos(a) * 16;
        const my = (v.y + squad.y) / 2 + Math.sin(a) * 16;
        drawTaper(v.x, v.y, mx, my, squad.x, squad.y, 5.5, 2.5, vpal.stemB);
      }
      // V1.53 美术：缠紧的亮色藤芯 + 呼吸光环
      ctx.strokeStyle = `rgba(155,224,96,${0.55 + 0.25 * Math.abs(Math.sin(gameTime * 6))})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(squad.x, squad.y, 22 + Math.sin(gameTime * 6) * 1.5, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = gameTime * 2 + i * 1.05;
        drawLeaf(squad.x + Math.cos(a) * 22, squad.y + Math.sin(a) * 22, a + Math.PI / 2, 8, vpal.leaf);
      }
    }
  });
}
// V1.63 美术：枪口火光（短促星芒 + 前向焰锥；只在开火后的 MUZZLE_FLASH_TIME 内绘制）
function drawMuzzleFlash(x, y, ang, color, k) {
  if (!(k > 0)) return;
  const a = Math.max(0, Math.min(1, k));
  ctx.save();
  ctx.translate(x, y); ctx.rotate(ang);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = a;
  const fr = 16 * (0.55 + a * 0.45);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, fr);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, color);
  g.addColorStop(1, 'rgba(255,200,120,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0, 0, fr, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -2.4 * a); ctx.lineTo(15 * a, 0); ctx.lineTo(0, 2.4 * a); ctx.lineTo(-4 * a, 0);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(-5 * a, -7 * a); ctx.lineTo(4 * a, 0);
  ctx.moveTo(-5 * a, 7 * a); ctx.lineTo(4 * a, 0);
  ctx.stroke();
  ctx.restore();
}

// V1.65：玩家头顶血条 / 护盾条布局（纯读取世界）—— 绿色血条在下，蓝色护盾条在上（宽 26px）
function playerOverheadBars(s) {
  const r = charRadius();
  const hp = { x: s.x - 13, y: s.y - r - 20, w: 26, h: 4, ratio: squadMaxHp > 0 ? squadHp / squadMaxHp : 0 };
  const shield = squad.shieldMax > 0
    ? { x: s.x - 13, y: s.y - r - 25, w: 26, h: 3, ratio: squad.shield / squad.shieldMax }
    : null;
  return { hp, shield };
}

function drawSoldiers(nameOverride) {
  const r = charRadius();
  // V1.63 美术：移动时脚下扬尘（纯表现，按时间相位确定，不消耗随机流）
  if (squad.moving && richEffects()) {
    const mvAng = squad.mvAng || 0;
    const mdx = Math.cos(mvAng), mdy = Math.sin(mvAng);
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      for (let k = 0; k < 3; k++) {
        const ph = (gameTime * 2.3 + k * 0.33 + i * 0.21) % 1;
        const px = s.x - mdx * (8 + ph * 16) + Math.sin(i * 2.1 + k * 1.7) * 3;
        const py = s.y + 12 - mdy * (5 + ph * 9) + 2;
        ctx.fillStyle = `rgba(186,212,188,${((1 - ph) * 0.16).toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(px, py, 2.5 + ph * 4.5, 1.4 + ph * 2.4, 0, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  // 朝向与 updateWeapons 同一口径：只瞄**武器射程内**真正会开火的目标；
  // 射程内没敌人就退回 squad.aimAng（移动方向 / 上一帧朝向），不再死盯打不到的优先目标。
  const dw0 = weapons[0];
  const dwDef = dw0 && WEAPON_DEFS[dw0.type];
  const aimT = dwDef ? pickTarget(squad.x, squad.y, dwDef.range * (dw0.rangeMul || 1)) : null;
  soldiers.forEach((s, i) => {
    const ang = aimT ? Math.atan2(aimT.y - s.y, aimT.x - s.x) : squad.aimAng;

    // 手持模型跟着**当前主武器**走（局内捡到别的武器时剪影也会跟着换）
    drawCharacter(ctx, s.x, s.y, r, ang, meta.character, { time: gameTime, phase: i * .73, weaponType: (weapons[0] && weapons[0].type) || meta.equipped.weapon });
    // V1.63 美术：开火瞬间的枪口火光（按主武器配色）
    const wMain = weapons[0];
    if (wMain && wMain.flashT > 0) {
      const mf = MUZZLE_FX[wMain.type] || MUZZLE_FX.rifle;
      drawMuzzleFlash(s.x + Math.cos(ang) * r * mf.len, s.y + Math.sin(ang) * r * mf.len, ang, mf.color, wMain.flashT / MUZZLE_FLASH_TIME);
    }

    // 被网缠住（V1.50）：身上套一张明显的藤蔓网（外圈 + 菱形网面 + 两片叶子）
    if ((squad.netT || 0) > 0) {
      const R = r + 7;
      ctx.save();
      ctx.strokeStyle = 'rgba(120,225,140,0.95)';
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, Math.PI * 2); ctx.stroke();
      ctx.save();
      ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, Math.PI * 2); ctx.clip();
      const st = 8;
      ctx.strokeStyle = 'rgba(140,235,155,0.75)';
      ctx.lineWidth = 1.2;
      for (let k = -R * 2; k <= R * 2; k += st) {
        ctx.beginPath(); ctx.moveTo(s.x + k - R, s.y - R); ctx.lineTo(s.x + k + R, s.y + R); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(s.x + k + R, s.y - R); ctx.lineTo(s.x + k - R, s.y + R); ctx.stroke();
      }
      ctx.restore();
      drawLeaf(s.x + Math.cos(0.6) * R, s.y + Math.sin(0.6) * R, 0.6, 6, '#9be060');
      drawLeaf(s.x + Math.cos(3.6) * R, s.y + Math.sin(3.6) * R, 3.6, 6, '#9be060');
      ctx.restore();
    }
    // V1.51 被树困住（毁灭树人投树命中）：棕色枝干牢笼
    if ((squad.cageT || 0) > 0) {
      const R = r + 9;
      ctx.save();
      ctx.strokeStyle = 'rgba(92,66,40,0.95)';
      ctx.lineWidth = 3.2;
      ctx.beginPath(); ctx.arc(s.x, s.y, R, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 2.4;
      for (let k = 0; k < 6; k++) {
        const a = gameTime * 0.7 + k * Math.PI / 3;
        ctx.beginPath();
        ctx.moveTo(s.x + Math.cos(a) * R, s.y + Math.sin(a) * R);
        ctx.lineTo(s.x + Math.cos(a + 0.35) * (R * 0.5), s.y - R * 0.8 + Math.sin(a + 0.35) * 3);
        ctx.stroke();
      }
      drawLeaf(s.x - R * 0.7, s.y - R * 0.5, -0.6, 8, '#5f8b4c');
      drawLeaf(s.x + R * 0.7, s.y - R * 0.5, Math.PI + 0.6, 8, '#5f8b4c');
      ctx.restore();
    }
    // V1.74 场景负面状态表现：冻结冰壳 / 灼烧火苗 / 霜寒减速
    if ((squad.freezeT || 0) > 0) {
      const R = r + 5;
      ctx.save();
      ctx.fillStyle = 'rgba(170,226,255,0.26)';
      ctx.strokeStyle = 'rgba(226,248,255,0.9)';
      ctx.lineWidth = 2;
      const sz = R * 1.05;
      ctx.beginPath(); ctx.roundRect(s.x - sz, s.y - sz, sz * 2, sz * 2, 7); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = 'rgba(238,252,255,0.75)'; ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(s.x - sz * 0.5, s.y - sz); ctx.lineTo(s.x - sz * 0.1, s.y - sz * 0.2); ctx.lineTo(s.x + sz * 0.3, s.y - sz);
      ctx.moveTo(s.x - sz * 0.6, s.y + sz * 0.4); ctx.lineTo(s.x + sz * 0.1, s.y + sz * 0.1); ctx.lineTo(s.x + sz * 0.5, s.y + sz * 0.7);
      ctx.stroke();
      ctx.restore();
    }
    // V1.79 麻痹：身上跳出蓝色电弧 + 停顿标记
    if ((squad.paralyzeT || 0) > 0) {
      ctx.save();
      ctx.strokeStyle = `rgba(160,215,255,${(0.55 + 0.35 * Math.abs(Math.sin(gameTime * 34))).toFixed(3)})`;
      ctx.lineWidth = 2;
      const R = r + 5;
      for (let k = 0; k < 3; k++) {
        const a = gameTime * 6 + k * 2.1 + i;
        const x0 = s.x + Math.cos(a) * R, y0 = s.y + Math.sin(a) * R * 0.9;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x0 + Math.cos(a + 1.2) * 5, y0 + Math.sin(a + 1.2) * 5);
        ctx.lineTo(x0 + Math.cos(a + 0.4) * 11, y0 + Math.sin(a + 0.4) * 11);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(200,235,255,0.9)';
      ctx.font = 'bold 12px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('麻痹', s.x, s.y - r - 16);
      ctx.restore();
    }
    // V1.83 玩家负面表现：灼烧（身上带火）/ 霜寒（冰蓝外衣 + 小冰晶）/ 咬伤（一圈向下小箭头，与冰蓝区分）
    if ((squad.burnT || 0) > 0) {
      ctx.save();
      const bg = ctx.createRadialGradient(s.x, s.y, r * 0.2, s.x, s.y, r * 1.5);
      bg.addColorStop(0, 'rgba(255,150,60,0.24)');
      bg.addColorStop(1, 'rgba(255,90,30,0)');
      ctx.fillStyle = bg;
      ctx.beginPath(); ctx.arc(s.x, s.y, r * 1.5, 0, Math.PI * 2); ctx.fill();
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 4; k++) {
        const ph = (gameTime * 2.4 + k * 0.25 + i * 0.2) % 1;
        const fx = s.x + Math.sin(gameTime * 6 + k * 2.1) * r * 0.62;
        const fy = s.y + r * 0.25 - ph * r * 1.35;
        ctx.fillStyle = `rgba(255,${120 + k * 28},50,${(0.55 * (1 - ph)).toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(fx, fy, 2.8 * (1 - ph * 0.5), 4.8 * (1 - ph * 0.5), 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
    }
    if ((squad.frostT || 0) > 0 && (squad.frostStacks || 0) > 0) {
      const k = Math.min(1, (squad.frostStacks || 0) / 3);
      ctx.save();
      // V1.85 霜寒减速表现重做：去掉整圈霜环（之前像护盾）→ 身体冰蓝罩衣 + 脚下薄霜裂纹 + 肩侧冰棱 + 下飘冰晶
      const g = ctx.createRadialGradient(s.x, s.y - r * 0.1, r * 0.12, s.x, s.y, r * 1.18);
      g.addColorStop(0, `rgba(170,230,255,${(0.20 + 0.16 * k).toFixed(3)})`);
      g.addColorStop(0.65, `rgba(120,200,255,${(0.12 + 0.10 * k).toFixed(3)})`);
      g.addColorStop(1, 'rgba(100,180,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(s.x, s.y, r * 1.18, 0, Math.PI * 2); ctx.fill();
      // 脚下薄霜（扁椭圆霜层 + 裂纹，不是空心圆环）
      ctx.fillStyle = `rgba(190,235,255,${(0.16 + 0.12 * k).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(s.x, s.y + r * 0.82, r * (1.02 + 0.08 * k), r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(225,248,255,${(0.30 + 0.18 * k).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      for (let c = 0; c < 3; c++) {
        const a = c * 2.1 + i * 0.4;
        ctx.beginPath();
        ctx.moveTo(s.x + Math.cos(a) * r * 0.25, s.y + r * 0.82 + Math.sin(a) * r * 0.06);
        ctx.lineTo(s.x + Math.cos(a + 0.2) * r * (0.75 + 0.1 * k), s.y + r * 0.82 + Math.sin(a + 0.2) * r * 0.2);
        ctx.stroke();
      }
      // 从身体两侧向下飘落的冰晶碎屑（明确是「被冻慢」的状态，而不是环绕护盾）
      const shards = 5 + Math.round(k * 3);
      ctx.fillStyle = `rgba(224,246,255,${(0.55 + 0.28 * k).toFixed(3)})`;
      for (let q = 0; q < shards; q++) {
        const ph = (gameTime * 0.9 + q * 0.23 + i * 0.17) % 1;
        const side = q % 2 ? 1 : -1;
        const sx = s.x + side * r * (0.55 + 0.45 * ((q * 0.37) % 1)) + Math.sin(gameTime * 2.2 + q * 1.7) * r * 0.12;
        const sy = s.y - r * 0.9 + ph * r * 1.85;
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(ph * 2.2 + q);
        ctx.beginPath(); ctx.moveTo(0, -4.2); ctx.lineTo(2, 0); ctx.lineTo(0, 4.2); ctx.lineTo(-2, 0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      // 肩侧小冰棱
      ctx.strokeStyle = `rgba(210,245,255,${(0.5 + 0.3 * k).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      for (const sd of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(s.x + sd * r * 0.72, s.y - r * 0.32);
        ctx.lineTo(s.x + sd * r * 1.02, s.y - r * 0.78);
        ctx.lineTo(s.x + sd * r * 0.8, s.y - r * 0.1);
        ctx.stroke();
      }
      ctx.restore();
    }
    if ((squad.mimicStacks || 0) > 0) {
      // V1.83 咬伤（宝箱怪减速）：身边一圈向下的小箭头（琥珀色，与霜寒冰蓝区分），层数越高越明显
      const st = Math.min(MIMIC_CFG.stackMax, squad.mimicStacks || 0);
      const al = 0.42 + 0.12 * st;
      ctx.save();
      ctx.strokeStyle = `rgba(224,168,107,${al.toFixed(3)})`;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      const n = 10;
      for (let q = 0; q < n; q++) {
        const a = (Math.PI * 2 / n) * q + i * 0.25;
        const ph = (gameTime * 1.5 + q * 0.13) % 1;            // 0→1：向下坠落并淡出
        const ax = s.x + Math.cos(a) * (r + 8), ay = s.y + Math.sin(a) * (r + 8) * 0.9 - 3 + ph * 6;
        ctx.globalAlpha = al * (0.35 + 0.65 * (1 - ph));
        ctx.beginPath();
        ctx.moveTo(ax - 3.2, ay - 2.4);
        ctx.lineTo(ax, ay + 1.6);
        ctx.lineTo(ax + 3.2, ay - 2.4);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (squad.shield > 0) {
      // V1.64 美术：护盾环改为「底环 + 三段旋转亮弧」；亮度随剩余护盾比例变化
      const sr = r + 4;
      const sk = squad.shieldMax > 0 ? Math.max(0.25, Math.min(1, squad.shield / squad.shieldMax)) : 1;
      ctx.save();
      ctx.strokeStyle = `rgba(126,224,255,${(0.35 + 0.35 * sk).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(s.x, s.y, sr, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(214,248,255,0.85)';
      ctx.lineWidth = 2.3;
      for (let k = 0; k < 3; k++) {
        const a0 = gameTime * 1.6 + k * (Math.PI * 2 / 3);
        ctx.beginPath(); ctx.arc(s.x, s.y, sr + 1.2, a0, a0 + 0.5); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(126,224,255,0.22)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(s.x, s.y, sr + 3.2, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    } else if (squad.invulnT > 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s.x, s.y, r + 4, 0, Math.PI * 2); ctx.stroke();
    }

    // 血条共享：所有小兵显示同一份队伍血池
    const pb = playerOverheadBars(s);
    drawBar(pb.hp.x + pb.hp.w / 2, pb.hp.y, pb.hp.w, pb.hp.h, pb.hp.ratio, '#6f6');
    // V1.65：护盾条（蓝色）叠在绿色血条正上方（有护盾上限才画）
    if (pb.shield) drawBar(pb.shield.x + pb.shield.w / 2, pb.shield.y, pb.shield.w, pb.shield.h, pb.shield.ratio, '#7fd8ff');
  });

  // 局内显示玩家名称（双人时由调用方传对方的名字，见 drawAllPlayers）
  if (soldiers.length) {
    const nm = nameOverride || playerName();
    const s = soldiers[0];
    const ny = s.y - r - 30;
    ctx.textAlign = 'center';
    ctx.font = 'bold 11px sans-serif';
    const nmW = ctx.measureText(nm).width;
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(nm, s.x, ny);
    ctx.fillStyle = '#9fe0ff';
    ctx.fillText(nm, s.x, ny);
    // V1.67：冲锋者易伤层数（名字右侧小标签）
    if ((squad.chargeVulnStacks || 0) > 0) {
      const tag = '易伤×' + squad.chargeVulnStacks;
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'left';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.strokeText(tag, s.x + nmW / 2 + 4, ny);
      ctx.fillStyle = '#ffb070';
      ctx.fillText(tag, s.x + nmW / 2 + 4, ny);
      ctx.textAlign = 'center';
      ctx.font = 'bold 11px sans-serif';
    }
    ctx.lineWidth = 1;
  }
}

// 画全部玩家（V1.37）：单人局就是原来的 drawSoldiers()；
// 双人时逐个切槽位画 —— 每名玩家的手持武器、护盾、血条都取他自己那份 build。
function drawAllPlayers() {
  if (players.length <= 1) { drawSoldiers(); return; }
  const prev = activePlayer;
  for (const p of players) {
    switchTo(p);
    drawSoldiers(p.name || undefined);
    switchTo(prev);
  }
}

// 飞剑贯穿斩痕：只保留短促剑光，禁止留下圆形光团。
function spawnSwordSlash(x, y, ang) {
  swordSlashes.push({ x, y, ang, t: 0.2, life: 0.2, expiresAt: performance.now() + 200 });
  if (swordSlashes.length > 60) swordSlashes.shift();
}
function updateSwordSlashes(now = performance.now()) {
  for (const s of swordSlashes) s.t = Math.max(0, (s.expiresAt - now) / 1000);
  swordSlashes = swordSlashes.filter(s => s.t > 0);
}
function updateSwordQiFx(now = performance.now()) {
  for (const q of swordQiFx) q.t = Math.max(0, (q.expiresAt - now) / 1000);
  swordQiFx = swordQiFx.filter(q => q.t > 0);
}
function drawSwordSlashes() {
  // 后台页面可能暂停 requestAnimationFrame，恢复绘制时也按实时时钟检查过期。
  updateSwordSlashes();
  if (!swordSlashes.length) return;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const s of swordSlashes) {
    const k = s.t / s.life;                      // 1 → 0
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.ang);
    const L = 15 + 26 * (1 - k);
    const g = ctx.createLinearGradient(-L, 0, L, 0);
    g.addColorStop(0, 'rgba(190,235,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,' + (0.85 * k).toFixed(3) + ')');
    g.addColorStop(1, 'rgba(190,235,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-L, 0); ctx.lineTo(0, -2.8 * k); ctx.lineTo(L, 0); ctx.lineTo(0, 2.8 * k);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// 飞剑剑身：剑气光晕 + 速度拖尾 + 残影 + 剑刃 / 剑脊 / 护手 / 剑柄 / 剑首
function drawSwordBlade(b, sizeMul, enchant) {
  const sc = sizeMul || 1;
  const fast = Math.min(1, (b.spd || 0) / 380);          // 0~1：速度归一化，拖尾与残影都跟着它变化
  const roll = Math.min(0.28, (b.turn || 0) * 0.3);      // 急转侧倾（压窄剑身），像真的在拐弯
  // V1.57：协同「金雷竹剑 / 火焰刀」的剑身配色与特效；V1.79b 增加「寒霜剑」冰蓝特效
  const ench = enchant || null;
  const lit = ench === 'lightning', hot = ench === 'fire', frost = ench === 'frost';
  const glowIn = hot ? 'rgba(255,168,88,' : (lit ? 'rgba(168,234,255,' : (frost ? 'rgba(200,242,255,' : 'rgba(190,235,255,'));
  const glowOut = hot ? 'rgba(255,110,40,0)' : (lit ? 'rgba(110,195,255,0)' : (frost ? 'rgba(120,210,255,0)' : 'rgba(120,200,255,0)'));

  // 剑身轮廓（剑尖朝 +x）
  const body = () => {
    ctx.beginPath();
    ctx.moveTo(17, 0); ctx.lineTo(6, -2.6); ctx.lineTo(-8.5, -2.2);
    ctx.lineTo(-11, 0); ctx.lineTo(-8.5, 2.2); ctx.lineTo(6, 2.6);
    ctx.closePath();
  };

  ctx.save();
  ctx.translate(b.x, b.y);
  if (sc !== 1) ctx.scale(sc, sc);      // 巨剑术：整体放大（剑气、拖尾、剑身一起变大）

  // 护身剑阵激活：剑身外圈闪一下
  if (b.guardT > 0) {
    const gk = b.guardT / 0.3;
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(150,230,255,' + (0.55 * gk).toFixed(3) + ')';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, 12 + 10 * (1 - gk), 0, Math.PI * 2); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }

  // 剑气光晕：飞得越快越亮
  ctx.globalCompositeOperation = 'lighter';
  const gr = (ench ? 18 : 16) + 14 * fast;
  const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, gr);
  glow.addColorStop(0, glowIn + ((ench ? 0.26 : 0.20) + 0.28 * fast).toFixed(3) + ')');
  glow.addColorStop(1, glowOut);
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, gr, 0, Math.PI * 2); ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  ctx.rotate(b.ang);

  // 速度拖尾：长度与亮度随手速变化，慢速回收时几乎看不到
  const tl = 20 + 48 * fast;
  const trail = ctx.createLinearGradient(-tl, 0, 2, 0);
  if (hot) {
    trail.addColorStop(0, 'rgba(255,120,40,0)');
    trail.addColorStop(0.6, 'rgba(255,150,70,' + (0.10 + 0.18 * fast).toFixed(3) + ')');
    trail.addColorStop(1, 'rgba(255,225,170,' + (0.28 + 0.32 * fast).toFixed(3) + ')');
  } else if (lit) {
    trail.addColorStop(0, 'rgba(110,200,255,0)');
    trail.addColorStop(0.6, 'rgba(150,220,255,' + (0.10 + 0.18 * fast).toFixed(3) + ')');
    trail.addColorStop(1, 'rgba(220,246,255,' + (0.28 + 0.32 * fast).toFixed(3) + ')');
  } else if (frost) {
    trail.addColorStop(0, 'rgba(120,210,255,0)');
    trail.addColorStop(0.6, 'rgba(180,236,255,' + (0.12 + 0.20 * fast).toFixed(3) + ')');
    trail.addColorStop(1, 'rgba(244,252,255,' + (0.32 + 0.34 * fast).toFixed(3) + ')');
  } else {
    trail.addColorStop(0, 'rgba(150,215,255,0)');
    trail.addColorStop(0.6, 'rgba(180,228,255,' + (0.08 + 0.16 * fast).toFixed(3) + ')');
    trail.addColorStop(1, 'rgba(216,242,255,' + (0.26 + 0.30 * fast).toFixed(3) + ')');
  }
  ctx.fillStyle = trail;
  ctx.beginPath();
  ctx.moveTo(2, -3.4); ctx.lineTo(-tl, -0.7); ctx.lineTo(-tl, 0.7); ctx.lineTo(2, 3.4);
  ctx.closePath(); ctx.fill();

  // 残影：高速滑行时身后拖两道淡影，强化「惯性」
  if (fast > 0.45) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = hot ? '#ffc27a' : (lit ? '#c9f0ff' : (frost ? '#e8fbff' : '#bfe8ff'));
    for (let k = 1; k <= 2; k++) {
      ctx.globalAlpha = (0.16 / k) * fast;
      ctx.save();
      ctx.translate(-k * (9 + 16 * fast), 0);
      ctx.scale(0.95, 1 - roll);
      body(); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  // 剑身本体
  ctx.save();
  ctx.scale(1, 1 - roll);
  // V1.59：剑身渐变按「普通 / 闪电 / 火焰 / 寒霜」套缓存（所有飞剑共用）
  const blade = cachedGradient(ctx, hot ? 'swordBlade|fire' : (lit ? 'swordBlade|lightning' : (frost ? 'swordBlade|frost' : 'swordBlade|normal')), (c) => {
    const g = c.createLinearGradient(-11, -3, 10, 3);
    if (hot) { g.addColorStop(0, '#ffb769'); g.addColorStop(0.42, '#fff7e6'); g.addColorStop(1, '#ff9d4a'); }
    else if (lit) { g.addColorStop(0, '#7fc8f2'); g.addColorStop(0.42, '#ffffff'); g.addColorStop(1, '#c9eeff'); }
    else if (frost) { g.addColorStop(0, '#8fd4ff'); g.addColorStop(0.42, '#ffffff'); g.addColorStop(1, '#e8fbff'); }
    else { g.addColorStop(0, '#9ecbe8'); g.addColorStop(0.42, '#ffffff'); g.addColorStop(1, '#dff3ff'); }
    return g;
  });
  body();
  ctx.fillStyle = blade;
  ctx.fill();
  ctx.strokeStyle = hot ? 'rgba(150,55,15,0.85)' : (lit ? 'rgba(40,110,170,0.85)' : (frost ? 'rgba(36,110,160,0.85)' : 'rgba(86,146,186,0.8)'));
  ctx.lineWidth = 1;
  ctx.stroke();
  // 剑脊高光
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(-7, 0); ctx.stroke();
  // 剑尖
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.arc(14.5, 0, 1.5, 0, Math.PI * 2); ctx.fill();
  // 护手
  ctx.strokeStyle = hot ? '#d07a3a' : (lit ? '#5b9cc9' : (frost ? '#8fd4ff' : '#74a9cd'));
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(-9, -5.4); ctx.quadraticCurveTo(-11.6, 0, -9, 5.4); ctx.stroke();
  // 剑柄与缠绳
  ctx.strokeStyle = hot ? '#6e3a1f' : (lit ? '#3d5d7a' : (frost ? '#3c6b8c' : '#4d6f8c'));
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(-10.5, 0); ctx.lineTo(-17, 0); ctx.stroke();
  ctx.strokeStyle = 'rgba(190,225,245,0.7)';
  ctx.lineWidth = 1;
  for (let k = 0; k < 2; k++) {
    const hx = -12 - k * 2.4;
    ctx.beginPath(); ctx.moveTo(hx, -1.2); ctx.lineTo(hx, 1.2); ctx.stroke();
  }
  // 剑首宝石
  ctx.fillStyle = hot ? '#ffb347' : (lit ? '#9de0ff' : (frost ? '#e8fbff' : '#bfe8ff'));
  ctx.beginPath(); ctx.arc(-18, 0, 1.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  // V1.57 协同特效：金雷竹剑的电流 / 火焰刀的火焰（确定性伪随机，不消耗游戏随机流）
  if (lit) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ph0 = gameTime * 18 + (b.bob || 0);
    for (let k = 0; k < 2; k++) {
      const ph = ph0 + k * 2.1;
      ctx.strokeStyle = k === 0 ? 'rgba(200,244,255,0.9)' : 'rgba(130,215,255,0.75)';
      ctx.lineWidth = k === 0 ? 1.4 : 1;
      ctx.beginPath();
      for (let i = 0; i <= 5; i++) {
        const x = -12 + i * (27 / 5);
        const y = Math.sin(ph + i * 1.7) * 3.2 * (i % 2 ? 1 : -1) * (0.5 + 0.5 * Math.abs(Math.sin(ph * 0.7 + i)));
        if (i === 0) ctx.moveTo(x, y * 0.4); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(220,248,255,0.9)';
    ctx.beginPath(); ctx.arc(15 + Math.sin(gameTime * 21) * 1.5, Math.cos(gameTime * 17) * 2, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else if (hot) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 拖在剑尾与剑身上的火舌
    for (let k = 0; k < 3; k++) {
      const ph = gameTime * 12 + (b.bob || 0) * 2 + k * 1.9;
      const fx = -13 - k * 4 + Math.sin(ph) * 1.5;
      const fy = (k - 1) * 2.6 + Math.sin(ph * 1.3) * 1.4;
      const len = 8 + k * 2 + Math.sin(ph * 0.9) * 2;
      const fl = ctx.createLinearGradient(fx, fy, fx - len, fy);
      fl.addColorStop(0, 'rgba(255,232,160,0.85)');
      fl.addColorStop(0.5, 'rgba(255,150,60,0.55)');
      fl.addColorStop(1, 'rgba(255,80,30,0)');
      ctx.fillStyle = fl;
      ctx.beginPath();
      ctx.moveTo(fx + 2, fy - 2.6);
      ctx.quadraticCurveTo(fx - len * 0.5, fy - 3 + Math.sin(ph) * 1.5, fx - len, fy + Math.sin(ph * 1.4) * 1.5);
      ctx.quadraticCurveTo(fx - len * 0.5, fy + 3 + Math.cos(ph) * 1.5, fx + 2, fy + 2.6);
      ctx.closePath(); ctx.fill();
    }
    // 火星
    for (let k = 0; k < 3; k++) {
      const kk = (gameTime * 1.7 + k * 0.33 + (b.bob || 0)) % 1;
      ctx.globalAlpha = (1 - kk) * 0.8;
      ctx.fillStyle = '#ffd27a';
      ctx.beginPath(); ctx.arc(-10 - kk * 22, Math.sin(kk * 9 + k) * 4, 1.3 * (1 - kk * 0.5), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  } else if (frost) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 冰晶碎屑拖尾
    for (let k = 0; k < 3; k++) {
      const kk = (gameTime * 1.3 + k * 0.29 + (b.bob || 0)) % 1;
      const fx = -8 - kk * 24;
      const fy = Math.sin(kk * 8 + k * 2.1) * 5;
      ctx.globalAlpha = (1 - kk) * 0.85;
      ctx.fillStyle = k === 1 ? '#ffffff' : '#bfeaff';
      ctx.beginPath();
      ctx.moveTo(fx, fy - 2.2); ctx.lineTo(fx + 2.4, fy); ctx.lineTo(fx, fy + 2.2); ctx.lineTo(fx - 2.4, fy);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
}

// V1.61：镰刀单独成层画在「角色下层」（见 render()），这样体型叠得很大时也不会把角色挡住。
// 同时按刀身与角色的重叠程度略微降低不透明度，保证大镰刀从角色身后扫过时角色仍然清晰。
function drawScythes() {
  summons.forEach(s => {
    if (s.type !== 'scythe') return;
    const def = SUMMON_DEFS.scythe;
    const cnt = def.baseCount + s.extraCount;
    const size = def.size * (s.sizeMul || 1);
    const rad = def.orbitRadius;                    // 与伤害判定一致：环半径固定
    const anchor = scytheAnchor();
    const enchant = s.enchant || null;              // V1.56：协同「紫电雷镰 / 烈焰镰」的刀刃特效
    const visR = size * 1.36;
    const inner = rad - visR;                       // 刀身内侧到锚点的最近距离
    const alpha = inner < 34 ? Math.max(0.55, 1 - (34 - inner) / 70) : 1;
    for (let i = 0; i < cnt; i++) {
      const a = (s.orbitAngle || 0) + (Math.PI * 2 / cnt) * i;
      const bx = anchor.x + Math.cos(a) * rad;
      const by = anchor.y + Math.sin(a) * rad;
      ctx.save();
      ctx.globalAlpha = alpha;
      // V1.57：挥砍残影改为两层渐变圆弧（外淡内亮），颜色随协同 / 进化切换
      const trailCol = enchant === 'lightning' ? '157,224,255' : enchant === 'fire' ? '255,157,92' : enchant === 'frost' ? '190,238,255' : (s.evolved ? '239,180,214' : '160,218,196');
      ctx.lineCap = 'round';
      ctx.strokeStyle = `rgba(${trailCol},0.16)`; ctx.lineWidth = 14;
      ctx.beginPath(); ctx.arc(anchor.x, anchor.y, rad, a - 0.95, a); ctx.stroke();
      ctx.strokeStyle = `rgba(${trailCol},0.32)`; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(anchor.x, anchor.y, rad, a - 0.7, a); ctx.stroke();
      // V1.57：刀杆重画 —— 深色描边 + 金属杆 + 高光 + 握把缠绳 + 末端配重
      const sx0 = bx - Math.cos(a) * 26, sy0 = by - Math.sin(a) * 26;
      const sx1 = bx + Math.cos(a) * 3, sy1 = by + Math.sin(a) * 3;
      const shaftCol = enchant === 'fire' ? '#7a3a22' : enchant === 'lightning' ? '#2f5170' : enchant === 'frost' ? '#375d7a' : (s.evolved ? '#5d3350' : '#35504b');
      const shaftHi = enchant === 'fire' ? '#c27a45' : enchant === 'lightning' ? '#7fb4d8' : enchant === 'frost' ? '#a9dcff' : (s.evolved ? '#9a6a88' : '#6f9a8d');
      ctx.strokeStyle = 'rgba(8,18,20,0.75)'; ctx.lineWidth = 6.5;
      ctx.beginPath(); ctx.moveTo(sx0, sy0); ctx.lineTo(sx1, sy1); ctx.stroke();
      ctx.strokeStyle = shaftCol; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(sx0, sy0); ctx.lineTo(sx1, sy1); ctx.stroke();
      ctx.strokeStyle = shaftHi; ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx0 + Math.sin(a) * 1.2, sy0 - Math.cos(a) * 1.2);
      ctx.lineTo(sx1 + Math.sin(a) * 1.2, sy1 - Math.cos(a) * 1.2);
      ctx.stroke();
      // 握把缠绳（3 道短横纹）
      ctx.strokeStyle = 'rgba(12,26,28,0.6)'; ctx.lineWidth = 1.4;
      for (let k = 0; k < 3; k++) {
        const tt = 0.12 + k * 0.14;
        const gx = sx0 + (sx1 - sx0) * tt, gy = sy0 + (sy1 - sy0) * tt;
        ctx.beginPath();
        ctx.moveTo(gx + Math.sin(a) * 2.2, gy - Math.cos(a) * 2.2);
        ctx.lineTo(gx - Math.sin(a) * 2.2, gy + Math.cos(a) * 2.2);
        ctx.stroke();
      }
      // 末端配重
      ctx.fillStyle = enchant === 'fire' ? '#ffb067' : enchant === 'lightning' ? '#a9e4ff' : enchant === 'frost' ? '#e8fbff' : (s.evolved ? '#efb4d6' : '#a6d8c9');
      ctx.beginPath(); ctx.arc(sx0, sy0, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = alpha;
      drawScytheBlade(bx, by, a, size, s.evolved, enchant);
      ctx.restore();
    }
  });
}

// 飞剑（画在角色上层）
function drawSummons() {
  summons.forEach(s => {
    if (s.type !== 'sword') return;
    const ench = s.enchant || null;
    (s.blades || []).forEach(b => drawSwordBlade(b, s.sizeMul || 1, ench));
    // V1.57 万剑：剑冢化成的临时飞剑（半透明 + 无协同特效，10s 后消散）
    if (s.tempBlades && s.tempBlades.length) {
      ctx.save();
      ctx.globalAlpha = 0.82;
      s.tempBlades.forEach(b => drawSwordBlade(b, s.sizeMul || 1, null));
      ctx.restore();
    }
  });
}

// 镰刀刀刃（V1.35 重画 / V1.57 再优化）：月牙刀身（金属渐变 + 外刃高光 + 收尖），沿轨道切线展开，
// 看上去像在「横扫」；V1.57 放大刀身层次、加连接箍，并为紫电雷镰 / 烈焰镰加上电流 / 火焰特效。
function drawScytheBlade(bx, by, a, size, evolved, enchant) {
  let steelHi = evolved ? '#ffe6f6' : '#f2fffa';
  let steelMid = evolved ? '#e39ac9' : '#9bdcc4';
  let steelLo = evolved ? '#7d3f68' : '#2f5c52';
  let edge = evolved ? 'rgba(120,40,95,0.75)' : 'rgba(22,52,48,0.75)';
  let guardCol = evolved ? '#a8648e' : '#5f8f82';
  let glowCol = evolved ? '239,180,214' : '160,226,210';
  if (enchant === 'lightning') { steelHi = '#f4fbff'; steelMid = '#9fdcff'; steelLo = '#2f6f9c'; edge = 'rgba(30,80,130,0.8)'; guardCol = '#6fb4de'; glowCol = '157,224,255'; }
  else if (enchant === 'fire') { steelHi = '#fff3d6'; steelMid = '#ffab5e'; steelLo = '#a23a1f'; edge = 'rgba(110,35,15,0.8)'; guardCol = '#d68a4f'; glowCol = '255,160,80'; }
  else if (enchant === 'frost') { steelHi = '#f6fdff'; steelMid = '#b7e6ff'; steelLo = '#2f7fb4'; edge = 'rgba(25,80,120,0.8)'; guardCol = '#8fd4ff'; glowCol = '190,238,255'; }
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(a + Math.PI / 2);                     // +x 指向刀刃展开方向（轨道切线）
  const R = size * 1.36, r = size * 0.55;
  // 刀身光晕
  ctx.shadowColor = `rgba(${glowCol},0.85)`;
  ctx.shadowBlur = enchant ? 14 : (evolved ? 10 : 6);
  // 月牙刀身：外缘大弧 + 内缘小弧，两端自然收成尖
  ctx.beginPath();
  ctx.arc(0, 0, R, -1.32, 1.32);
  ctx.arc(0, 0, r, 1.06, -1.06, true);
  ctx.closePath();
  // V1.59：刀身渐变按「配色 + 半径」缓存（同一套镰刀共享）
  const g = cachedGradient(ctx, `scytheBlade|${steelHi}|${steelMid}|${steelLo}|${R}`, (c) => {
    const gr = c.createLinearGradient(0, -R, 0, R);
    gr.addColorStop(0, steelHi); gr.addColorStop(0.5, steelMid); gr.addColorStop(1, steelLo);
    return gr;
  });
  ctx.fillStyle = g; ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = edge; ctx.lineWidth = 1.3; ctx.stroke();
  // 内收暗面（贴内弧，让月牙有厚度）
  ctx.beginPath();
  ctx.arc(0, 0, r + 1.8, 1.02, -1.02, true);
  ctx.strokeStyle = 'rgba(10,28,30,0.28)'; ctx.lineWidth = 2.2; ctx.stroke();
  // 外刃高光（一条亮线，强化「锋利」）
  ctx.beginPath();
  ctx.arc(0, 0, R - 1.3, -1.0, 1.0);
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6; ctx.stroke();
  // 刀尖亮点
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.beginPath(); ctx.arc(Math.cos(-1.28) * R, Math.sin(-1.28) * R, 1.3, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(Math.cos(1.28) * R, Math.sin(1.28) * R, 1.3, 0, Math.PI * 2); ctx.fill();
  // 连接箍（刀杆与刀刃的接点）
  ctx.fillStyle = guardCol;
  ctx.beginPath(); ctx.ellipse(0, 0, 4.2, 3.2, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(10,25,28,0.6)'; ctx.lineWidth = 1; ctx.stroke();
  // V1.57 协同特效：紫电雷镰的电流 / 烈焰镰的火焰
  if (enchant === 'lightning') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 2; k++) {
      const ph = gameTime * 20 + bx * 0.06 + k * 2.3;
      ctx.strokeStyle = k === 0 ? 'rgba(210,246,255,0.9)' : 'rgba(130,215,255,0.75)';
      ctx.lineWidth = k === 0 ? 1.4 : 1;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const aa = -0.9 + i * 0.45;
        const rr = R - 1 + ((i % 2) ? 0.8 : -0.8) * (1.4 + Math.abs(Math.sin(ph + i)) * 1.2);
        if (i === 0) ctx.moveTo(Math.cos(aa) * rr, Math.sin(aa) * rr);
        else ctx.lineTo(Math.cos(aa + 0.1 * Math.sin(ph + i)) * rr, Math.sin(aa + 0.1 * Math.sin(ph + i)) * rr);
      }
      ctx.stroke();
    }
    ctx.restore();
  } else if (enchant === 'fire') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 3; k++) {
      const aa = -0.7 + k * 0.7;
      const ph = gameTime * 13 + bx * 0.05 + k * 2.1;
      const bxr = Math.cos(aa) * (R + 1), byr = Math.sin(aa) * (R + 1);
      const fl = 4 + Math.abs(Math.sin(ph)) * 4;
      const flg = ctx.createLinearGradient(bxr, byr, bxr + Math.cos(aa) * fl, byr + Math.sin(aa) * fl);
      flg.addColorStop(0, 'rgba(255,235,170,0.85)');
      flg.addColorStop(0.55, 'rgba(255,150,60,0.6)');
      flg.addColorStop(1, 'rgba(255,80,30,0)');
      ctx.fillStyle = flg;
      ctx.beginPath();
      ctx.moveTo(Math.cos(aa - 0.2) * R, Math.sin(aa - 0.2) * R);
      ctx.quadraticCurveTo(Math.cos(aa - 0.08) * (R + fl), Math.sin(aa - 0.08) * (R + fl), Math.cos(aa) * (R + fl + 2), Math.sin(aa) * (R + fl + 2));
      ctx.quadraticCurveTo(Math.cos(aa + 0.1) * (R + fl), Math.sin(aa + 0.1) * (R + fl), Math.cos(aa + 0.2) * R, Math.sin(aa + 0.2) * R);
      ctx.closePath(); ctx.fill();
    }
    // 上升火星
    for (let k = 0; k < 2; k++) {
      const kk = (gameTime * 1.6 + k * 0.5 + bx * 0.03) % 1;
      ctx.globalAlpha = (1 - kk) * 0.8;
      ctx.fillStyle = '#ffd27a';
      ctx.beginPath(); ctx.arc((k ? 1 : -1) * 6 + Math.sin(kk * 8 + k) * 2, -6 - kk * 14, 1.4 * (1 - kk * 0.4), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  } else if (enchant === 'frost') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    // 刃口寒霜碎晶
    for (let k = 0; k < 3; k++) {
      const ph = gameTime * 2.2 + k * 1.7 + bx * 0.04;
      const aa = -0.75 + k * 0.72;
      const rr = R + 4 + Math.sin(ph) * 2.5;
      const px = Math.cos(aa) * rr, py = Math.sin(aa) * rr;
      ctx.globalAlpha = 0.55 + 0.35 * Math.abs(Math.sin(ph * 1.3));
      ctx.fillStyle = '#e9fcff';
      ctx.beginPath();
      ctx.moveTo(px, py - 3); ctx.lineTo(px + 2, py); ctx.lineTo(px, py + 3); ctx.lineTo(px - 2, py);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

function drawPet() {
  if (!pet) return;
  const p = petPos();
  const star = pet.star || 1;

  // 地面阴影
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(p.x, p.y + 17, 11, 4, 0, 0, Math.PI * 2); ctx.fill();

  // 3★ 起带上星级光环，5★ 更亮
  if (star >= 3) {
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 30);
    const a = star >= 5 ? 0.34 : 0.22;
    glow.addColorStop(0, `rgba(255,213,79,${a})`);
    glow.addColorStop(1, 'rgba(255,213,79,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(p.x, p.y, 30, 0, Math.PI * 2); ctx.fill();
    // 环绕星点
    for (let i = 0; i < star; i++) {
      const ang = gameTime * 1.6 + i * (Math.PI * 2 / star);
      ctx.fillStyle = 'rgba(255,236,150,0.9)';
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(ang) * 20, p.y + Math.sin(ang) * 12, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  drawPetModel(ctx, p.x, p.y, 11, gameTime, pet.type, { flash: pet.flashT > 0, stage: petStage(pet) });

  // 技能能量条（V1.28 充能制）：局内选中技能后才显示，攒满即放
  if (pet.skillPick) {
    const w = 26, h = 3, x = p.x - w / 2, y = p.y + 24;
    const pct = Math.min(1, (pet.energy || 0) / PET_DEV_CFG.chargeMax);
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = pct >= 1 ? '#fff3b0' : 'rgba(120,220,255,0.85)';
    ctx.fillRect(x, y, w * pct, h);
  }
}
