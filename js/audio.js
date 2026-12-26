// ==================== 音效 · 打击反馈（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：WebAudio 实时合成音效 / 背景音乐循环 / 同类音效节流 / 联机打击音效转发（netSfxTap + SFX_BY_KEY）
//      伤害数字与浮动文字（spawnDamageNumber / spawnFloatText）/ 居中横幅（showBanner）。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js（普通 <script>，共享全局作用域）。
// 维护：新音效先在 sfx* 里 netSfxTap(key)，再加进 SFX_BY_KEY；新飘字统一走 spawnDamageNumber / spawnFloatText。
let audioCtx = null;
let musicTimer = null;
let musicStep = 0;

// ==================== 音效 / 打击反馈 ====================
function initAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function soundEnabled() { return meta.settings.sound; }

function beep(freq, dur, type, vol) {
  if (!audioCtx || !soundEnabled()) return;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type || 'square';
  o.frequency.value = freq;
  g.gain.value = vol || 0.05;
  o.connect(g); g.connect(audioCtx.destination);
  o.start();
  g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
  o.stop(audioCtx.currentTime + dur);
}

function audioReady() { return !!audioCtx && soundEnabled(); }

// 噪声源：只生成一次并循环复用，避免每次音效都重新填充缓冲区
let noiseBuf = null;
function noiseSource() {
  if (!noiseBuf) {
    const n = Math.floor(audioCtx.sampleRate * 1.5);
    noiseBuf = audioCtx.createBuffer(1, n, audioCtx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = rngFx() * 2 - 1;
  }
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuf;
  src.loop = true;
  return src;
}

// 噪声 + 滤波扫频：用于雷击炸裂、火焰呼啸、冰晶碎响等质感
function noiseHit(dur, vol, type, f0, f1, q) {
  const t = audioCtx.currentTime;
  const src = noiseSource();
  const flt = audioCtx.createBiquadFilter();
  const g = audioCtx.createGain();
  flt.type = type || 'lowpass';
  flt.frequency.setValueAtTime(Math.max(30, f0), t);
  if (f1 && f1 !== f0) flt.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
  if (q) flt.Q.value = q;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.015, dur * 0.25));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(flt); flt.connect(g); g.connect(audioCtx.destination);
  src.start(t); src.stop(t + dur + 0.03);
}

// 频率下滑音：用于低频轰隆、下坠感
function sweep(f0, f1, dur, type, vol) {
  const t = audioCtx.currentTime;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type || 'sine';
  o.frequency.setValueAtTime(Math.max(30, f0), t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.3));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(t); o.stop(t + dur + 0.03);
}

// 同类音效节流：一次命中多名敌人时不至于叠成噪音墙
const sfxLast = {};
function sfxReady(key, gap) {
  const t = performance.now();
  if ((sfxLast[key] || 0) + gap > t) return false;
  sfxLast[key] = t;
  return true;
}

// 房主：把「这一刻发生的打击事件」记下来，随快照节拍下发给客机（客机不跑逻辑，音效无从产生）。
//   **在「事件层」记，不在「播放层」记**（放在 audioReady / sfxReady 之前）：
//   客机听不听得到该由**客机自己的音效设置**决定，不该被房主关没关声音带着走；
//   而节流那一套客机自己也会做一遍（它调的就是下面这些函数），所以不会变成噪音墙。
//   一拍之内同类只留一条 —— 音效本来就有 40~120ms 的节流，快照间隔是 55ms，一条正好。
function netSfxTap(key) {
  if (netRole !== 'host') return;
  if (netSfxQueue.indexOf(key) >= 0 || netSfxQueue.length >= NET_SFX_MAX) return;
  netSfxQueue.push(key);
}

// 音效 key → 播放函数（客机照着重放房主播过的音效）
const SFX_BY_KEY = {
  shoot: sfxShoot, hit: sfxHit, kill: sfxKill, explode: sfxExplode,
  fireball: sfxFireball, thunder: sfxThunder, ice: sfxIce, hurt: sfxHurt,
};

