// ==================== 角色外观 · 装备特写 · 预览台（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：角色外观常量（CHAR_FUR / CHAR_CLOTH / CHAR_HAT / CHAR_EYE / CHAR_SIZE / CHAR_SPECIES）、宠物模型（drawPetModel / drawPetEvolvedDecor / petStage）与角色绘制
//      （characterPose / drawCharacter / drawHoldWeapon / drawCowCharacter / drawHat / shadeHex）、装备特写（gearTint / drawArmorModel / trinketShapeOf /
//      drawTrinketModel / drawGearSolo）以及首页预览台（CHAR_PREVIEWS / renderCharPreviews / renderGearPreviews / renderPetPreviews / charPreviewLoop）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：纯绘制、只读世界；新配色 / 新物种 / 新装备外观改这里。charPreviewLoop 的启动调用仍在 js/game.js 末尾。

// ==================== 角色外观（首页预览与局内共用） ====================
const CHAR_FUR = [
  { name: '天蓝', color: '#4da3ff', dark: '#2c6bb0' },
  { name: '烈焰', color: '#ff6b6b', dark: '#c0392b' },
  { name: '青草', color: '#5fd07a', dark: '#2e8b4f' },
  { name: '暖阳', color: '#ffd166', dark: '#c9a227' },
  { name: '幻紫', color: '#b07cf0', dark: '#7d4fc0' },
  { name: '暗影', color: '#5a5a6e', dark: '#33333f' },
];

const CHAR_CLOTH = [
  { name: '战术蓝', color: '#3a7bd5' },
  { name: '暗红', color: '#c0392b' },
  { name: '军绿', color: '#4a7c3f' },
  { name: '沙黄', color: '#d4a017' },
  { name: '雪白', color: '#e8e8e8' },
  { name: '夜黑', color: '#22222a' },
];

const CHAR_HAT = [{ name: '无' }, { name: '头盔' }, { name: '头巾' }, { name: '皇冠' }, { name: '尖角' }];

const CHAR_EYE = [
  { name: '湛蓝', color: '#2c6bb0' },
  { name: '猩红', color: '#c0392b' },
  { name: '翠绿', color: '#2e8b4f' },
  { name: '赤金', color: '#d4a017' },
];

const CHAR_SIZE = [
  { name: '小巧', scale: 0.85 },
  { name: '标准', scale: 1 },
  { name: '魁梧', scale: 1.18 },
];

// 角色物种（V1.31）：福瑞 = 原来的毛毛战士；牛来 = 电影《牛来》(2026) 里那只低模小牛犊。
// 两者共用同一套 毛色 / 服装 / 头饰 / 眼睛 / 体型 选项，只是身体与头型不同。
const CHAR_SPECIES = [
  { name: '福瑞' },
  { name: '牛来' },
];

function charScale() { return (CHAR_SIZE[meta.character.size] || CHAR_SIZE[1]).scale; }
// 绘制半径：角色设定体型 × 局内「巨人线」体型倍率（V1.35）
function charRadius() { return S.soldierR * charScale() * (stats.bodyMul || 1); }
function playerName() { return currentUser || '玩家'; }

function fmtTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// 结算页的累计数字（伤害常到六位数）：加千分位更好读
function fmtNum(n) {
  return String(Math.round(n || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// 宠物进化阶段（V1.31）：幼体 → 成体 → 究极体。
// 满级（Lv.20）或满星（★5）判为究极体；过半等级判为成体。只影响表现，不影响数值。
function petStage(d) {
  if (!d) return 0;
  if (d.lv >= PET_DEV_CFG.lvMax || d.star >= PET_DEV_CFG.starMax) return 2;
  if (d.lv >= Math.ceil(PET_DEV_CFG.lvMax / 2)) return 1;
  return 0;
}
const PET_STAGE_NAME = ['幼体', '成体', '究极体'];

// 究极体装饰：属性色光环 + 三枚反向自转符文 + 三尖王冠
const EVOLVE_COLOR = {
  dragon:  { glow0: 'rgba(255,170,80,0.34)', glow1: 'rgba(255,90,20,0)',  rune: 'rgba(255,214,120,0.9)', crown: '#ffd54f', crownEdge: 'rgba(120,60,10,0.65)' },
  fairy:   { glow0: 'rgba(255,206,96,0.34)', glow1: 'rgba(255,80,0,0)',   rune: 'rgba(255,236,160,0.9)', crown: '#ffe08a', crownEdge: 'rgba(140,70,10,0.65)' },
  thunder: { glow0: 'rgba(150,220,255,0.34)', glow1: 'rgba(40,120,255,0)', rune: 'rgba(200,240,255,0.9)', crown: '#bfe9ff', crownEdge: 'rgba(20,70,110,0.65)' },
  frost:   { glow0: 'rgba(190,240,255,0.34)', glow1: 'rgba(60,150,255,0)', rune: 'rgba(235,252,255,0.9)', crown: '#e6f8ff', crownEdge: 'rgba(30,80,120,0.65)' },
};
function drawPetEvolvedDecor(c, x, y, r, t, type) {
  const col = EVOLVE_COLOR[type] || EVOLVE_COLOR.dragon;
  c.save();
  c.globalCompositeOperation = 'lighter';
  const glow = c.createRadialGradient(x, y, r * 0.6, x, y, r * 2.4);
  glow.addColorStop(0, col.glow0);
  glow.addColorStop(1, col.glow1);
  c.fillStyle = glow;
  c.beginPath(); c.arc(x, y, r * 2.4, 0, Math.PI * 2); c.fill();
  c.restore();

  c.save();                                  // 环绕符文（反向自转，与符文自身自转叠加）
  c.translate(x, y);
  c.rotate(-t * 0.8);
  c.fillStyle = col.rune;
  for (let i = 0; i < 3; i++) {
    const a = i * (Math.PI * 2 / 3);
    c.save();
    c.translate(Math.cos(a) * r * 1.75, Math.sin(a) * r * 1.6);
    c.rotate(t * 1.6);
    c.beginPath();
    c.moveTo(0, -r * 0.17); c.lineTo(r * 0.11, 0); c.lineTo(0, r * 0.17); c.lineTo(-r * 0.11, 0);
    c.closePath(); c.fill();
    c.restore();
  }
  c.restore();

  c.save();                                  // 三尖王冠
  c.fillStyle = col.crown;
  c.strokeStyle = col.crownEdge;
  c.lineWidth = Math.max(1, r * 0.05);
  const cy = y - r * (type === 'dragon' ? 1.62 : 1.3);
  c.beginPath();
  c.moveTo(x - r * 0.44, cy + r * 0.22);
  c.lineTo(x - r * 0.44, cy - r * 0.12);
  c.lineTo(x - r * 0.19, cy + r * 0.03);
  c.lineTo(x, cy - r * 0.28);
  c.lineTo(x + r * 0.19, cy + r * 0.03);
  c.lineTo(x + r * 0.44, cy - r * 0.12);
  c.lineTo(x + r * 0.44, cy + r * 0.22);
  c.closePath();
  c.fill(); c.stroke();
  c.restore();
}

// 宠物模型：龙蛋（蛋形躯体 + 小翼 + 角 + 尾焰）、火焰精灵（炽核 + 环绕火舌）、
//           雷电虫（分节虫体 + 电弧）、冰冻精灵（六角冰晶 + 霜环）
// 局内与养成预览共用，t 单位为秒；opt.flash 为开火闪光；opt.stage 为**进化阶段**（V1.31）
function drawPetModel(c, x, y, r, t, type, opt) {
  opt = opt || {};
  const blink = (t % 4.2) < 0.12 ? 0.15 : 1;
  const stage = Math.min(2, Math.max(0, opt.stage | 0));
  if (stage === 1) r *= 1.12;                 // 成体：整体放大一档
  else if (stage >= 2) r *= 1.26;             // 究极体：更明显的体格 + 下面追加的进化装饰

  if (type === 'fairy') {
    // ---- 火焰精灵：炽热核心 + 环绕火舌 ----
    const pulse = 0.92 + 0.08 * Math.sin(t * 6);
    c.save();
    c.globalCompositeOperation = 'lighter';
    const g = c.createRadialGradient(x, y, 0, x, y, r * 2.5 * pulse);
    g.addColorStop(0, 'rgba(255,248,220,0.95)');
    g.addColorStop(0.22, 'rgba(255,204,96,0.7)');
    g.addColorStop(0.55, 'rgba(255,124,34,0.3)');
    g.addColorStop(1, 'rgba(255,80,0,0)');
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r * 2.5 * pulse, 0, Math.PI * 2); c.fill();

    for (let i = 0; i < (stage >= 2 ? 6 : 4); i++) {
      const a = t * 2.1 + i * (Math.PI / 2);
      const rr = r * (1.05 + 0.14 * Math.sin(t * 4.5 + i * 1.7));
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr * 0.82;
      const sway = Math.sin(t * 7 + i * 2.1) * r * 0.3;
      c.fillStyle = i % 2 ? 'rgba(255,178,66,0.7)' : 'rgba(255,232,158,0.75)';
      c.beginPath();
      c.moveTo(px, py - r * 0.62);
      c.quadraticCurveTo(px + r * 0.42 + sway * 0.4, py, px + sway * 0.3, py + r * 0.5);
      c.quadraticCurveTo(px - r * 0.42 + sway * 0.4, py, px, py - r * 0.62);
      c.fill();
    }
    // 上升火星
    for (let i = 0; i < 3; i++) {
      const lp = (t * 0.8 + i * 0.33) % 1;
      c.fillStyle = `rgba(255,${Math.round(210 - lp * 90)},120,${(1 - lp) * 0.8})`;
      c.beginPath();
      c.arc(x + Math.sin(t * 2 + i * 2) * r * 0.5, y - lp * r * 2 - r * 0.2, r * 0.14 * (1 - lp) + 0.6, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();

    // 核心与眼睛
    const core = c.createRadialGradient(x - r * 0.15, y - r * 0.15, 0, x, y, r * 0.72);
    core.addColorStop(0, 'rgba(255,255,250,1)');
    core.addColorStop(0.6, 'rgba(255,226,150,0.96)');
    core.addColorStop(1, 'rgba(255,150,50,0.85)');
    c.fillStyle = core;
    c.beginPath(); c.arc(x, y, r * 0.7, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#5a2408';
    c.beginPath(); c.ellipse(x - r * 0.22, y - r * 0.05, r * 0.1, r * 0.17 * blink, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(x + r * 0.22, y - r * 0.05, r * 0.1, r * 0.17 * blink, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.9)';
    c.beginPath(); c.arc(x - r * 0.25, y - r * 0.11, r * 0.045, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(x + r * 0.19, y - r * 0.11, r * 0.045, 0, Math.PI * 2); c.fill();
  } else if (type === 'thunder') {
    // ---- 雷电虫（V1.73 重画）：深蓝甲壳分节虫体 + 发光电核 + 步足 + 上颚 + 电弧触角 + 环绕电光 ----
    const yy = y + Math.sin(t * 3.4) * r * 0.1;
    const pulse = 0.94 + 0.06 * Math.sin(t * 9);
    // 外层电光晕 + 地面微光
    c.save();
    c.globalCompositeOperation = 'lighter';
    const halo = c.createRadialGradient(x, yy, 0, x, yy, r * 2.5 * pulse);
    halo.addColorStop(0, 'rgba(235,252,255,0.72)');
    halo.addColorStop(0.3, 'rgba(110,200,255,0.38)');
    halo.addColorStop(0.7, 'rgba(60,150,255,0.14)');
    halo.addColorStop(1, 'rgba(40,110,255,0)');
    c.fillStyle = halo;
    c.beginPath(); c.arc(x, yy, r * 2.5 * pulse, 0, Math.PI * 2); c.fill();
    // 环绕电弧（锯齿折线，数量随进化阶段增加）
    const arcN = stage >= 2 ? 4 : 3;
    for (let i = 0; i < arcN; i++) {
      const a0 = t * 5.5 + i * (Math.PI * 2 / arcN);
      c.strokeStyle = i % 2 ? 'rgba(200,244,255,0.85)' : 'rgba(120,210,255,0.7)';
      c.lineWidth = Math.max(1, r * (i % 2 ? 0.09 : 0.065));
      c.beginPath();
      for (let k = 0; k <= 4; k++) {
        const aa = a0 + k * 0.26;
        const rr = r * (1.25 + 0.28 * Math.sin(t * 11 + i * 2.1 + k * 1.7));
        const px = x + Math.cos(aa) * rr, py = yy + Math.sin(aa) * rr * 0.8;
        k ? c.lineTo(px, py) : c.moveTo(px, py);
      }
      c.stroke();
    }
    c.restore();

    // 六条小步足（身体下侧，深蓝描边）
    c.strokeStyle = 'rgba(24,62,100,0.85)';
    c.lineWidth = Math.max(1.2, r * 0.09);
    for (let i = 0; i < 3; i++) {
      const lx = x - r * 0.05 + i * r * 0.27;
      const sway = Math.sin(t * 7 + i * 1.4) * r * 0.08;
      for (const s of [-1, 1]) {
        c.beginPath();
        c.moveTo(lx, yy + r * 0.38 * s);
        c.lineTo(lx + sway - r * 0.06, yy + r * 0.74 * s);
        c.lineTo(lx + sway + r * 0.1, yy + r * 0.95 * s);
        c.stroke();
      }
    }

    // 尾部电刺
    c.fillStyle = '#8fdcff';
    c.beginPath();
    c.moveTo(x - r * 1.65, yy);
    c.lineTo(x - r * 2.15, yy - r * 0.2);
    c.lineTo(x - r * 1.75, yy + r * 0.16);
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(20,64,102,0.7)'; c.lineWidth = Math.max(0.8, r * 0.05); c.stroke();

    // 分节甲壳（尾 → 头）：每节背后深、背部高光条、节间硬边
    for (let i = 3; i >= 0; i--) {
      const sx = x - r * 0.34 - i * r * 0.43;
      const rr = r * (0.44 + (3 - i) * 0.055);
      const bobY = yy + Math.sin(t * 4.2 + i * 0.75) * r * 0.06;
      const seg = c.createLinearGradient(sx, bobY - rr, sx, bobY + rr);
      seg.addColorStop(0, i === 0 ? '#e9fbff' : '#aee6ff');
      seg.addColorStop(0.45, i === 0 ? '#7ed4ff' : '#54b4e8');
      seg.addColorStop(1, i === 0 ? '#2d78b8' : '#1e5a92');
      c.fillStyle = seg;
      c.beginPath(); c.ellipse(sx, bobY, rr, rr * 0.86, 0, 0, Math.PI * 2); c.fill();
      c.strokeStyle = 'rgba(14,46,78,0.85)';
      c.lineWidth = Math.max(1, r * 0.075);
      c.stroke();
      // 背甲亮斑
      c.fillStyle = 'rgba(235,252,255,0.75)';
      c.beginPath(); c.ellipse(sx - rr * 0.15, bobY - rr * 0.42, rr * 0.3, rr * 0.12, -0.25, 0, Math.PI * 2); c.fill();
      // 节间发光电点
      if (i > 0) {
        c.fillStyle = `rgba(180,240,255,${0.55 + 0.35 * Math.sin(t * 8 + i)})`;
        c.beginPath(); c.arc(sx + rr * 0.72, bobY, Math.max(1, r * 0.11), 0, Math.PI * 2); c.fill();
      }
    }

    // 头部：圆润头甲 + 大眼 + 上颚 + 触角
    const hx = x + r * 0.5, hy = yy - r * 0.04;
    const head = c.createLinearGradient(hx, hy - r * 0.6, hx, hy + r * 0.65);
    head.addColorStop(0, '#f4fdff');
    head.addColorStop(0.5, '#9fe0ff');
    head.addColorStop(1, '#3f8ec8');
    c.fillStyle = head;
    c.beginPath(); c.ellipse(hx, hy, r * 0.52, r * 0.56, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(14,46,78,0.9)'; c.lineWidth = Math.max(1, r * 0.075); c.stroke();
    // 上颚（两枚小钳）
    c.strokeStyle = '#c9f2ff'; c.lineWidth = Math.max(1, r * 0.09);
    [-1, 1].forEach(s => {
      c.beginPath();
      c.moveTo(hx + r * 0.35, hy + s * r * 0.22);
      c.lineTo(hx + r * 0.72, hy + s * r * 0.34);
      c.stroke();
    });
    // 大眼睛 + 高光
    c.fillStyle = '#f4fdff';
    c.beginPath(); c.ellipse(hx + r * 0.13, hy - r * 0.1, r * 0.22, r * 0.26 * blink, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#0d3458';
    c.beginPath(); c.ellipse(hx + r * 0.18, hy - r * 0.08, r * 0.13, r * 0.17 * blink, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.95)';
    c.beginPath(); c.arc(hx + r * 0.13, hy - r * 0.18, r * 0.055, 0, Math.PI * 2); c.fill();

    // 触角天线（带发光电球）
    c.strokeStyle = '#8fdcff'; c.lineWidth = Math.max(1.1, r * 0.085);
    [-1, 1].forEach(s => {
      c.beginPath();
      c.moveTo(hx - r * 0.08, hy - r * 0.45);
      c.quadraticCurveTo(hx + s * r * 0.35, hy - r * 1.15, hx + s * r * 0.12, hy - r * 1.55);
      c.stroke();
      const glow = c.createRadialGradient(hx + s * r * 0.12, hy - r * 1.55, 0, hx + s * r * 0.12, hy - r * 1.55, r * 0.42);
      glow.addColorStop(0, `rgba(245,253,255,${0.95})`);
      glow.addColorStop(0.4, `rgba(140,225,255,${0.7})`);
      glow.addColorStop(1, 'rgba(80,170,255,0)');
      c.fillStyle = glow;
      c.beginPath(); c.arc(hx + s * r * 0.12, hy - r * 1.55, r * 0.42, 0, Math.PI * 2); c.fill();
      c.fillStyle = `rgba(255,255,255,${0.75 + 0.25 * Math.sin(t * 12 + s)})`;
      c.beginPath(); c.arc(hx + s * r * 0.12, hy - r * 1.55, r * 0.14, 0, Math.PI * 2); c.fill();
    });
    // 胸口能量核（明显发光）
    c.save();
    c.globalCompositeOperation = 'lighter';
    const core = c.createRadialGradient(x + r * 0.05, yy + r * 0.1, 0, x + r * 0.05, yy + r * 0.1, r * 0.72);
    core.addColorStop(0, 'rgba(255,255,255,0.95)');
    core.addColorStop(0.35, 'rgba(160,235,255,0.7)');
    core.addColorStop(1, 'rgba(80,170,255,0)');
    c.fillStyle = core;
    c.beginPath(); c.arc(x + r * 0.05, yy + r * 0.1, r * 0.72 * (0.9 + 0.1 * Math.sin(t * 11)), 0, Math.PI * 2); c.fill();
    c.restore();
    // 开火闪光（opt.flash）：短暂白闪
    if (opt.flash) {
      c.save(); c.globalCompositeOperation = 'lighter';
      c.fillStyle = 'rgba(240,252,255,0.5)';
      c.beginPath(); c.arc(hx + r * 0.4, hy, r * 0.9, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  } else if (type === 'frost') {
    // ---- 冰冻精灵：六角冰晶核 + 双圈反向霜环 + 飘雪 ----
    const pulse = 0.95 + 0.05 * Math.sin(t * 4.2);
    c.save();
    c.globalCompositeOperation = 'lighter';
    const glow = c.createRadialGradient(x, y, 0, x, y, r * 2.3 * pulse);
    glow.addColorStop(0, 'rgba(240,255,255,0.9)');
    glow.addColorStop(0.3, 'rgba(150,230,255,0.5)');
    glow.addColorStop(1, 'rgba(90,180,255,0)');
    c.fillStyle = glow;
    c.beginPath(); c.arc(x, y, r * 2.3 * pulse, 0, Math.PI * 2); c.fill();
    c.restore();

    for (let ring = 0; ring < (stage >= 2 ? 3 : 2); ring++) {   // 霜环（进化后多一圈）
      const rr = r * (1.15 + ring * 0.35);
      const dir = ring ? -1 : 1;
      c.strokeStyle = ring ? 'rgba(190,240,255,0.55)' : 'rgba(230,250,255,0.7)';
      c.lineWidth = Math.max(1, r * 0.05);
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = t * 1.6 * dir + i * (Math.PI / 3);
        const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.9;
        i ? c.lineTo(px, py) : c.moveTo(px, py);
      }
      c.closePath();
      c.stroke();
    }
    const core = c.createLinearGradient(x, y - r, x, y + r);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.5, '#cdf1ff');
    core.addColorStop(1, '#7cc9f5');
    c.fillStyle = core;                                  // 六角冰晶
    c.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + i * (Math.PI / 3);
      const px = x + Math.cos(a) * r * 0.72, py = y + Math.sin(a) * r * 0.72;
      i ? c.lineTo(px, py) : c.moveTo(px, py);
    }
    c.closePath(); c.fill();
    c.strokeStyle = 'rgba(60,130,180,0.7)';
    c.lineWidth = Math.max(1, r * 0.06);
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.75)';            // 内部棱线
    c.beginPath();
    c.moveTo(x, y - r * 0.72); c.lineTo(x, y + r * 0.72);
    c.moveTo(x - r * 0.62, y - r * 0.36); c.lineTo(x + r * 0.62, y + r * 0.36);
    c.stroke();
    c.fillStyle = '#1d4a6b';                             // 眼睛
    c.beginPath(); c.ellipse(x - r * 0.24, y - r * 0.02, r * 0.1, r * 0.16 * blink, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(x + r * 0.24, y - r * 0.02, r * 0.1, r * 0.16 * blink, 0, 0, Math.PI * 2); c.fill();
    for (let i = 0; i < 4; i++) {                        // 飘雪
      const lp = (t * 0.5 + i * 0.25) % 1;
      c.fillStyle = `rgba(255,255,255,${(1 - lp) * 0.8})`;
      c.beginPath();
      c.arc(x + Math.sin(t * 1.6 + i * 2) * r * 0.7, y + r - lp * r * 2.2, r * 0.1 * (1 - lp) + 0.5, 0, Math.PI * 2);
      c.fill();
    }
  } else {
    // ---- 龙蛋：蛋形躯体 + 小翼 + 角 + 尾焰 ----
    const bob = Math.sin(t * 2.6) * r * 0.09;
    const yy = y + bob;
    const flap = Math.sin(t * 8.5) * 0.45;

    // 尾焰
    c.save();
    c.globalCompositeOperation = 'lighter';
    const fg = c.createRadialGradient(x - r * 0.85, yy + r * 0.55, 0, x - r * 0.85, yy + r * 0.55, r * 0.8);
    fg.addColorStop(0, 'rgba(255,236,180,0.85)');
    fg.addColorStop(0.5, 'rgba(255,140,40,0.45)');
    fg.addColorStop(1, 'rgba(255,80,0,0)');
    c.fillStyle = fg;
    c.beginPath(); c.arc(x - r * 0.85, yy + r * 0.55, r * 0.8, 0, Math.PI * 2); c.fill();
    c.restore();

    // 小翼（身体后方）
    c.fillStyle = '#d9743d';
    [-1, 1].forEach(sx => {
      c.save();
      c.translate(x + sx * r * 0.7, yy - r * 0.2);
      c.rotate(sx * (0.45 + flap * 0.4));
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(sx * r * 0.95, -r * 0.85, sx * r * 1.2, -r * 0.12);
      c.quadraticCurveTo(sx * r * 0.72, r * 0.2, 0, r * 0.22);
      c.closePath(); c.fill();
      c.strokeStyle = 'rgba(120,48,16,0.5)';
      c.lineWidth = Math.max(1, r * 0.06);
      c.stroke();
      c.restore();
    });

    // 蛋形躯体
    const bg = c.createLinearGradient(x, yy - r * 1.1, x, yy + r * 1.1);
    bg.addColorStop(0, '#ffcd9c');
    bg.addColorStop(0.45, '#f0894a');
    bg.addColorStop(1, '#b3441d');
    c.fillStyle = bg;
    c.beginPath(); c.ellipse(x, yy, r * 0.92, r * 1.08, 0, 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(110,36,10,0.55)';
    c.lineWidth = Math.max(1, r * 0.08);
    c.stroke();

    // 鳞纹
    c.strokeStyle = 'rgba(255,228,196,0.45)';
    c.lineWidth = Math.max(1, r * 0.07);
    for (let i = 0; i < 3; i++) {
      const ly = yy - r * 0.3 + i * r * 0.42;
      c.beginPath();
      c.arc(x, ly, r * 0.6, Math.PI * 0.18, Math.PI * 0.82);
      c.stroke();
    }

    // 角
    c.fillStyle = '#ffe6bc';
    [-1, 1].forEach(sx => {
      c.beginPath();
      c.moveTo(x + sx * r * 0.3, yy - r * 0.92);
      c.lineTo(x + sx * r * 0.5, yy - r * 1.42);
      c.lineTo(x + sx * r * 0.62, yy - r * 0.88);
      c.closePath(); c.fill();
    });

    // 眼睛 + 高光
    c.fillStyle = '#3a1c08';
    c.beginPath(); c.ellipse(x - r * 0.32, yy - r * 0.12, r * 0.12, r * 0.2 * blink, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(x + r * 0.32, yy - r * 0.12, r * 0.12, r * 0.2 * blink, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.92)';
    c.beginPath(); c.arc(x - r * 0.35, yy - r * 0.19, r * 0.05, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.arc(x + r * 0.29, yy - r * 0.19, r * 0.05, 0, Math.PI * 2); c.fill();

    // 小嘴 + 腮红
    c.strokeStyle = '#7a3312';
    c.lineWidth = Math.max(1, r * 0.07);
    c.beginPath(); c.arc(x, yy + r * 0.22, r * 0.2, Math.PI * 0.15, Math.PI * 0.85); c.stroke();
    c.fillStyle = 'rgba(255,150,120,0.4)';
    c.beginPath(); c.ellipse(x - r * 0.6, yy + r * 0.18, r * 0.16, r * 0.1, 0, 0, Math.PI * 2); c.fill();
    c.beginPath(); c.ellipse(x + r * 0.6, yy + r * 0.18, r * 0.16, r * 0.1, 0, 0, Math.PI * 2); c.fill();

    // 腹部亮斑
    const belly = c.createRadialGradient(x, yy + r * 0.5, 0, x, yy + r * 0.5, r * 0.6);
    belly.addColorStop(0, 'rgba(255,236,206,0.7)');
    belly.addColorStop(1, 'rgba(255,236,206,0)');
    c.fillStyle = belly;
    c.beginPath(); c.ellipse(x, yy + r * 0.5, r * 0.55, r * 0.45, 0, 0, Math.PI * 2); c.fill();
  }

  // 究极体：属性色光环 + 环绕符文 + 王冠（V1.31 进化个体模型）
  if (stage >= 2) drawPetEvolvedDecor(c, x, y, r, t, type);

  // 开火闪光
  if (opt.flash) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    const fg2 = c.createRadialGradient(x, y, 0, x, y, r * 2.1);
    fg2.addColorStop(0, 'rgba(255,248,214,0.75)');
    fg2.addColorStop(1, 'rgba(255,150,40,0)');
    c.fillStyle = fg2;
    c.beginPath(); c.arc(x, y, r * 2.1, 0, Math.PI * 2); c.fill();
    c.restore();
  }
}

// 待机姿态仅参与绘制；不同队员错开节奏，不使用游戏随机数。
function characterPose(time, phase = 0, still = reducedMotion.matches) {
  if (still) return { tail: 0, breath: 0, ear: 0, blink: 1, scarf: 0 };
  const t = time + phase;
  const blinkTime = ((t % 4.8) + 4.8) % 4.8;
  const blink = blinkTime > 4.5 && blinkTime < 4.72 ? 1 - Math.sin((blinkTime - 4.5) / .22 * Math.PI) * .95 : 1;
  return { tail: Math.sin(t * 2.3) * .24, breath: Math.sin(t * 1.9) * .65,
    ear: Math.pow(Math.max(0, Math.sin(t * .85)), 14) * .14, blink,
    scarf: Math.sin(t * 2.3 + .8) * 1.5 };
}

function drawCharacter(c, x, y, r, ang, ch, opt = {}) {
  if (ch.species === 1) { drawCowCharacter(c, x, y, r, ang, ch, opt); return; }   // 物种「牛来」
  const fur = CHAR_FUR[ch.fur] || CHAR_FUR[0];
  const cloth = CHAR_CLOTH[ch.cloth] || CHAR_CLOTH[0];
  const eye = CHAR_EYE[ch.eye] || CHAR_EYE[0];
  const pose = characterPose(opt.time ?? gameTime, opt.phase || 0);
  const detail = r >= 22;
  const ellipse = (px, py, rx, ry, color) => {
    c.fillStyle = color; c.beginPath(); c.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2); c.fill();
  };
  const shape = (points, color, outline = true) => {
    c.fillStyle = color; c.beginPath(); points.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p));
    c.closePath(); c.fill();
    if (outline) { c.strokeStyle = '#162c36'; c.lineWidth = 1.1; c.stroke(); }
  };
  const line = (points, color, width = .7) => {
    c.strokeStyle = color; c.lineWidth = width; c.beginPath();
    points.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.stroke();
  };
  c.save(); c.translate(x, y); c.scale(r / 20, r / 20); c.lineJoin = 'round'; c.lineCap = 'round';
  ellipse(0, 18, 20, 5, '#06191c55');
  // 尾根固定，整条蓬松尾巴轻摆；奶油色尾尖和顺毛纹理随之运动。
  c.save(); c.translate(-10, 8); c.rotate(pose.tail); c.translate(10, -8);
  const tail = c.createLinearGradient(-33,-20,-12,12);
  tail.addColorStop(0,fur.color); tail.addColorStop(1,fur.dark);
  c.fillStyle = tail; c.strokeStyle = '#19313b'; c.lineWidth = 1.1;
  c.beginPath(); c.moveTo(-9,10); c.bezierCurveTo(-29,20,-39,3,-31,-22);
  c.bezierCurveTo(-28,-11,-26,-6,-17,-5); c.bezierCurveTo(-10,-4,-7,1,-9,10); c.fill(); c.stroke();
  c.fillStyle = '#f0efdc'; c.beginPath(); c.moveTo(-31,-22); c.quadraticCurveTo(-30,-11,-25,-7);
  c.lineTo(-29,-7); c.lineTo(-25,-1); c.quadraticCurveTo(-32,-1,-34,-6); c.quadraticCurveTo(-34,-15,-31,-22); c.fill();
  if (detail) { line([[-28,4],[-24,8],[-17,10]], '#d8e8e033'); line([[-30,1],[-28,5]], '#e8f1dd66'); }
  c.restore();
  // 靴底与脚尖高光。呼吸仅作用于躯干，脚底始终落地。
  for (const side of [-1,1]) {
    ellipse(side*8, 15, 6.5, 6, '#172e38');
    ellipse(side*8, 14, 5.2, 3.8, '#34505a');
    line([[side*8-4,18],[side*8+4,18]], '#10232c', 1.5);
    if (detail) line([[side*8-3,13],[side*8+2,12]], '#abc4bc88');
  }
  c.save(); c.translate(0,pose.breath);
  const jacket = c.createLinearGradient(-12,-13,14,18);
  jacket.addColorStop(0,cloth.color); jacket.addColorStop(.65,cloth.color); jacket.addColorStop(1,'#253b42');
  ellipse(0,1,16,16,jacket);
  shape([[-9,-10],[0,-5],[9,-10],[8,5],[-8,5]], '#203c4877', false);
  line([[0,-4],[0,6]], '#c3dcd888');
  shape([[-14,6],[14,6],[13,11],[-13,11]], '#314044');
  shape([[-3,5],[3,5],[3,11],[-3,11]], '#d9b773');
  c.fillStyle = '#6c694c'; c.fillRect(-1.4,7,2.8,2);
  if (detail) {
    line([[-11,-1],[-6,0],[-6,4],[-11,3],[-11,-1]], '#b7d5d177');
    line([[6,0],[11,-1],[11,3],[6,4]], '#b7d5d177');
    ellipse(0,-1,.7,.7,'#ebd6a3');
  }
  for (const side of [-1,1]) {
    ellipse(side*14,-1,5.8,8,fur.dark);
    ellipse(side*14,-4,6,4.4,cloth.color);
    line([[side*14-4,-5],[side*14+3,-6]], '#e5eee166');
    ellipse(side*15,5,4,3.5,fur.color);
    if (detail) { line([[side*15-1,4],[side*15-1,6]],fur.dark); line([[side*15+1,4],[side*15+1,6]],fur.dark); }
  }
  // 耳廓有厚度和内耳，偶尔轻抖；脸部与帽子共同呼吸。
  for (const side of [-1,1]) {
    c.save(); c.translate(side*12,-29); c.rotate(side*pose.ear); c.translate(-side*12,29);
    shape([[side*17,-22],[side*18,-43],[side*4,-33]],fur.color);
    shape([[side*14,-28],[side*16,-37],[side*8,-31]], '#deb4a9',false);
    line([[side*17,-39],[side*17,-31]], '#daeaf199',.8);
    c.restore();
  }
  const head = c.createLinearGradient(-10,-35,8,-6);
  head.addColorStop(0,fur.color); head.addColorStop(.65,fur.color); head.addColorStop(1,fur.dark);
  c.fillStyle = head; c.strokeStyle = '#19313b'; c.lineWidth = 1.2;
  c.beginPath(); c.moveTo(-17,-24); c.quadraticCurveTo(-16,-34,-7,-34);
  c.lineTo(-2,-36); c.lineTo(0,-33); c.lineTo(5,-35);
  c.quadraticCurveTo(16,-34,17,-24); c.lineTo(18,-20); c.lineTo(22,-17); c.lineTo(17,-14);
  c.lineTo(18,-11); c.quadraticCurveTo(0,-3,-18,-11); c.lineTo(-17,-14); c.lineTo(-22,-17); c.lineTo(-18,-20); c.closePath(); c.fill(); c.stroke();
  c.fillStyle = '#eff0dc'; c.beginPath(); c.moveTo(-17,-21);
  c.quadraticCurveTo(-8,-18,0,-14); c.quadraticCurveTo(8,-18,17,-21);
  c.quadraticCurveTo(17,-9,0,-8); c.quadraticCurveTo(-17,-9,-17,-21); c.fill();
  const look = Math.cos(ang)*1.1;
  for (const side of [-1,1]) {
    const ex = side*7;
    ellipse(ex,-22.5,5.2,5.9,fur.dark);
    c.save(); c.translate(ex,-22.5); c.scale(1,pose.blink);
    ellipse(0,0,4.5,5.2,'#fff9e9');
    const iris = c.createLinearGradient(0,-4,0,4); iris.addColorStop(0,eye.color); iris.addColorStop(1,'#19323b');
    ellipse(look,.5,2.8,4,iris); ellipse(look,.7,1.25,2.7,'#102934');
    ellipse(look-1,-1.7,1.1,1.2,'#ffffff');
    if (detail) ellipse(look+1,2,.5,.5,'#d9ffff');
    c.restore();
    line([[ex-3,-29],[ex+2,-29.5]],fur.dark,1.2);
  }
  ellipse(0,-14.5,3,1.9,'#18303a'); ellipse(-.7,-15.2,1.1,.4,'#b5c9c9');
  c.strokeStyle = '#607d7b'; c.lineWidth = .7; c.beginPath(); c.moveTo(0,-13); c.lineTo(0,-11.5);
  c.quadraticCurveTo(-2,-10,-3,-11); c.moveTo(0,-11.5); c.quadraticCurveTo(2,-10,3,-11); c.stroke();
  if (detail) {
    for (const side of [-1,1]) {
      ellipse(side*8,-14,.55,.55,'#9aa89a'); ellipse(side*10,-15,.45,.45,'#9aa89a');
      line([[side*12,-15],[side*18,-16]],'#536e6b66',.5);
      line([[side*12,-13],[side*17,-12]],'#536e6b55',.5);
    }
    line([[-11,-32],[-7,-32]],'#eaf4ef66',1);
  }
  shape([[-12,-8],[12,-8],[10,-3],[-10,-3]],'#e5bd75');
  line([[-9,-6],[9,-6]],'#fff0ba88');
  shape([[9,-5],[18,pose.scarf],[21,8+pose.scarf],[13,5]],'#bd824d');
  line([[14,-1],[17,4+pose.scarf]],'#f5cc84',.7);
  drawHat(c,0,-23,16,ch.hat);
  if (opt.weapon !== false) drawHoldWeapon(c, ang, opt.weaponType, detail);
  c.restore(); c.restore();
}

// 手持武器模型（V1.31 分模型，V1.32 重做）：四把枪各有自己的剪影与配色，并且**和角色一样带一圈墨线**。
// 之前只有色块、没有轮廓，而局内角色半径只有 14，缩到 0.7 倍后枪会糊成一团色块、分不出是哪把。
// type 取 WEAPON_DEFS 的 key（rifle / shotgun / laser / sniper），未知则退回步枪。
function drawHoldWeapon(c, ang, type, detail) {
  const ink = '#16262e';
  const GUN = '#18313b';      // 枪身主色（深）
  const MID = '#26434b';      // 中间调
  const STEEL = '#8fa8a0';    // 钢件
  const PALE = '#d0d9c5';     // 高光钢件
  const WOOD = '#7a4a24';     // 木质
  const WOOD2 = '#a2683a';    // 木质受光面
  const BRASS = '#d2ae69';    // 黄铜
  const ENERGY = '#ff4d8d';   // 能量（机枪）
  const GLASS = '#c8b3ff';    // 镜片
  const poly = (pts, color, outline = true) => {
    c.fillStyle = color;
    c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.fill();
    if (outline) { c.strokeStyle = ink; c.lineWidth = 1; c.stroke(); }
  };
  const box = (x, y, w, h, color, outline = true) => poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], color, outline);
  c.save(); c.rotate(ang); c.lineJoin = 'miter'; c.lineCap = 'butt';

  if (type === 'shotgun') {
    // —— 双管霰弹：上下两根粗管 + 木质泵柄 + 机匣侧挂三颗黄铜弹壳
    poly([[1, -5], [11, -5], [12, 5], [1, 7]], WOOD);            // 木质枪托
    poly([[1, -5], [11, -5], [11, -1], [1, -1]], WOOD2, false);  // 托面受光
    box(10, -6.5, 12, 13, GUN);                                  // 机匣
    box(21, -6.2, 20, 4.6, GUN);                                 // 上管
    box(21, 1.6, 20, 4.6, GUN);                                  // 下管
    box(22, -5.4, 18, 2.4, STEEL, false);                        // 上管内壁
    box(22, 2.4, 18, 2.4, STEEL, false);                         // 下管内壁
    box(41, -6.6, 3, 5.2, MID);                                  // 上枪口
    box(41, 1.4, 3, 5.2, MID);                                   // 下枪口
    box(23, 7, 12, 5, WOOD);                                     // 木质泵柄
    box(23, 7, 12, 1.8, WOOD2, false);
    if (detail) {
      for (let i = 0; i < 3; i++) box(11.5 + i * 3, -3.6, 2.4, 3.4, BRASS, false);   // 侧挂弹壳
      box(38, -5.2, 1.6, 1.6, PALE, false);                      // 上管准星
    }
  } else if (type === 'laser') {
    // —— 能量机枪：方盒机匣 + 发光能量核心 + 直弹匣 + 开槽散热套
    poly([[2, -5], [9, -5], [9, 5], [2, 6.5]], GUN);             // 后座托
    box(8, -6.5, 18, 13, GUN);                                   // 方盒机匣
    box(9, -4.2, 7, 8.4, MID, false);                            // 核心槽
    box(10, -3, 5, 6, ENERGY, false);                            // 发光能量核心
    box(11.4, -2, 2.2, 4, '#ffd7e8', false);                     // 核心高光
    box(12, 6.5, 7, 11, MID);                                    // 直弹匣
    box(25, -4.4, 17, 8.8, GUN);                                 // 散热套
    box(26, -3.2, 15, 6.4, STEEL, false);                        // 内管
    box(41, -3, 3.5, 6, MID);                                    // 枪口
    if (detail) {
      for (let i = 0; i < 3; i++) box(28 + i * 4, -5.6, 1.8, 11.2, MID, false);      // 散热孔
      box(42, -2, 2.4, 4, ENERGY, false);                        // 枪口能量
    }
  } else if (type === 'sniper') {
    // —— 狙击枪：超长枪管 + 瞄准镜 + 两脚架 + 制退器
    poly([[2, -4.5], [12, -4.5], [13, 4.5], [2, 7]], GUN);       // 枪托
    box(3, -7.6, 8, 3.2, MID);                                   // 腮托
    box(11, -5, 14, 10, GUN);                                    // 机匣
    box(25, -1.7, 21, 3.4, STEEL);                               // 长枪管
    box(44, -2.8, 5, 5.6, MID);                                  // 制退器
    box(9, -12.4, 19, 5.6, GUN);                                 // 瞄准镜筒
    box(27, -12, 2.6, 4.8, GLASS, false);                        // 物镜
    box(9.4, -11.6, 2, 4, GLASS, false);                         // 目镜
    box(14, 4.5, 5, 6, MID);                                     // 弹匣
    if (detail) {
      box(6, -13, 4, 1.4, PALE, false);                          // 镜面反光
      poly([[34, 4], [31, 12.5], [29.5, 12], [33, 4]], MID);     // 两脚架
      poly([[34, 4], [37, 12.5], [38.5, 12], [35, 4]], MID);
      box(20, -6.2, 3, 1.6, BRASS, false);                       // 拉栓
    }
  } else if (type === 'bloodbow') {
    // —— 血月弩（V1.80 重做）：暗红弩身 + 鎏金弯月弩臂 + 血月宝石 + 双弦 + 猩红箭矢
    poly([[1, -4.5], [10, -4.5], [14, -1.5], [14, 3.5], [10, 5.5], [1, 6.5]], '#3a1722');
    poly([[2, -4.5], [10, -4.5], [10, -1.5], [2, -1.5]], '#5a2635', false);
    box(9, -3.6, 15, 7.2, '#4d1f2d');
    box(10, -5.2, 5, 10.4, '#7a3044');                 // 机匣箍
    box(12, -1.6, 23, 3.2, STEEL);                     // 弩槽导轨
    box(13, -2.2, 10, 4.4, '#8a3a4f', false);
    // 弯月弩臂（外描边 + 鎏金内刃 + 高光）
    ctx.strokeStyle = ink; ctx.lineWidth = 4.2; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(28, -9); ctx.quadraticCurveTo(46, -10, 47, 0); ctx.quadraticCurveTo(46, 10, 28, 9); ctx.stroke();
    ctx.strokeStyle = '#8f3a51'; ctx.lineWidth = 2.8;
    ctx.beginPath(); ctx.moveTo(28, -9); ctx.quadraticCurveTo(46, -10, 47, 0); ctx.quadraticCurveTo(46, 10, 28, 9); ctx.stroke();
    ctx.strokeStyle = '#ffb0c6'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(29, -8); ctx.quadraticCurveTo(44.5, -8.6, 45.6, 0); ctx.quadraticCurveTo(44.5, 8.6, 29, 8); ctx.stroke();
    // 弩臂两端月牙饰片
    poly([[27, -11], [31, -12], [33, -9], [29, -8]], '#ffd0dc', false);
    poly([[27, 11], [31, 12], [33, 9], [29, 8]], '#ffd0dc', false);
    // 双弦（上下分开的暗红细弦）
    ctx.strokeStyle = 'rgba(255,190,210,0.9)'; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(15, -4.6); ctx.lineTo(31, -8.5); ctx.lineTo(31, 8.5); ctx.lineTo(15, 4.6); ctx.stroke();
    // 血月宝石（弩身中央）+ 高光
    ctx.fillStyle = '#ff4d7d'; ctx.beginPath(); ctx.arc(11.6, 0, 3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = ink; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = '#ffe0ea'; ctx.beginPath(); ctx.arc(10.8, -0.9, 1, 0, Math.PI * 2); ctx.fill();
    if (detail) {
      box(17, -0.8, 26, 1.6, '#ffd0dc', false);        // 上弦箭矢
      poly([[42, 0], [48, -2.6], [48, 2.6]], '#ff7b9c', false);
      poly([[43, 0], [47, -1.2], [47, 1.2]], '#fff0f5', false);
      box(4, -3.2, 3, 6.4, '#8a3a4f', false);          // 握把缠绳
      box(6, -5.5, 2, 11, '#d2ae69', false);           // 鎏金护箍
      box(32, -1.2, 5, 2.4, '#8a3a4f', false);         // 箭台
    }
  } else if (type === 'pyre') {
    // —— 祭焰炮（V1.80 重做）：厚重炮膛 + 熔炉核心 + 双层炮管 + 散热片 + 火焰纹
    poly([[0, -5.5], [9, -5.5], [11, 5.5], [0, 7.5]], '#3b2318');
    poly([[2, -5.5], [9, -5.5], [9, -2.6], [2, -2.6]], '#6a3a24', false);
    box(8, -8, 16, 16, GUN);                            // 主炮膛
    box(9, -6, 7, 12, '#5a3020', false);
    box(10, -4.6, 5.4, 9.2, '#ff7a2f', false);          // 熔炉核心外焰
    box(11.2, -2.8, 3.4, 5.6, '#fff2c2', false);        // 白热核心
    box(9.2, -6, 5.8, 1.4, '#ffb066', false);           // 顶面受光
    box(22, -6.8, 15, 13.6, '#5a3020');                 // 加厚炮管
    box(23, -4.8, 13, 9.6, STEEL, false);
    box(24, -3.2, 11, 6.4, '#c56a3a', false);
    box(25, -1.8, 9, 3.6, '#ffd08a', false);            // 内膛热光
    box(36, -7.8, 4, 15.6, MID);                        // 炮口箍
    box(37, -5.2, 2.4, 10.4, '#ff5a1a', false);         // 炮口炽热
    box(39, -6, 6, 12, MID);
    box(41, -4, 3, 8, '#ff9d4d', false);
    // 炮口内部白热
    box(42.5, -2.4, 1.4, 4.8, '#fff8dc', false);
    if (detail) {
      for (let i = 0; i < 3; i++) box(25.5 + i * 3.2, -7.6, 2, 2.4, '#ffb066', false);   // 散热片
      poly([[12, 7.5], [18, 7.5], [16.5, 13.5], [10, 12]], '#2c1a13');                 // 握把
      ctx.fillStyle = '#1b2f33'; ctx.beginPath(); ctx.arc(16, 0, 3.2, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#d2ae69'; ctx.lineWidth = 1.2; ctx.stroke();
      ctx.fillStyle = '#ffb066'; ctx.beginPath(); ctx.arc(16, 0, 1.2, 0, Math.PI * 2); ctx.fill();
      poly([[30, 5], [34, 5], [32.5, 9.5], [29, 9]], '#ff7a2f', false);                 // 火焰纹
      box(14, -6.5, 3, 1.6, BRASS, false);
    }
  } else {
    // —— 步枪：木质枪托 + 长护木 + 直弹匣（默认造型）
    poly([[2, -4], [12, -4], [13, 4], [2, 6.5]], WOOD);          // 木质枪托
    poly([[2, -4], [12, -4], [12, 0], [2, 0]], WOOD2, false);    // 托面受光
    box(11, -5, 12, 10, GUN);                                    // 机匣
    poly([[12, 4], [17, 4], [15, 10.5], [11, 9.5]], WOOD);       // 握把
    poly([[19, 4], [25, 4], [25.5, 11], [18.5, 11]], MID);       // 弹匣
    box(23, -3.5, 11, 7, WOOD);                                  // 护木
    box(23, -3.5, 11, 2, WOOD2, false);
    box(34, -1.8, 9, 3.6, STEEL);                                // 枪管
    box(42, -3, 4, 6, MID);                                      // 枪口消焰器
    if (detail) {
      poly([[36, -1.8], [37, -5.2], [38.6, -1.8]], MID);         // 准星
      box(31, -2.6, 2.6, 5.2, MID, false);                       // 枪管箍
      box(14, 9.5, 5, 2.4, MID, false);                          // 弹匣底板
    }
  }
  c.restore();
}

// 低模调色（V1.32）：把一个颜色按系数调亮 / 调暗，用来画「同一个体块的不同朝面」。
// 低模造型不靠渐变，体积感全靠面与面之间的**硬边色差**。
function shadeHex(hex, k) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const cl = v => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${cl((n >> 16) & 255)},${cl((n >> 8) & 255)},${cl(n & 255)})`;
}

// ==================== 装备特写（V1.35） ====================
// 装备页「装备台」中间的实时人物模型、以及「词条洗练」页顶部的装备特写都用这套画法。
// 武器直接复用 drawHoldWeapon（和角色手里的是同一套模型），护甲 / 饰品另画两个低模剪影。
const GEAR_TINT = {
  armor: { none: '#8d97a1', cloth: '#d9c9a3', leather: '#b07a4a', iron: '#9fb0bd', scale: '#7fd0a8', aegis: '#c8b3ff' },
  trinket: {
    none: '#8d97a1', charm: '#ffcf6b', ring: '#ff7a6b', magnet: '#8fd0ff', blood: '#e0554f', vamp: '#c1476b',
    boots: '#8fdf9f', bramble: '#7fc47a', ward: '#9fd7ff', tonic: '#ff9ab0', orb: '#ff8f7a', kit: '#efe6d0',
    coin: '#ffd54f', greed: '#ffe08a', sage: '#b28aff',
  },
};
function gearTint(id) {
  const slot = gearSlotOf(id);
  return (GEAR_TINT[slot] || {})[id] || '#9fb6ae';
}

// 护甲特写：肩甲 + 胸甲 + 腰带（低模硬边，与角色美术同源）
function drawArmorModel(c, r, color) {
  const ink = '#16262e';
  c.save(); c.scale(r / 30, r / 30); c.lineJoin = 'round'; c.lineCap = 'round';
  c.strokeStyle = ink; c.lineWidth = 2;
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(-20, -20); c.lineTo(20, -20); c.lineTo(24, 6); c.lineTo(0, 26); c.lineTo(-24, 6);
  c.closePath(); c.fill(); c.stroke();
  c.fillStyle = shadeHex(color, 1.28); c.beginPath();
  c.moveTo(-20, -20); c.lineTo(0, -20); c.lineTo(0, 26); c.lineTo(-24, 6); c.closePath(); c.fill();
  c.fillStyle = shadeHex(color, 0.62); c.beginPath();
  c.moveTo(20, -20); c.lineTo(24, 6); c.lineTo(0, 26); c.lineTo(0, -20); c.closePath(); c.fill();
  c.fillStyle = shadeHex(color, 1.12); c.strokeStyle = ink; c.lineWidth = 2;
  for (const side of [-1, 1]) {
    c.beginPath(); c.ellipse(side * 27, -18, 13, 9, side * 0.35, 0, Math.PI * 2); c.fill(); c.stroke();
  }
  c.strokeStyle = '#16262e88'; c.lineWidth = 1.6;
  c.beginPath(); c.moveTo(0, -20); c.lineTo(0, 26); c.stroke();
  c.fillStyle = '#d2ae69'; c.strokeStyle = ink; c.lineWidth = 2;
  c.fillRect(-22, 10, 44, 9); c.strokeRect(-22, 10, 44, 9);
  c.fillStyle = '#8a6a2e'; c.fillRect(-5, 12, 10, 5);
  c.restore();
}

// 饰品特写：三类造型（戒指 / 宝石 / 护符），按 id 分派
const TRINKET_SHAPE = {
  ring: ['ring', 'ward', 'magnet'],
  gem: ['blood', 'orb', 'coin', 'greed', 'sage', 'charm'],
  amulet: ['vamp', 'bramble', 'tonic', 'kit', 'boots'],
};
function trinketShapeOf(id) {
  for (const k of Object.keys(TRINKET_SHAPE)) if (TRINKET_SHAPE[k].includes(id)) return k;
  return 'gem';
}
function drawTrinketModel(c, r, color, shape) {
  const ink = '#16262e';
  c.save(); c.scale(r / 30, r / 30); c.lineJoin = 'round'; c.lineCap = 'round';
  c.strokeStyle = ink; c.lineWidth = 2;
  if (shape === 'ring') {
    c.fillStyle = shadeHex(color, 0.72);
    c.beginPath(); c.arc(0, 4, 20, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = '#0d1f25';
    c.beginPath(); c.arc(0, 4, 11, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = color;
    c.beginPath(); c.moveTo(0, -29); c.lineTo(11, -17); c.lineTo(0, -5); c.lineTo(-11, -17); c.closePath();
    c.fill(); c.stroke();
    c.fillStyle = shadeHex(color, 1.4);
    c.beginPath(); c.moveTo(0, -29); c.lineTo(0, -5); c.lineTo(-11, -17); c.closePath(); c.fill();
  } else if (shape === 'amulet') {
    c.fillStyle = shadeHex(color, 0.6);
    c.beginPath();
    c.moveTo(-16, -26); c.lineTo(-4, -6); c.lineTo(4, -6); c.lineTo(16, -26);
    c.lineTo(10, -32); c.lineTo(0, -18); c.lineTo(-10, -32); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = color;
    c.beginPath(); c.ellipse(0, 8, 17, 20, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    c.fillStyle = shadeHex(color, 1.35);
    c.beginPath(); c.ellipse(-6, 2, 6, 9, 0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.beginPath(); c.arc(-7, 0, 3, 0, Math.PI * 2); c.fill();
  } else {
    c.fillStyle = color;
    c.beginPath(); c.moveTo(0, -27); c.lineTo(20, -4); c.lineTo(0, 25); c.lineTo(-20, -4); c.closePath();
    c.fill(); c.stroke();
    c.fillStyle = shadeHex(color, 1.4);
    c.beginPath(); c.moveTo(0, -27); c.lineTo(0, 25); c.lineTo(-20, -4); c.closePath(); c.fill();
    c.fillStyle = shadeHex(color, 0.6);
    c.beginPath(); c.moveTo(0, -27); c.lineTo(20, -4); c.lineTo(0, 25); c.closePath(); c.fill();
    c.strokeStyle = '#ffffff55'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(-10, -6); c.lineTo(0, 2); c.stroke();
  }
  c.restore();
}

// 装备特写总入口：武器 → drawHoldWeapon；护甲 / 饰品 → 上面两个低模剪影
// r = 期望的「半尺寸」（像素）。武器按长度 ≈ 2.6r 反推缩放，剪影天然就是 r 的 ~1.8 倍。
function drawGearSolo(c, id, r) {
  const slot = gearSlotOf(id);
  const color = gearTint(id);
  if (slot === 'weapon' && WEAPON_DEFS[id]) {
    const k = r / 18;
    c.save();
    c.scale(k, k);
    c.translate(-24, -2);        // 枪的包围盒中心（x 1~47，y -13~17）
    drawHoldWeapon(c, 0, id, true);
    c.restore();
    return;
  }
  if (slot === 'armor' && ARMOR_DEFS[id]) drawArmorModel(c, r, color);
  else drawTrinketModel(c, r, color, trinketShapeOf(id));
}

// 物种「牛来」：按 2026 年那部《牛来》里的**低模小牛**造型画 —— 多边形体块、硬边、扁平色、圆点眼、
// 四肢僵直不带关节。电影设定是「现实段落四脚着地、梦境段落两脚站立」，游戏里自然是两脚站立。
// 与默认福瑞共用同一套 毛色 / 服装 / 头饰 / 眼睛 / 体型 选项：毛色 = 牛的体块主色。
function drawCowCharacter(c, x, y, r, ang, ch, opt = {}) {
  const fur = CHAR_FUR[ch.fur] || CHAR_FUR[0];
  const cloth = CHAR_CLOTH[ch.cloth] || CHAR_CLOTH[0];
  const eye = CHAR_EYE[ch.eye] || CHAR_EYE[0];
  const pose = characterPose(opt.time ?? gameTime, opt.phase || 0);
  const detail = r >= 22;
  const ink = '#16262e';
  const cBase = fur.color;                        // 体块主色
  const cLit = shadeHex(cBase, 1.26);             // 受光面
  const cMid = shadeHex(cBase, 1.0);              // 主面
  const cDim = shadeHex(cBase, 0.72);             // 背光面
  const cDark = fur.dark;                         // 蹄 / 角根 / 深斑
  const ellipse = (px, py, rx, ry, color) => {
    c.fillStyle = color; c.beginPath(); c.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2); c.fill();
  };
  const shape = (points, color, outline = true) => {
    c.fillStyle = color; c.beginPath(); points.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p));
    c.closePath(); c.fill();
    if (outline) { c.strokeStyle = ink; c.lineWidth = 1.1; c.stroke(); }
  };
  const line = (points, color, width = .7) => {
    c.strokeStyle = color; c.lineWidth = width; c.beginPath();
    points.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.stroke();
  };
  // 只描一圈闭合轮廓（不填充）。用法：先把各个「面」无描边地填完，最后补这一圈 ——
  // 否则后填的受光面 / 背光面会把最外圈墨线的内半边盖掉，导致轮廓粗细不均。
  const edge = (points, width = 1.1) => {
    c.strokeStyle = ink; c.lineWidth = width; c.beginPath();
    points.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); c.stroke();
  };
  c.save(); c.translate(x, y); c.scale(r / 20, r / 20); c.lineJoin = 'miter'; c.lineCap = 'butt';
  ellipse(0, 18, 21, 5, '#06191c55');

  // 牛尾：从**臀部**往左后下方垂的一根直尾杆 + 末端一块深色尾穗（低模不画曲线，两段折线即可）。
  // 起点放在臀部而不是绕点旋转：绕点旋转会把尾巴竖到左臂那一列，和胳膊连成一条同色竖块、看不出是尾巴。
  const sw = pose.tail * 2.5;
  shape([[-11, 6], [-15, 8], [-19 + sw, 14], [-14.5 + sw, 15.5]], cDim);
  shape([[-19 + sw, 14], [-14.5 + sw, 15.5], [-16 + sw, 20], [-20.5 + sw, 18.5]], cDark);

  // 两脚站立：僵直的方柱腿 + 布鞋（电影里那双旧布鞋）
  for (const side of [-1, 1]) {
    shape([[side * 4, 5], [side * 12, 5], [side * 11, 15], [side * 5, 15]], cDim);
    shape([[side * 5, 15], [side * 11, 15], [side * 13, 19], [side * 3, 19]], '#6f6a5c');
    shape([[side * 5, 15.4], [side * 11, 15.4], [side * 11, 17], [side * 5, 17]], '#8d8878', false);
    line([[side * 4, 5], [side * 12, 5]], ink, 1);                        // 髋部一条硬边，强调「方块腿」
  }

  c.save(); c.translate(0, pose.breath);
  // 躯干：**左右对称**的七边形低模体块 —— 顶面受光、主面中、右侧一块背光，体积全靠硬边色差。
  // 受光面 / 背光面都**不描边**、最后统一补一圈轮廓：低模的体积感只来自色块分界。
  const cowBody = [[-14, -13], [14, -13], [16, -5], [12, 8], [0, 10], [-12, 8], [-16, -5]];
  shape(cowBody, cMid, false);
  shape([[-14, -13], [14, -13], [11, -19], [-11, -19]], cLit, false);
  shape([[14, -13], [16, -5], [12, 8], [9, 6], [12, -3], [12, -12]], cDim, false);
  edge(cowBody);
  // 布衫（交领）：服装色的一块硬边梯形 + 深色斜襟（交领本来就不对称，这一处刻意保留）
  shape([[-12, -7], [12, -7], [11, 3], [-11, 3]], cloth.color);
  shape([[-12, -7], [1, -7], [-11, 3]], shadeHex(cloth.color, 0.7), false);
  shape([[-13, 2], [13, 2], [12, 8], [-12, 8]], '#31404a');               // 腰带
  shape([[-3, 1], [3, 1], [3, 8], [-3, 8]], '#d9b773');                   // 扣具
  c.fillStyle = '#6c694c'; c.fillRect(-1.4, 3, 2.8, 2);
  if (detail) line([[-10, -12], [10, -12]], '#ffffff44', 1);              // 肩线一道受光棱线
  // 手臂：一根硬边方柱 + 一块深色蹄（低模不做关节，整条手臂就是一根方块）
  for (const side of [-1, 1]) {
    shape([[side * 12, -5], [side * 19, -5], [side * 18, 6], [side * 13, 6]], cDim);
    shape([[side * 13, 6], [side * 18, 6], [side * 17, 10], [side * 14, 10]], cDark);
    line([[side * 12, -5], [side * 19, -5]], ink, 1);
  }
  // 下垂大耳：**先于头绘制**，耳根一路伸进头里由头盖住 —— 这样既不会露出接缝，也不会在脸内侧留下一道多余的描边。
  // 耳形是一块硬边梯形，整体绕耳根往外转 ~0.42rad，所以耳尖朝下外方垂（偶尔轻抖）。
  for (const side of [-1, 1]) {
    c.save(); c.translate(side * 11, -30); c.rotate(side * (0.42 + pose.ear * 0.6));
    shape([[0, -4], [side * 13, -2], [side * 12, 6], [0, 5]], cMid);
    shape([[side * 3, -1], [side * 11, 0], [side * 10, 5], [side * 3, 4]], '#d8a49a', false);
    c.restore();
  }
  // 头：一整块**左右对称**的八边形低模方头 —— 顶面受光、正面主色、右侧背光，体积全靠硬边色差；不画渐变
  const cowHead = [[-15, -24], [-13, -37], [13, -37], [15, -24], [15, -20], [9, -15], [-9, -15], [-15, -20]];
  shape(cowHead, cMid, false);
  shape([[-13, -37], [13, -37], [11, -33], [-11, -33]], cLit, false);
  shape([[11, -33], [13, -37], [15, -24], [15, -20], [12, -20], [12, -31]], cDim, false);
  edge(cowHead);
  // 一撮呆毛（硬边小三角，居中）
  shape([[-3, -37], [0, -44], [3, -37]], cDark, false);
  // 双角：两块硬边三角翻在头顶两侧（小牛犊的短角，不做弯曲）
  // 角是**深棕色**（原片描述：橘黄色的身体、肉色口鼻、两只深棕色的角），所以不能画成奶油色
  for (const side of [-1, 1]) {
    shape([[side * 7, -37], [side * 14, -45], [side * 11, -34]], '#5c3a26');
    shape([[side * 7, -37], [side * 11, -34], [side * 6, -33]], '#3d2517', false);
  }
  // 眼睛：低模的「木讷眼」—— 一块深色眼窝 + 一块**纯色方形瞳孔**，不画高光、不做瞳孔分层。
  // 原片就是这样（「瞳孔只是几个简单的几何色块」），所以这里刻意不画让眼睛「活起来」的反光。
  const look = Math.cos(ang) * 1.1;
  for (const side of [-1, 1]) {
    const ex = side * 6.5;
    c.save(); c.translate(ex + look, -26); c.scale(1, pose.blink);
    ellipse(0, 0, 2.9, 3, '#2b2b33');
    shape([[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]], eye.color, false);
    c.restore();
    line([[ex - 2.6, -31], [ex + 2.6, -31.4]], ink, 1);   // 平直一道眉，低模不做弧度
  }
  // 肉色口鼻（原片描述「肉色口鼻」）：一块硬边梯形 + 两个方鼻孔 + 嘴线
  shape([[-11, -19], [11, -19], [9, -9], [-9, -9]], '#dfa79c');
  shape([[3, -19], [11, -19], [9, -9], [2, -9]], '#c68c84', false);      // 右半块背光
  shape([[-5.5, -17], [-1.5, -17], [-1.5, -13.5], [-5.5, -13.5]], '#8d5b5c', false);
  shape([[1.5, -17], [5.5, -17], [5.5, -13.5], [1.5, -13.5]], '#8d5b5c', false);
  line([[-7, -10.8], [7, -10.8]], '#c98387', 1);
  // 围巾：一块硬边三角巾，不画飘带弧线
  shape([[9, -7], [18, pose.scarf], [21, 8 + pose.scarf], [13, 4]], '#bd824d');
  line([[14, -1], [17, 4 + pose.scarf]], '#f5cc84', 0.7);
  drawHat(c, 0, -30, 15, ch.hat);
  if (opt.weapon !== false) drawHoldWeapon(c, ang, opt.weaponType, detail);   // 武器与福瑞共用同一套模型
  c.restore(); c.restore();
}

function drawHat(c, x, y, hr, hat) {
  if (hat === 1) {           // 头盔
    c.fillStyle = '#8a8f98';
    c.beginPath(); c.arc(x, y - hr * 0.15, hr * 1.05, Math.PI, Math.PI * 2); c.fill();
    c.fillStyle = '#c0392b';
    c.fillRect(x - hr * 0.14, y - hr * 1.5, hr * 0.28, hr * 0.7);
  } else if (hat === 2) {    // 头巾
    c.fillStyle = '#e74c3c';
    c.fillRect(x - hr * 0.95, y - hr * 0.72, hr * 1.9, hr * 0.46);
    c.beginPath();
    c.moveTo(x + hr * 0.85, y - hr * 0.5);
    c.lineTo(x + hr * 1.9, y - hr * 0.1);
    c.lineTo(x + hr * 0.95, y + hr * 0.15);
    c.closePath(); c.fill();
  } else if (hat === 3) {    // 皇冠
    c.fillStyle = '#f1c40f';
    c.beginPath();
    c.moveTo(x - hr * 0.9, y - hr * 0.55);
    c.lineTo(x - hr * 0.6, y - hr * 1.5);
    c.lineTo(x - hr * 0.3, y - hr * 0.8);
    c.lineTo(x, y - hr * 1.75);
    c.lineTo(x + hr * 0.3, y - hr * 0.8);
    c.lineTo(x + hr * 0.6, y - hr * 1.5);
    c.lineTo(x + hr * 0.9, y - hr * 0.55);
    c.closePath(); c.fill();
  } else if (hat === 4) {    // 尖角
    c.fillStyle = '#9b59b6';
    c.beginPath();
    c.moveTo(x - hr * 0.9, y - hr * 0.4);
    c.lineTo(x - hr * 1.3, y - hr * 1.6);
    c.lineTo(x - hr * 0.4, y - hr * 0.85);
    c.closePath(); c.fill();
    c.beginPath();
    c.moveTo(x + hr * 0.9, y - hr * 0.4);
    c.lineTo(x + hr * 1.3, y - hr * 1.6);
    c.lineTo(x + hr * 0.4, y - hr * 0.85);
    c.closePath(); c.fill();
  }
}

// 首页悬浮预览 & 个性化实时预览（逻辑尺寸固定，按设备像素比放大绘制更清晰）
const CHAR_PREVIEWS = [
  { el: document.getElementById('char-preview'), lw: 240, lh: 200, r: 34, scale: 1 },
  { el: document.getElementById('char-preview2'), lw: 260, lh: 190, r: 36, scale: 1 },
];

// 把画布按它的 CSS 尺寸（×DPR）配好并清空，返回逻辑尺寸 { c, w, h }。
// 装备台 / 宠物台 / 铁砧特写这些「容器自适应」的画布都走这里。
function prepCanvas(cv) {
  const dpr = canvasDpr();
  const w = Math.max(1, Math.round(cv.clientWidth || cv.width));
  const h = Math.max(1, Math.round(cv.clientHeight || cv.height));
  const bw = Math.round(w * dpr), bh = Math.round(h * dpr);
  if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  return { c, w, h };
}

// 共用展示台背景：光环 + 地面阴影 + 符文圆台（人物 / 宠物特写都用它）。
// 台面锚在画布底部，所以人物只要按 h 反推 cy 就能「站」在台上。s = 整体缩放。
function paintStageBase(c, w, h, cy, s = 1, halo = null) {
  const g = c.createRadialGradient(w / 2, cy, 4, w / 2, cy, 92 * s);
  (halo || [['rgba(130,216,184,0.20)', 0], ['rgba(255,213,79,0)', 1]])
    .forEach(([col, at]) => g.addColorStop(at, col));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);

  c.fillStyle = 'rgba(0,0,0,0.28)';
  c.beginPath();
  c.ellipse(w / 2, h - 20, 32 * s, 8 * s, 0, 0, Math.PI * 2);
  c.fill();

  // 符文展示台：固定几何，不引入随机数影响玩法。
  c.strokeStyle = '#9fcdb75c'; c.lineWidth = 1;
  c.beginPath(); c.ellipse(w / 2, h - 19, 64 * s, 15 * s, 0, 0, Math.PI * 2); c.stroke();
  c.strokeStyle = '#f2cc8359';
  c.beginPath(); c.ellipse(w / 2, h - 19, 51 * s, 11 * s, 0, 0, Math.PI * 2); c.stroke();
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    c.fillStyle = '#b8d5ae';
    c.fillRect(w / 2 + Math.cos(a) * 64 * s - 1, h - 20 + Math.sin(a) * 15 * s, 2, 2);
  }
}

// 展示台缩放：越大的画布台面越大，但钳在 [0.8, 1.5] 之间，避免超大 / 超小屏走形
function stageScale(w, h) { return Math.max(0.8, Math.min(1.5, Math.min(w, h) / 200)); }

function renderCharPreviews(t) {
  const dpr = canvasDpr();
  CHAR_PREVIEWS.forEach(item => {
    const cv = item.el;
    if (!cv || !cv.offsetParent) return;   // 面板不可见时跳过
    const bw = Math.round(item.lw * dpr);
    const bh = Math.round(item.lh * dpr);
    if (cv.width !== bw || cv.height !== bh) { cv.width = bw; cv.height = bh; }
    const c = cv.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = item.lw, h = item.lh;
    c.clearRect(0, 0, w, h);

    const cy = h * 0.70;   // 脚底落地，呼吸和摇尾由模型自身驱动。
    paintStageBase(c, w, h, cy, 1);
    const r = item.r * charScale() * item.scale;
    drawCharacter(c, w / 2, cy, r, -0.25, meta.character, { weapon: true, time: t / 1000 });
  });
}

// 装备台：实时渲染人物（含当前出战的武器），画布随容器尺寸自适应
const GEAR_STAGE_CANVASES = [
  { id: 'gear-stage', rad: 0.30 },         // 装备台正中
];

function renderGearPreviews(t) {
  const wt = (meta.equipped.weapon && meta.equipped.weapon !== 'none') ? meta.equipped.weapon : 'rifle';
  GEAR_STAGE_CANVASES.forEach(item => {
    const cv = document.getElementById(item.id);
    if (!cv || !cv.offsetParent) return;
    const { c, w, h } = prepCanvas(cv);
    const r = Math.min(w, h) * item.rad * charScale();
    const cy = h - 26 - r * 0.95;
    paintStageBase(c, w, h, cy, stageScale(w, h));
    drawCharacter(c, w / 2, cy, r, -0.25, meta.character, { weapon: true, time: t / 1000, weaponType: wt });
  });
}

// 铁砧页上方：那一件装备自己的特写（武器 / 护甲 / 饰品各有自己的低模）
function renderGearSolo() {
  const cv = document.getElementById('gear-anvil-stage');
  if (!cv || !cv.offsetParent) return;
  const id = equipSelId;
  if (!id || !gearDef(id)) return;
  const { c, w, h } = prepCanvas(cv);
  const cy = h * 0.62;
  paintStageBase(c, w, h, cy, stageScale(w, h));
  c.save();
  c.translate(w / 2, cy);
  drawGearSolo(c, id, Math.min(w, h) * 0.36);      // 悬在展示台上方（cy 略高于台面）
  c.restore();
}

// 宠物台 / 铁砧特写：与局内共用 drawPetModel，附带等级 / 星级光环
let petPreviewSel = null;      // 当前预览的宠物 id
const PET_STAGE_CANVASES = [
  { id: 'pet-stage', rad: 0.16 },
  { id: 'pet-anvil-stage', rad: 0.15 },
];

function renderPetPreviews(t) {
  PET_STAGE_CANVASES.forEach(item => {
    const cv = document.getElementById(item.id);
    if (!cv || !cv.offsetParent) return;
    const { c, w, h } = prepCanvas(cv);
    const sel = petPreviewSel || meta.equipped.pet;
    const type = (sel && sel !== 'none' && PET_DEFS[sel]) ? sel : 'dragon';
    const d = petDev(type);
    const bob = Math.sin(t / 700) * 6;
    const cy = h * 0.52 + bob;
    const halo = d.star >= 3
      ? [['rgba(255,213,79,0.30)', 0], ['rgba(255,213,79,0)', 1]]
      : [['rgba(255,150,60,0.18)', 0], ['rgba(255,213,79,0)', 1]];
    paintStageBase(c, w, h, cy, stageScale(w, h), halo);
    if (d.star >= 3) {
      for (let i = 0; i < d.star; i++) {
        const ang = t / 900 + i * (Math.PI * 2 / d.star);
        c.fillStyle = 'rgba(255,236,150,0.9)';
        c.beginPath();
        c.arc(w / 2 + Math.cos(ang) * 52, cy + Math.sin(ang) * 34, 2.2, 0, Math.PI * 2);
        c.fill();
      }
    }
    drawPetModel(c, w / 2, cy, Math.min(w, h) * item.rad, t / 1000, type, { stage: petStage(d) });
  });
}

function charPreviewLoop(t) {
  const menu = document.getElementById('menu');
  if (menu && !menu.classList.contains('hidden')) {
    renderCharPreviews(t);
    renderPetPreviews(t);
    renderGearPreviews(t);
    renderGearSolo();
  }
  requestAnimationFrame(charPreviewLoop);
}