function sfxShoot() {
  netSfxTap('shoot');
  if (!audioReady()) return;
  beep(540, 0.04, 'square', 0.015);
  noiseHit(0.06, 0.012, 'highpass', 1400, 700);
}
function sfxHit() {
  netSfxTap('hit');
  if (!audioReady() || !sfxReady('hit', 40)) return;
  noiseHit(0.07, 0.03, 'bandpass', 1100, 320, 1.1);
  beep(190, 0.05, 'sawtooth', 0.02);
}
function sfxKill() {
  netSfxTap('kill');
  if (!audioReady() || !sfxReady('kill', 60)) return;
  sweep(320, 70, 0.22, 'square', 0.045);
  noiseHit(0.2, 0.028, 'lowpass', 900, 220);
}
function sfxPickup() {
  if (!audioReady() || !sfxReady('pickup', 40)) return;
  beep(880, 0.05, 'sine', 0.032);
  setTimeout(() => audioReady() && beep(1318, 0.07, 'sine', 0.026), 45);
}
function sfxLevelup() {
  if (!audioReady()) return;
  beep(660, 0.09, 'triangle', 0.045);
  setTimeout(() => audioReady() && beep(990, 0.12, 'triangle', 0.045), 90);
  setTimeout(() => audioReady() && beep(1320, 0.16, 'triangle', 0.04), 190);
}
// 爆炸：低频冲击 + 轰鸣噪声
function sfxExplode() {
  netSfxTap('explode');
  if (!audioReady() || !sfxReady('boom', 70)) return;
  sweep(170, 42, 0.34, 'sine', 0.085);
  noiseHit(0.38, 0.065, 'lowpass', 1500, 130);
}
// 火球：呼啸的火焰声（带通由低扫到高，像火球破空）
function sfxFireball() {
  netSfxTap('fireball');
  if (!audioReady() || !sfxReady('fire', 80)) return;
  noiseHit(0.32, 0.05, 'bandpass', 260, 1100, 0.9);
  sweep(190, 65, 0.3, 'sawtooth', 0.028);
}
// 雷击：先脆裂的电弧，再跟一声滚动的低频雷声
function sfxThunder() {
  netSfxTap('thunder');
  if (!audioReady() || !sfxReady('thunder', 90)) return;
  noiseHit(0.07, 0.1, 'highpass', 2600, 1200);
  sweep(920, 90, 0.26, 'square', 0.045);
  noiseHit(0.5, 0.055, 'lowpass', 600, 110);
}
// 冰刺：清脆的晶体破空与碎裂
function sfxIce() {
  netSfxTap('ice');
  if (!audioReady() || !sfxReady('ice', 70)) return;
  beep(2280, 0.05, 'triangle', 0.03);
  sweep(1800, 780, 0.13, 'sine', 0.022);
  noiseHit(0.12, 0.028, 'highpass', 3200, 1600);
}
function sfxHurt() {
  netSfxTap('hurt');
  if (!audioReady() || !sfxReady('hurt', 120)) return;
  sweep(250, 95, 0.2, 'sawtooth', 0.05);
  noiseHit(0.16, 0.03, 'lowpass', 800, 260);
}
// 时缓：时间被拉长的下坠音
function sfxSlow() {
  if (!audioReady()) return;
  sweep(880, 180, 0.55, 'sine', 0.045);
  noiseHit(0.5, 0.02, 'lowpass', 900, 200);
}

const SCALE = [220, 262, 294, 330, 392, 440];
function startMusic() {
  stopMusic();
  if (!soundEnabled()) return;
  musicStep = 0;
  musicTimer = setInterval(() => {
    if (!audioCtx || !soundEnabled()) return;
    beep(SCALE[musicStep % SCALE.length], 0.35, 'triangle', 0.028);
    musicStep++;
  }, 420);
}
function stopMusic() {
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}

function spawnDamageNumber(x, y, value, color, crit) {
  const val = Math.round(value);
  // V1.73：重叠伤害合并 —— 散弹多弹丸 / 多段命中在 0.18s 内落在同一位置的同色数字相加为一条，
  //   避免一串「6 6 6 6 6 6」糊在敌人脸上；暴击与普通分开、不同颜色（护盾蓝 / 伤害黄）分开。
  for (let i = damageNumbers.length - 1; i >= 0; i--) {
    const d = damageNumbers[i];
    if (d.text !== undefined || !!d.crit !== !!crit || d.color !== color) continue;
    const maxLife = d.maxLife || (d.crit ? 1.0 : 0.8);
    if (maxLife - d.life > 0.18) continue;
    if (Math.abs(d.x - x) > 16 || Math.abs(d.y - y) > 16) continue;
    d.value += val;
    d.life = Math.max(d.life, maxLife);
    d.merged = (d.merged || 1) + 1;
    if (netRole === 'host') netFxQueue.push([r1(d.x), r1(d.y), val, color, 0, crit ? 1 : 0]);
    return;
  }
  if (damageNumbers.length >= DAMAGE_NUMBER_MAX) damageNumbers.shift();
  const life = crit ? 1.0 : 0.8;
  damageNumbers.push({ x, y, value: val, color, crit: !!crit, life, maxLife: life, vy: -55 });
  // V1.37 双人：房主把打击反馈攒起来，随快照一起下发（客机不跑模拟，否则它看不到任何伤害数字）
  if (netRole === 'host') netFxQueue.push([r1(x), r1(y), val, color, 0, crit ? 1 : 0]);
}

// 浮动文字（提示类，如「树怪苏醒！」）
function spawnFloatText(x, y, text, color) {
  if (damageNumbers.length >= DAMAGE_NUMBER_MAX) damageNumbers.shift();
  damageNumbers.push({ x, y, text, color, life: 1.4, vy: -40 });
  if (netRole === 'host') netFxQueue.push([r1(x), r1(y), text, color, 1]);
}

// 居中横幅提示
function showBanner(text, dur) { banner.text = text; banner.t = dur || 1.6; }
function updateDamageNumbers(dt) {
  // V1.59 性能：原地压缩 + 上限裁剪（避免每帧 filter 分配新数组与长时间堆积）
  let j = 0;
  for (let i = 0; i < damageNumbers.length; i++) {
    const d = damageNumbers[i];
    d.life -= dt; d.y += d.vy * dt;
    if (d.life > 0) damageNumbers[j++] = d;
  }
  damageNumbers.length = j;
  if (j > DAMAGE_NUMBER_MAX) damageNumbers.splice(0, j - DAMAGE_NUMBER_MAX);
}
function drawDamageNumbers() {
  if (!damageNumbers.length) return;
  ctx.textAlign = 'center';
  let lastCrit = null;     // V1.59 性能：字体 / 透明度只在变化时切换
  let lastAlpha = -1;
  for (let i = 0; i < damageNumbers.length; i++) {
    const d = damageNumbers[i];
    const a = d.life > 1 ? 1 : (d.life < 0 ? 0 : d.life);
    if (a !== lastAlpha) { ctx.globalAlpha = a; lastAlpha = a; }
    ctx.fillStyle = d.color;
    const crit = !!d.crit;
    // V1.45：弱点 / 斩首用加粗放大的「暴击样式」（数字后带「!」）
    if (crit !== lastCrit) { ctx.font = crit ? 'bold 22px sans-serif' : 'bold 14px sans-serif'; lastCrit = crit; }
    const txt = d.text !== undefined ? d.text : (crit ? d.value + '!' : d.value);
    if (crit) {
      // V1.65 美术：暴击 / 处决数字出现瞬间的轻微放大回弹（只对少量暴击字生效，不逐字建路径）
      const age = Math.max(0, 1.0 - d.life);
      const pop = age < 0.12 ? 1 + (0.12 - age) * 2.2 : 1;
      if (pop > 1.001) {
        ctx.save(); ctx.translate(d.x, d.y); ctx.scale(pop, pop); ctx.fillText(txt, 0, 0); ctx.restore();
      } else ctx.fillText(txt, d.x, d.y);
    } else ctx.fillText(txt, d.x, d.y);
  }
  ctx.globalAlpha = 1;
}
