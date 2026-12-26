// ==================== 首领 / 敌人模型 / 头像绘制（自 js/game.js 拆出 · V1.91 重构） ====================
// 负责：Boss 地面指示与读条（drawBossTelegraph）、树人 / 毁灭树人 / 残垣 / 树灵（mixHex / drawTreant / drawRuinBoss / drawRuinGround / drawRuinAir / drawForestAllies）、
//      旧敌人模型与天气元素（drawEnemyModelLegacy / drawWeatherMobArt）、敌人模型总入口 drawEnemyModel 与头像绘制 drawAvatar。
// 加载顺序：js/data.js → js/core.js → js/audio.js → js/dev.js → js/net.js → js/social.js → js/gear.js → js/pet.js → js/scenes.js → js/hidden.js → js/site.js → js/skills.js → js/charart.js → js/actors.js → js/enemyart.js → js/game.js。
// 维护：纯绘制、只读世界；新增敌人外观走 drawEnemyModel 分支（头像复用 drawEnemyModel(fake, color, avatarCtx)）。

// Boss 地面指示 + 读条（V1.25：冲刺蓄力 / 召唤阵 / 位移拖影）
function drawBossTelegraph() {
  for (const e of enemies) {
    if (e.type !== 'boss') continue;

    // 召唤阵：先画预警圈，读条结束才冒怪（位置提前告知，可以提前走开或准备清场）
    if (e.castT > 0) {
      const prog = Math.min(1, Math.max(0, 1 - e.castT / BOSS_SUMMON.wind));
      const hot = prog > 0.72;
      ctx.save();
      ctx.fillStyle = `rgba(77,208,122,${0.10 + prog * 0.22})`;
      ctx.beginPath(); ctx.arc(e.castX, e.castY, BOSS_SUMMON.r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = hot ? 'rgba(160,255,190,0.95)' : 'rgba(77,208,122,0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(e.castX, e.castY, BOSS_SUMMON.r, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(e.castX, e.castY, BOSS_SUMMON.r * prog, 0, Math.PI * 2); ctx.stroke();
      ctx.textAlign = 'center';
      ctx.font = 'bold 11px sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.fillStyle = hot ? '#c8ffd8' : '#8fe8a8';
      ctx.strokeText('召唤阵', e.castX, e.castY - BOSS_SUMMON.r - 6);
      ctx.fillText('召唤阵', e.castX, e.castY - BOSS_SUMMON.r - 6);
      ctx.restore();
    }

    // V1.78 场景 Boss：弹幕模块前摇（熔岩弹幕 / 冰晶弹幕）；V1.82 加蓄能光球 + 环绕粒子 + 招式名 / 读条
    if (e.sbFanWind > 0) {
      const cfgF = SCENE_BOSS_CFG[e.kind];
      const wind = cfgF ? cfgF.fan.wind * sceneBossWindMul(e) : 0.5;
      const prog = Math.min(1, Math.max(0, 1 - e.sbFanWind / Math.max(0.01, wind)));
      const frost = e.kind === 'frost_lord';
      const tgt = nearestSoldier(e.x, e.y) || squad;
      const aimAng = tgt ? Math.atan2(tgt.y - e.y, tgt.x - e.x) : -Math.PI / 2;
      ctx.save();
      ctx.strokeStyle = frost ? `rgba(170,230,255,${0.45 + prog * 0.5})` : `rgba(255,170,80,${0.45 + prog * 0.5})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8 + prog * 12, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = frost ? `rgba(190,235,255,${0.2 + prog * 0.35})` : `rgba(255,180,90,${0.2 + prog * 0.4})`;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      ctx.moveTo(e.x + Math.cos(aimAng) * e.r, e.y + Math.sin(aimAng) * e.r);
      ctx.lineTo(e.x + Math.cos(aimAng) * (e.r + 90 + prog * 30), e.y + Math.sin(aimAng) * (e.r + 90 + prog * 30));
      ctx.stroke();
      ctx.setLineDash([]);
      const gx = e.x + Math.cos(aimAng) * (e.r + 6), gy = e.y + Math.sin(aimAng) * (e.r + 6);
      const gr = 6 + prog * 11;
      const pg = ctx.createRadialGradient(gx, gy, 1, gx, gy, gr * 1.9);
      if (frost) {
        pg.addColorStop(0, `rgba(240,252,255,${0.5 + prog * 0.4})`);
        pg.addColorStop(0.5, `rgba(130,210,255,${0.35 + prog * 0.3})`);
        pg.addColorStop(1, 'rgba(80,160,240,0)');
      } else {
        pg.addColorStop(0, `rgba(255,245,190,${0.55 + prog * 0.4})`);
        pg.addColorStop(0.5, `rgba(255,150,55,${0.4 + prog * 0.35})`);
        pg.addColorStop(1, 'rgba(200,50,10,0)');
      }
      ctx.fillStyle = pg;
      ctx.beginPath(); ctx.arc(gx, gy, gr * 1.9, 0, Math.PI * 2); ctx.fill();
      for (let k = 0; k < 5; k++) {
        const a = gameTime * (frost ? 2.4 : 4.2) + k * Math.PI * 0.4;
        const rr = e.r + 16 + 8 * Math.sin(gameTime * 6 + k);
        ctx.fillStyle = frost ? `rgba(220,246,255,${0.45 + prog * 0.35})` : `rgba(255,${170 + (k % 2) * 40},80,${0.45 + prog * 0.4})`;
        ctx.beginPath(); ctx.arc(e.x + Math.cos(a) * rr, e.y + Math.sin(a) * rr, 2.2 + prog * 1.3, 0, Math.PI * 2); ctx.fill();
      }
      const bw = Math.max(54, e.r * 2.6), bh = 5;
      const bx = e.x - bw / 2, by = e.y - e.r - 34;
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = frost ? '#9fe0ff' : '#ffae4a'; ctx.fillRect(bx, by, bw * prog, bh);
      ctx.textAlign = 'center'; ctx.font = 'bold 10px "Microsoft YaHei", sans-serif';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.fillStyle = frost ? '#d6f3ff' : '#ffd08a';
      const ft = (frost ? '冰晶弹幕' : '熔岩弹幕') + (e.phase2 ? ' · 狂暴' : '');
      ctx.strokeText(ft, e.x, by - 4); ctx.fillText(ft, e.x, by - 4);
      ctx.restore();
    }
    // V1.78 寒冰吐息：正面扇形预警（角度锁定，范围与判定一致）
    if (e.sbBreathT > 0) {
      const cfgB = SCENE_BOSS_CFG.frost_lord.aoe;
      const wind = e.sbBreathMax || cfgB.wind;
      const prog = Math.min(1, Math.max(0, 1 - e.sbBreathT / wind));
      const ang = e.sbBreathAng || 0;
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.fillStyle = `rgba(120,200,255,${0.10 + prog * 0.16})`;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, cfgB.range, ang - cfgB.arcHalf, ang + cfgB.arcHalf); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = prog > 0.7 ? `rgba(210,245,255,${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : 'rgba(150,220,255,0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, cfgB.range, ang - cfgB.arcHalf, ang + cfgB.arcHalf); ctx.closePath(); ctx.stroke();
      ctx.strokeStyle = `rgba(210,245,255,${0.35 + prog * 0.45})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([7, 6]);
      ctx.beginPath(); ctx.arc(0, 0, cfgB.range * (0.3 + prog * 0.68), ang - cfgB.arcHalf, ang + cfgB.arcHalf); ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    if (e.skillState === 'charge') {
      const wind = e.chargeWind || BOSS_SKILL.chargeTime;         // 连冲的后续段前摇更短
      const prog = Math.min(1, Math.max(0, 1 - e.skillT / wind));
      // 指示带长度 = 这次冲刺真实能走的距离（撞边界 / 场地限制会缩短），箭头尖端就是落点
      const len = bossDashReach(e, e.skillDirX, e.skillDirY);
      const w = e.r * 2.4;
      const hot = prog > 0.72;                                  // 临近释放：警示加强
      const pulse = hot ? 0.5 + 0.5 * Math.sin(gameTime * 26) : 0;

      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(Math.atan2(e.skillDirY, e.skillDirX));

      // 危险区域底色（随蓄力变亮）
      ctx.fillStyle = `rgba(255,${hot ? 40 : 80},70,${0.10 + prog * 0.26})`;
      ctx.fillRect(0, -w / 2, len, w);

      // 由内向外推进的蓄力填充
      if (prog > 0) {
        const g = ctx.createLinearGradient(0, 0, len * prog, 0);
        g.addColorStop(0, `rgba(255,205,70,${0.45 * prog})`);
        g.addColorStop(1, `rgba(255,90,45,${0.55 * prog})`);
        ctx.fillStyle = g;
        ctx.fillRect(0, -w / 2, len * prog, w);
      }

      // 边框：快释放时闪烁
      ctx.strokeStyle = hot ? `rgba(255,${60 + 130 * pulse},70,1)` : 'rgba(255,115,90,0.85)';
      ctx.lineWidth = 2;
      ctx.strokeRect(0, -w / 2, len, w);

      // 两侧流动虚线（指示冲刺方向）
      ctx.setLineDash([14, 10]);
      ctx.lineDashOffset = -gameTime * 90;
      ctx.strokeStyle = 'rgba(255,225,150,0.7)';
      ctx.beginPath();
      ctx.moveTo(0, -w / 2); ctx.lineTo(len, -w / 2);
      ctx.moveTo(0, w / 2); ctx.lineTo(len, w / 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 冲刺终点的箭头
      ctx.fillStyle = hot ? `rgba(255,${80 + 130 * pulse},70,0.95)` : 'rgba(255,125,95,0.7)';
      ctx.beginPath();
      ctx.moveTo(len, -w / 2 - 9);
      ctx.lineTo(len + 22, 0);
      ctx.lineTo(len, w / 2 + 9);
      ctx.closePath(); ctx.fill();
      // V1.82 熔核巨像 · 熔核冲锋：路径上铺锯齿熔岩裂纹 + 前涌炽热熔球
      if (e.kind === 'ember_colossus') {
        ctx.save();
        ctx.strokeStyle = `rgba(255,${150 + Math.round(pulse * 80)},60,${0.35 + prog * 0.45})`;
        ctx.lineWidth = 1.6;
        ctx.lineCap = 'round';
        const segs = Math.max(3, Math.floor(len / 46));
        for (let k = 0; k < segs; k++) {
          const sx = (k + 0.5) * (len / segs);
          ctx.beginPath();
          ctx.moveTo(sx, -w * 0.28);
          ctx.lineTo(sx + 10, -w * 0.08);
          ctx.lineTo(sx - 6, w * 0.1);
          ctx.lineTo(sx + 12, w * 0.3);
          ctx.stroke();
        }
        for (let k = 0; k < 6; k++) {
          const ph = (gameTime * 1.4 + k / 6) % 1;
          const bx = ph * len;
          const by = Math.sin(k * 2.1 + gameTime * 3) * w * 0.26;
          ctx.fillStyle = `rgba(255,210,120,${((0.25 + prog * 0.5) * (1 - Math.abs(ph - 0.5) * 1.2)).toFixed(3)})`;
          ctx.beginPath(); ctx.arc(bx, by, w * 0.09 * (0.7 + 0.3 * Math.sin(gameTime * 12 + k)), 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();

      // 蓄力环：随进度向 Boss 收紧
      ctx.strokeStyle = hot ? `rgba(255,${70 + 130 * pulse},70,0.95)` : 'rgba(255,195,85,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 26 - 22 * prog, 0, Math.PI * 2); ctx.stroke();

      // 头顶读条 + 阶段文字
      ctx.save();
      const bw = Math.max(56, e.r * 3), bh = 7;
      const bx = e.x - bw / 2, by = e.y - e.r - 32;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      const bar = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      bar.addColorStop(0, '#ffd24a');
      bar.addColorStop(0.6, '#ff9a3b');
      bar.addColorStop(1, '#ff4a4a');
      ctx.fillStyle = bar;
      ctx.fillRect(bx, by, bw * prog, bh);
      ctx.strokeStyle = hot ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bw, bh);
      ctx.textAlign = 'center';
      ctx.font = 'bold 11px sans-serif';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.fillStyle = hot ? '#ff8a5c' : '#ffd98a';
      const comboMax = SCENE_BOSS_CFG[e.kind] ? 2 : 3;
      const txt = hot ? '即将冲刺！'
        : (e.chargeCombo > 0 ? `连冲 ${e.chargeCombo + 1}/${comboMax}`
          : (e.kind === 'ember_colossus' ? '熔核冲锋' : e.kind === 'frost_lord' ? '寒冰冲锋' : '冲刺蓄力'));
      ctx.strokeText(txt, e.x, by - 5);
      ctx.fillText(txt, e.x, by - 5);
      ctx.restore();
    } else if (e.dashT > 0) {
      // 位移中：拖影 + 冲击环（冲锋用暖橙，其它位移用淡金，便于区分是不是伤害技）
      const hotDash = e.dashKind === 'charge';
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 1; i <= 4; i++) {
        const d = i * e.r * 0.75;
        ctx.fillStyle = hotDash
          ? `rgba(255,${170 - i * 25},60,${0.26 - i * 0.05})`
          : `rgba(255,215,160,${0.22 - i * 0.045})`;
        ctx.beginPath();
        ctx.arc(e.x - e.skillDirX * d, e.y - e.skillDirY * d, Math.max(2, e.r * (1 - i * 0.14)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = hotDash ? 'rgba(255,180,90,0.9)' : 'rgba(255,225,175,0.7)';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r + 8, 0, Math.PI * 2); ctx.stroke();
    }
  }
}

// 树怪：以树木的造型为基础，加上发光的眼睛、锯齿嘴与四肢
// friendly = 友方树灵（树林庇护后站在树旁唤醒）：换成圆眼 + 微笑 + 头顶嫩芽，不再是树怪的恐怖表情
// V1.54：颜色混合（用于灰化树怪直接换色，替代昂贵的 ctx.filter = grayscale）
function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ar = pa >> 16 & 255, ag = pa >> 8 & 255, ab = pa & 255;
  const br = pb >> 16 & 255, bg = pb >> 8 & 255, bb = pb & 255;
  return `rgb(${Math.round(ar + (br - ar) * t)},${Math.round(ag + (bg - ag) * t)},${Math.round(ab + (bb - ab) * t)})`;
}

function drawTreant(e, friendly) {
  const r = e.r;
  const sway = Math.sin(gameTime * 2.2) * r * 0.08;
  const walk = Math.sin(gameTime * 7);            // 双腿交替
  const swing = Math.sin(gameTime * 5);           // 双臂摆动
  const t = nearestSoldier(e.x, e.y);
  const ang = t ? Math.atan2(t.y - e.y, t.x - e.x) : Math.PI / 2;
  const face = Math.cos(ang) >= 0 ? 1 : -1;       // 朝向（眼睛/瞳孔偏移）
  // V1.54：灰化从属树怪按 greyT 0→1 平滑褪色（只换色，不用 canvas filter，避免多树时整帧掉帧）
  const gk = !friendly && e.greyT ? Math.max(0, Math.min(1, e.greyT)) : 0;
  const gc = (col, gray) => gk > 0 ? mixHex(col, gray, gk) : col;
  const pal = sceneFloraPalette();   // V1.75：树怪随场景变成枯木 / 雪树；V1.89：友方树灵同样随场景配色（不再固定森林绿）
  const rootCol = pal ? pal.trunk : '#4a3320';
  const trunkCol = pal ? pal.trunk : '#5d3f24';
  const trunkHi = pal ? pal.trunkHi : '#8a6338';

  ctx.save();
  ctx.translate(e.x, e.y);

  // 地面阴影
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(0, r * 0.95, r * 0.8, r * 0.28, 0, 0, Math.PI * 2); ctx.fill();

  // V1.53 美术：友方树灵的柔光 / 汇聚中树怪向心光环
  if (friendly) {
    const gl = ctx.createRadialGradient(0, -r * 1.1, r * 0.2, 0, -r * 1.1, r * 1.6);
    gl.addColorStop(0, 'rgba(160,240,150,0.16)');
    gl.addColorStop(1, 'rgba(160,240,150,0)');
    ctx.fillStyle = gl;
    ctx.beginPath(); ctx.arc(0, -r * 1.1, r * 1.6, 0, Math.PI * 2); ctx.fill();
  } else if (e.conv) {
    const pulse = 0.5 + 0.5 * Math.sin(gameTime * 8 + e.x * 0.02);
    ctx.strokeStyle = `rgba(180,255,140,${0.4 + pulse * 0.35})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, r * 0.15, r * 1.18, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,225,150,0.6)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([6, 5]); ctx.lineDashOffset = gameTime * 28;
    ctx.beginPath(); ctx.arc(0, r * 0.15, r * 0.9, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }

  // 双腿
  drawTaper(-r * 0.24, r * 0.3, -r * 0.5, r * 0.68, -r * 0.46 + walk * r * 0.12, r * 0.98, r * 0.24, r * 0.13, gc(rootCol, '#4a4d4a'));
  drawTaper(r * 0.24, r * 0.3, r * 0.5, r * 0.68, r * 0.46 - walk * r * 0.12, r * 0.98, r * 0.24, r * 0.13, gc(rootCol, '#4a4d4a'));

  // 下摆根系
  ctx.fillStyle = gc(rootCol, '#4a4d4a');
  ctx.beginPath();
  ctx.moveTo(-r * 0.52, r * 0.4);
  ctx.quadraticCurveTo(-r * 0.36, -r * 0.05, -r * 0.16, -r * 0.12);
  ctx.lineTo(r * 0.16, -r * 0.12);
  ctx.quadraticCurveTo(r * 0.36, -r * 0.05, r * 0.52, r * 0.4);
  ctx.lineTo(r * 0.2, r * 0.5);
  ctx.lineTo(-r * 0.2, r * 0.5);
  ctx.closePath();
  ctx.fill();

  // 双臂 + 手指
  drawTaper(-r * 0.2, -r * 0.6, -r * 0.8, -r * 0.78 - swing * r * 0.3, -r * 1.12, -r * 0.34 + swing * r * 0.45, r * 0.22, r * 0.11, gc(rootCol, '#4a4d4a'));
  drawTaper(r * 0.2, -r * 0.6, r * 0.8, -r * 0.78 + swing * r * 0.3, r * 1.12, -r * 0.34 - swing * r * 0.45, r * 0.22, r * 0.11, gc(rootCol, '#4a4d4a'));
  for (let i = -1; i <= 1; i++) {
    drawTaper(-r * 1.12, -r * 0.34 + swing * r * 0.45, -r * 1.3, -r * 0.46 + swing * r * 0.5, -r * 1.48, -r * 0.54 + swing * r * 0.5 + i * r * 0.18, r * 0.09, r * 0.05, gc(rootCol, '#3a3d3a'));
    drawTaper(r * 1.12, -r * 0.34 - swing * r * 0.45, r * 1.3, -r * 0.46 - swing * r * 0.5, r * 1.48, -r * 0.54 - swing * r * 0.5 + i * r * 0.18, r * 0.09, r * 0.05, gc(rootCol, '#3a3d3a'));
  }

  // 树干
  drawTaper(0, r * 0.4, sway * 0.3, -r * 0.4, sway * 0.5, -r * 1.0, r * 0.42, r * 0.3, gc(trunkCol, '#585d59'));
  drawTaper(-r * 0.09, r * 0.3, sway * 0.3 - r * 0.08, -r * 0.4, sway * 0.5 - r * 0.08, -r * 0.95, r * 0.09, r * 0.05, gc(trunkHi, '#7c837d'));

  // 眼睛 + 嘴：树怪是红光呼吸 + 锯齿嘴；友方树灵是亮绿圆眼 + 微笑
  const fx = sway * 0.5 + face * r * 0.04, fy = -r * 0.36;
  if (friendly) {
    ctx.fillStyle = '#2c3a22';
    ctx.beginPath(); ctx.ellipse(fx - r * 0.18, fy, r * 0.14, r * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(fx + r * 0.18, fy, r * 0.14, r * 0.16, 0, 0, Math.PI * 2); ctx.fill();
    const soft = 0.78 + 0.22 * Math.sin(gameTime * 4);
    ctx.fillStyle = `rgba(150,230,120,${soft})`;
    ctx.beginPath(); ctx.arc(fx - r * 0.18, fy - r * 0.02, r * 0.085, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fx + r * 0.18, fy - r * 0.02, r * 0.085, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.beginPath(); ctx.arc(fx - r * 0.21, fy - r * 0.06, r * 0.03, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fx + r * 0.15, fy - r * 0.06, r * 0.03, 0, Math.PI * 2); ctx.fill();
    // 微笑弧
    ctx.strokeStyle = '#2c3a22';
    ctx.lineWidth = Math.max(1.5, r * 0.09);
    ctx.beginPath();
    ctx.arc(fx, fy + r * 0.14, r * 0.17, 0.18 * Math.PI, 0.82 * Math.PI);
    ctx.stroke();
    // V1.53 美术：脸颊红晕
    ctx.fillStyle = 'rgba(255,165,150,0.35)';
    ctx.beginPath(); ctx.ellipse(fx - r * 0.34, fy + r * 0.14, r * 0.09, r * 0.055, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(fx + r * 0.34, fy + r * 0.14, r * 0.09, r * 0.055, 0, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = gc('#241408', '#262827');
    ctx.beginPath(); ctx.ellipse(fx - r * 0.18, fy, r * 0.14, r * 0.12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(fx + r * 0.18, fy, r * 0.14, r * 0.12, 0, 0, Math.PI * 2); ctx.fill();
    const glow = 0.7 + 0.3 * Math.sin(gameTime * 6);
    ctx.fillStyle = gk > 0 ? `rgba(${Math.round(255 - gk * 70)},${Math.round(86 + gk * 110)},${Math.round(60 + gk * 130)},${glow})` : (pal && pal.eye ? pal.eye + glow + ')' : `rgba(255,86,60,${glow})`);
    ctx.beginPath(); ctx.arc(fx - r * 0.18 + face * r * 0.04, fy - r * 0.01, r * 0.07, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fx + r * 0.18 + face * r * 0.04, fy - r * 0.01, r * 0.07, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = gc('#241408', '#262827');
    ctx.lineWidth = Math.max(1.5, r * 0.1);
    ctx.beginPath();
    ctx.moveTo(fx - r * 0.2, fy + r * 0.3);
    for (let i = 1; i <= 4; i++) {
      ctx.lineTo(fx - r * 0.2 + r * 0.4 * (i / 4), fy + r * 0.3 + (i % 2 ? r * 0.1 : 0));
    }
    ctx.stroke();
  }

  // 树冠（暗底 → 主体 → 受光面）
  const cy = -r * 1.38;
  const canopy = (fill, k, dx, dy) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(sway * 0.55 + dx, cy + dy, r * 0.6 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx - r * 0.5 * k, cy + dy + r * 0.32 * k, r * 0.46 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx + r * 0.52 * k, cy + dy + r * 0.28 * k, r * 0.44 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx, cy + dy - r * 0.44 * k, r * 0.44 * k, 0, Math.PI * 2);
    ctx.fill();
  };
  const darkLeaf = pal ? pal.canopyDark : '#2f4a22';
  const midLeaf = pal ? pal.canopyMid : (friendly ? '#5f9e55' : '#5f8b4c');
  const hiLeaf = pal ? pal.canopyHi : (friendly ? '#a8e07c' : '#8fbf6a');
  canopy(gc(darkLeaf, '#2e3330'), 1.08, 0, r * 0.07);
  canopy(gc(midLeaf, '#5d6660'), 1, 0, 0);
  canopy(gc(hiLeaf, '#8a9490'), 0.42, -r * 0.26, -r * 0.3);
  if (pal && pal.ember) {
    for (let i = 0; i < 4; i++) {
      const ph = (gameTime * 0.55 + i * 0.25) % 1;
      ctx.fillStyle = `rgba(255,150,70,${(1 - ph) * 0.8})`;
      ctx.beginPath(); ctx.arc(sway * 0.55 + Math.cos(i * 1.8) * r * 0.55, cy + Math.sin(i * 1.8) * r * 0.35 - ph * r * 0.5, 1.8 + (i % 2), 0, Math.PI * 2); ctx.fill();
    }
  } else if (pal && pal.frost) {
    ctx.fillStyle = 'rgba(240,252,255,0.88)';
    ctx.beginPath(); ctx.ellipse(sway * 0.55, cy - r * 0.76, r * 0.5, r * 0.15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(200,238,255,0.85)';
    for (let i = -1; i <= 1; i++) {
      const ix = sway * 0.55 + i * r * 0.36;
      ctx.beginPath(); ctx.moveTo(ix - r * 0.06, cy - r * 0.28); ctx.lineTo(ix, cy + r * 0.12); ctx.lineTo(ix + r * 0.06, cy - r * 0.28); ctx.fill();
    }
  }
  if (friendly) {
    // 头顶小嫩芽 + 小花（友方标识）
    const tx = sway * 0.55, ty = cy - r * 0.86;
    drawTaper(tx, ty + r * 0.22, tx + r * 0.02, ty + r * 0.06, tx, ty - r * 0.06, r * 0.06, r * 0.04, '#4f8a3e');
    drawLeaf(tx - r * 0.02, ty + r * 0.02, Math.PI * 0.85, r * 0.22, '#9be060');
    drawLeaf(tx + r * 0.02, ty - r * 0.01, Math.PI * 0.15, r * 0.2, '#8fe06a');
    ctx.fillStyle = '#ffd86a';
    ctx.beginPath(); ctx.arc(tx, ty - r * 0.12, r * 0.09, 0, Math.PI * 2); ctx.fill();
    // V1.53 美术：头顶上浮的嫩绿光点
    for (let i = 0; i < 3; i++) {
      const ph = (gameTime * 0.6 + i / 3) % 1;
      ctx.fillStyle = `rgba(190,255,160,${(1 - ph) * 0.75})`;
      ctx.beginPath();
      ctx.arc(tx + Math.sin(gameTime * 2 + i * 2.1) * r * 0.35, ty - r * 0.2 - ph * r * 0.7, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // V1.54：树林祝福复活后，绿色树怪逐渐停下并变回树木 —— 脚下画一圈收缩的绿环提示进度
  if (!friendly && e.revertT > 0) {
    const k = 1 - Math.max(0, Math.min(1, e.revertT / HIDDEN_BOSS.revertTime));
    ctx.strokeStyle = `rgba(160,255,140,${0.35 + k * 0.45})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, r * 0.15, r * (1.2 - k * 0.45), 0, Math.PI * 2); ctx.stroke();
  }

  ctx.restore();
}

// V1.51 隐藏 BOSS · 毁灭树人：仍然是一棵大树的模样，但通体偏灰、表情像鬼怪
function drawRuinBoss(e) {
  const r = e.r;
  const sway = Math.sin(gameTime * 1.8) * r * 0.06;
  const walk = Math.sin(gameTime * 4.2);
  const mindless = !!e.mindless;              // 失智的毁灭树人：翻白眼 + 歪嘴流口水，头顶冒晕圈
  const anger = e.phase2 && !mindless ? 1 : 0;
  const hot = e.ruinState === 'throwWind' || e.ruinState === 'kickWind' || e.ruinState === 'seedWind' || e.ruinState === 'eat' || e.ruinState === 'atkWind' || e.ruinState === 'dying';
  ctx.save();
  ctx.translate(e.x, e.y);
  // V1.54 进食动作：整个身体前倾 / 咀嚼摆动，朝被吞噬的目标点头
  if (e.ruinState === 'eat') {
    const chew = Math.sin(gameTime * 16);
    const ex = (e.eatX !== undefined ? e.eatX - e.x : -r), ey = (e.eatY !== undefined ? e.eatY - e.y : 0);
    const el = Math.hypot(ex, ey) || 1;
    ctx.translate((ex / el) * r * 0.07 * (0.5 + 0.5 * chew), Math.abs(chew) * r * 0.04);
    ctx.rotate((ex < 0 ? -1 : 1) * 0.05 * (0.5 + 0.5 * chew));
  }
  // 阴影
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.beginPath(); ctx.ellipse(0, r * 0.95, r * 0.9, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  // V1.53 美术：失智体会歪歪扭扭地晃动
  if (mindless) ctx.rotate(Math.sin(gameTime * 3.2) * 0.045);
  // 狂暴红雾（V1.53 美术：径向渐变 + 飘起余烬）
  if (anger) {
    const pulse = 0.5 + 0.5 * Math.sin(gameTime * 5);
    const halo = ctx.createRadialGradient(0, -r * 0.4, r * 0.4, 0, -r * 0.4, r * 1.7);
    halo.addColorStop(0, `rgba(255,84,52,${0.16 + pulse * 0.08})`);
    halo.addColorStop(1, 'rgba(255,60,40,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, -r * 0.4, r * 1.7, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 6; i++) {
      const ph = (gameTime * 0.7 + i / 6) % 1;
      const a = i * 1.05 + gameTime * 0.3;
      ctx.fillStyle = `rgba(255,${120 + (i % 2) * 50},60,${(1 - ph) * 0.75})`;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * (0.9 + ph * 0.5), -r * 0.4 + Math.sin(a) * r * 0.7 - ph * r * 0.9, Math.max(1.2, r * 0.045), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // V1.75 场景联动：毁灭树人随当前场景带上火 / 冰光环（余烬飘火星 / 冰原飘雪）
  const spal = sceneFloraPalette();
  if (spal) {
    const pulse = 0.5 + 0.5 * Math.sin(gameTime * 4.2);
    const sc = spal.ember ? '255,138,62' : '142,214,255';
    const halo = ctx.createRadialGradient(0, -r * 0.4, r * 0.3, 0, -r * 0.4, r * 1.75);
    halo.addColorStop(0, `rgba(${sc},${0.12 + pulse * 0.07})`);
    halo.addColorStop(1, `rgba(${sc},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(0, -r * 0.4, r * 1.75, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 5; i++) {
      const ph = (gameTime * 0.55 + i / 5) % 1;
      const a = i * 1.26 + gameTime * 0.25;
      ctx.fillStyle = `rgba(${sc},${(1 - ph) * 0.7})`;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * (0.85 + ph * 0.55), -r * 0.35 + Math.sin(a) * r * 0.65 - ph * r * 0.8, Math.max(1.2, r * 0.04), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // 盘根双腿（缓慢挪动）
  drawTaper(-r * 0.3, r * 0.35, -r * 0.6, r * 0.7, -r * 0.52 + walk * r * 0.1, r * 1.0, r * 0.3, r * 0.16, '#3a3d3a');
  drawTaper(r * 0.3, r * 0.35, r * 0.6, r * 0.7, r * 0.52 - walk * r * 0.1, r * 1.0, r * 0.3, r * 0.16, '#3a3d3a');
  // 根系下摆
  ctx.fillStyle = '#303330';
  ctx.beginPath();
  ctx.moveTo(-r * 0.58, r * 0.42);
  ctx.quadraticCurveTo(-r * 0.4, -r * 0.06, -r * 0.18, -r * 0.14);
  ctx.lineTo(r * 0.18, -r * 0.14);
  ctx.quadraticCurveTo(r * 0.4, -r * 0.06, r * 0.58, r * 0.42);
  ctx.lineTo(r * 0.22, r * 0.55); ctx.lineTo(-r * 0.22, r * 0.55);
  ctx.closePath(); ctx.fill();
  // 双臂：投掷 / 播种 / 进食时抬起
  const raise = hot ? -r * 0.65 : 0;
  drawTaper(-r * 0.24, -r * 0.66, -r * 0.95, -r * 0.85 + raise, -r * 1.32, -r * 0.35 + raise * 0.7, r * 0.26, r * 0.13, '#3a3d3a');
  drawTaper(r * 0.24, -r * 0.66, r * 0.95, -r * 0.85 + raise, r * 1.32, -r * 0.35 + raise * 0.7, r * 0.26, r * 0.13, '#3a3d3a');
  for (let i = -1; i <= 1; i++) {
    drawTaper(-r * 1.32, -r * 0.35 + raise * 0.7, -r * 1.5, -r * 0.48 + raise * 0.7, -r * 1.7, -r * 0.58 + raise * 0.7 + i * r * 0.2, r * 0.1, r * 0.05, '#2b2e2b');
    drawTaper(r * 1.32, -r * 0.35 + raise * 0.7, r * 1.5, -r * 0.48 + raise * 0.7, r * 1.7, -r * 0.58 + raise * 0.7 + i * r * 0.2, r * 0.1, r * 0.05, '#2b2e2b');
  }
  // V1.53 美术：蓄力时的道具 / 枝鞭光效
  if (e.ruinState === 'throwWind' || (e.ruinState === 'dying' && e.dyingMode === 'throw')) {
    // 举起的整棵树（投掷前摇）
    ctx.save();
    ctx.translate(0, -r * 1.85 + Math.sin(gameTime * 14) * r * 0.03);
    ctx.rotate(Math.sin(gameTime * 9) * 0.06);
    ctx.fillStyle = '#4a3320'; ctx.fillRect(-r * 0.1, -r * 0.05, r * 0.2, r * 0.7);
    ctx.fillStyle = '#3f6a32';
    ctx.beginPath();
    ctx.arc(0, -r * 0.28, r * 0.42, 0, Math.PI * 2);
    ctx.arc(-r * 0.32, -r * 0.08, r * 0.28, 0, Math.PI * 2);
    ctx.arc(r * 0.32, -r * 0.12, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#6f9a4f';
    ctx.beginPath(); ctx.arc(-r * 0.12, -r * 0.38, r * 0.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  } else if (e.ruinState === 'seedWind') {
    // 掌心 3 颗发亮的绿色种子
    for (let i = 0; i < 3; i++) {
      const sx = r * (0.95 + i * 0.2), sy = -r * (1.02 + Math.sin(gameTime * 8 + i) * 0.08);
      const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, r * 0.2);
      g.addColorStop(0, 'rgba(220,255,160,0.95)');
      g.addColorStop(1, 'rgba(110,200,90,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(sx, sy, r * 0.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#9be060';
      ctx.beginPath(); ctx.ellipse(sx, sy, r * 0.08, r * 0.11, 0.5, 0, Math.PI * 2); ctx.fill();
    }
  } else if (e.ruinState === 'atkWind') {
    // 横扫前摇：右手缠上一圈蓄势的枝鞭光
    const k = Math.min(1, (e.ruinT || 0) / HIDDEN_BOSS.atkWind);
    const hx = r * 1.32, hy = -r * 0.35 + raise * 0.7;
    const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, r * (0.45 + k * 0.35));
    g.addColorStop(0, `rgba(255,170,90,${0.55 + k * 0.4})`);
    g.addColorStop(1, 'rgba(255,90,50,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(hx, hy, r * (0.45 + k * 0.35), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = `rgba(255,220,160,${0.55 + k * 0.4})`;
    ctx.lineWidth = Math.max(2, r * 0.07);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hx, hy);
    ctx.quadraticCurveTo(hx + r * (0.6 + k * 0.5), hy - r * (0.5 - k * 0.3), hx + r * (0.95 + k * 0.7), hy + r * 0.2);
    ctx.stroke();
  }
  // 灰化树干
  drawTaper(0, r * 0.45, sway * 0.3, -r * 0.45, sway * 0.5, -r * 1.15, r * 0.48, r * 0.34, '#555a56');
  drawTaper(-r * 0.1, r * 0.35, sway * 0.3 - r * 0.09, -r * 0.45, sway * 0.5 - r * 0.09, -r * 1.05, r * 0.1, r * 0.05, '#7c837d');
  // V1.53 美术：树皮裂纹与树心微光（狂暴时更亮；失智体只有暗裂纹）
  const crackPulse = 0.55 + 0.45 * Math.sin(gameTime * (anger ? 7 : 3));
  ctx.strokeStyle = mindless
    ? 'rgba(118,120,112,0.55)'
    : `rgba(255,${anger ? 90 : 112},60,${anger ? 0.55 + crackPulse * 0.45 : 0.3 + crackPulse * 0.3})`;
  ctx.lineWidth = Math.max(1.4, r * 0.05);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-r * 0.12, r * 0.3); ctx.lineTo(-r * 0.02, r * 0.02); ctx.lineTo(-r * 0.16, -r * 0.22); ctx.lineTo(-r * 0.04, -r * 0.48);
  ctx.moveTo(r * 0.14, r * 0.22); ctx.lineTo(r * 0.06, -r * 0.05); ctx.lineTo(r * 0.2, -r * 0.3);
  ctx.moveTo(-r * 0.02, r * 0.02); ctx.lineTo(r * 0.12, r * 0.08);
  ctx.stroke();
  if (!mindless) {
    const coreR = r * (anger ? 0.42 : 0.3);
    const core = ctx.createRadialGradient(sway * 0.4, -r * 0.08, 0, sway * 0.4, -r * 0.08, coreR);
    core.addColorStop(0, `rgba(255,200,120,${anger ? 0.85 : 0.42})`);
    core.addColorStop(0.4, `rgba(255,90,50,${anger ? 0.55 : 0.2})`);
    core.addColorStop(1, 'rgba(255,70,40,0)');
    ctx.fillStyle = core;
    ctx.beginPath(); ctx.arc(sway * 0.4, -r * 0.08, coreR, 0, Math.PI * 2); ctx.fill();
  }
  // 鬼怪脸：空洞巨眼 + 红瞳 + 锯齿獠牙大嘴
  const fx = sway * 0.5, fy = -r * 0.5;
  ctx.fillStyle = '#1f2220';
  ctx.beginPath(); ctx.ellipse(fx - r * 0.24, fy, r * 0.19, r * 0.16, -0.1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(fx + r * 0.24, fy, r * 0.19, r * 0.16, 0.1, 0, Math.PI * 2); ctx.fill();
  const glow = 0.75 + 0.25 * Math.sin(gameTime * 6);
  if (mindless) {
    // 失智：大而空洞的淡黄眼白 + 歪斜的小瞳孔
    ctx.fillStyle = '#fff3b0';
    ctx.beginPath(); ctx.arc(fx - r * 0.24, fy + r * 0.01, r * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fx + r * 0.24, fy + r * 0.01, r * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b2e2b';
    ctx.beginPath(); ctx.arc(fx - r * 0.2, fy + r * 0.04, r * 0.045, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fx + r * 0.29, fy + r * 0.04, r * 0.045, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = e.stunT > 0 ? '#ffe680' : `rgba(255,70,50,${glow})`;
    ctx.beginPath(); ctx.arc(fx - r * 0.24, fy + r * 0.01, r * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(fx + r * 0.24, fy + r * 0.01, r * 0.09, 0, Math.PI * 2); ctx.fill();
  }
  // 嘴（进食时张大并一口一口咀嚼；失智时常微张并流口水）
  const open = e.ruinState === 'eat' ? 0.85 + 0.65 * Math.abs(Math.sin(gameTime * 16)) : (mindless ? 0.55 + 0.15 * Math.sin(gameTime * 3) : 0);
  ctx.fillStyle = '#1a1c1a';
  ctx.beginPath();
  ctx.ellipse(fx, fy + r * (0.42 + open * 0.08), r * (0.32 + open * 0.06), r * (0.14 + open * 0.14), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#d9ddd6';
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(fx + i * r * 0.11 - r * 0.05, fy + r * 0.3);
    ctx.lineTo(fx + i * r * 0.11 + r * 0.05, fy + r * 0.3);
    ctx.lineTo(fx + i * r * 0.11, fy + r * 0.44 + open * r * 0.06);
    ctx.closePath(); ctx.fill();
  }
  if (mindless) {
    // 口水（V1.53 美术：拉丝 + 滴落的水珠）
    ctx.strokeStyle = 'rgba(150,215,255,0.75)';
    ctx.lineWidth = Math.max(1.5, r * 0.05);
    ctx.beginPath();
    ctx.moveTo(fx + r * 0.08, fy + r * (0.52 + open * 0.1));
    ctx.quadraticCurveTo(fx + r * 0.14, fy + r * 0.76, fx + r * 0.05, fy + r * 0.9);
    ctx.stroke();
    const dropPh = (gameTime * 0.8) % 1;
    ctx.fillStyle = `rgba(150,215,255,${0.8 - dropPh * 0.6})`;
    ctx.beginPath();
    ctx.ellipse(fx + r * 0.06, fy + r * (0.95 + dropPh * 0.25), r * 0.045, r * 0.06, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // 巨大灰色树冠（与普通树怪同构，但整体偏灰）
  const cy = -r * 1.52;
  const canopy = (fill, k, dx, dy) => {
    ctx.fillStyle = fill; ctx.beginPath();
    ctx.arc(sway * 0.55 + dx, cy + dy, r * 0.62 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx - r * 0.52 * k, cy + dy + r * 0.32 * k, r * 0.48 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx + r * 0.54 * k, cy + dy + r * 0.28 * k, r * 0.46 * k, 0, Math.PI * 2);
    ctx.arc(sway * 0.55 + dx, cy + dy - r * 0.46 * k, r * 0.46 * k, 0, Math.PI * 2);
    ctx.fill();
  };
  canopy(spal ? spal.canopyDark : '#343a36', 1.08, 0, r * 0.07);
  canopy(spal ? spal.canopyMid : '#58625b', 1, 0, 0);
  canopy(spal ? spal.canopyHi : (anger ? '#8a8f86' : (mindless ? '#a29b86' : '#7e8880')), 0.42, -r * 0.28, -r * 0.32);
  // 生出的枝杈（鬼角）
  drawTaper(-r * 0.6, cy - r * 0.1, -r * 0.95, cy - r * 0.7, -r * 0.7, cy - r * 1.1, r * 0.16, r * 0.06, '#3e4440');
  drawTaper(r * 0.6, cy - r * 0.1, r * 0.95, cy - r * 0.7, r * 0.7, cy - r * 1.1, r * 0.16, r * 0.06, '#3e4440');
  // V1.53 美术：树冠飘落的叶片 / 余烬
  for (let i = 0; i < 4; i++) {
    const ph = (gameTime * 0.45 + i * 0.27) % 1;
    const ox = Math.sin(gameTime * 1.3 + i * 2.3) * r * 0.8 + sway * 0.5;
    const oy = cy - r * 0.5 + ph * r * 1.5;
    ctx.save();
    ctx.globalAlpha = (1 - ph) * 0.8;
    ctx.translate(ox, oy);
    ctx.rotate(ph * 6 + i);
    if (anger) {
      ctx.fillStyle = i % 2 ? '#ff9a5c' : '#ffcf7a';
      ctx.beginPath(); ctx.arc(0, 0, Math.max(1.3, r * 0.04), 0, Math.PI * 2); ctx.fill();
    } else if (mindless) {
      ctx.fillStyle = '#c9c2a0';
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.07, r * 0.035, 0, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#566b58';
      ctx.beginPath(); ctx.ellipse(0, 0, r * 0.08, r * 0.04, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  // 进食：被吸向嘴里的树影 + 飞向嘴边的绿色生命碎屑（V1.54 强化进食动作）
  if (e.ruinState === 'eat' && e.eatX !== undefined) {
    const k = Math.min(1, (e.ruinT || 0) / HIDDEN_BOSS.eatTime);
    const tx = (e.eatX - e.x) * (1 - k), ty = (e.eatY - e.y) * (1 - k);
    ctx.globalAlpha = 0.85 * (1 - k * 0.6);
    ctx.fillStyle = '#4a3320';
    ctx.fillRect(tx - 5, ty - 10 + k * 20, 10, 36 - k * 16);
    ctx.fillStyle = '#4f8a3e';
    ctx.beginPath(); ctx.arc(tx, ty - 18 + k * 22, 16 * (1 - k * 0.5), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    const mx = fx, my = fy + r * (0.42 + open * 0.08);
    for (let i = 0; i < 5; i++) {
      const ph = (gameTime * 1.6 + i / 5) % 1;
      const px = (e.eatX - e.x) * (1 - ph) + mx * ph + Math.sin(gameTime * 8 + i * 2) * r * 0.12;
      const py = (e.eatY - e.y) * (1 - ph) + my * ph - Math.sin(ph * Math.PI) * r * 0.3;
      ctx.fillStyle = `rgba(160,240,140,${0.85 * (1 - ph)})`;
      ctx.beginPath(); ctx.arc(px, py, Math.max(1.5, r * 0.055 * (1 - ph * 0.4)), 0, Math.PI * 2); ctx.fill();
    }
  }
  // 失智：头顶一直冒着晕乎乎的圈
  if (mindless && !((e.stunT || 0) > 0)) {
    ctx.strokeStyle = 'rgba(255,240,170,0.7)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 2; i++) {
      const a = gameTime * 3 + i * Math.PI;
      ctx.beginPath(); ctx.arc(fx + Math.cos(a) * r * 0.5, cy - r * 0.78 + Math.sin(a) * r * 0.16, r * 0.12, 0.2, Math.PI * 1.6); ctx.stroke();
    }
  }
  // 眩晕：头顶转圈星星
  if ((e.stunT || 0) > 0) {
    ctx.fillStyle = '#ffe680';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    for (let i = 0; i < 3; i++) {
      const a = gameTime * 6 + i * 2.1;
      ctx.fillText('★', Math.cos(a) * r * 0.9, cy - r * 0.9 + Math.sin(a) * r * 0.28);
    }
  }
  // V1.53 美术：垂死挣扎时全身闪红边
  if (e.ruinState === 'dying') {
    ctx.strokeStyle = `rgba(255,90,70,${0.45 + 0.35 * Math.abs(Math.sin(gameTime * 16))})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.ellipse(0, -r * 0.4, r * 1.35, r * 1.85, 0, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

// V1.51 毁灭树人相关地面表现：种子 / 投掷落点红圈 / 蓄力预警
function drawRuinGround() {
  // V1.53 美术：汇聚阶段在汇聚点画一个向心漩涡（让「树怪正往这里融合」一眼可见）；V1.54 融合阶段同样保留
  if (hiddenBossState && (hiddenBossState.phase === 'gather' || hiddenBossState.phase === 'fuse') && hiddenBossState.x !== undefined) {
    const gx = hiddenBossState.x, gy = hiddenBossState.y;
    const pulse = 0.5 + 0.5 * Math.sin(gameTime * 5);
    ctx.save();
    ctx.translate(gx, gy);
    const g = ctx.createRadialGradient(0, 0, 6, 0, 0, 150);
    g.addColorStop(0, `rgba(190,255,150,${0.16 + pulse * 0.06})`);
    g.addColorStop(0.55, 'rgba(110,180,80,0.08)');
    g.addColorStop(1, 'rgba(110,180,80,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 150, 0, Math.PI * 2); ctx.fill();
    ctx.setLineDash([10, 8]);
    ctx.lineDashOffset = gameTime * 30;
    for (let ring = 0; ring < 3; ring++) {
      const ph = (gameTime * 0.55 + ring / 3) % 1;
      ctx.strokeStyle = `rgba(180,255,150,${0.15 + ph * 0.5})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(0, 0, Math.max(8, 145 * (1 - ph)), 0, Math.PI * 2); ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(200,255,170,0.4)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI * 2 / 8) * i + gameTime * 0.5;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 142, Math.sin(a) * 142);
      ctx.lineTo(Math.cos(a) * 122, Math.sin(a) * 122);
      ctx.stroke();
    }
    ctx.restore();
  }
  // 种子：土堆 + 逐渐长出的嫩芽（V1.53 美术：土堆碎土 + 倒数进度环）
  for (const s of ruinSeeds) {
    const p = 1 - Math.max(0, s.t) / (s.maxT || 1);
    ctx.save();
    const glow = ctx.createRadialGradient(s.x, s.y, 2, s.x, s.y, 26);
    glow.addColorStop(0, s.kind === 'shrub' ? 'rgba(150,235,120,0.20)' : 'rgba(170,200,120,0.16)');
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(s.x, s.y, 26, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = '#3c2f22';
    ctx.beginPath(); ctx.ellipse(s.x, s.y + 6, 15 + p * 2, 6 + p, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#584430';
    ctx.beginPath(); ctx.ellipse(s.x - 4, s.y + 4, 8 + p * 2, 3.5, 0, 0, Math.PI * 2); ctx.fill();
    // 翻起的碎土
    for (let i = 0; i < 4; i++) {
      const a = i * 1.57 + s.x * 0.02;
      ctx.fillStyle = 'rgba(96,72,48,0.8)';
      ctx.beginPath();
      ctx.arc(s.x + Math.cos(a) * (14 + p * 8), s.y + 5 + Math.sin(a) * 5 - p * 4, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    const h = 6 + p * 28;
    ctx.strokeStyle = s.kind === 'shrub' ? '#6fc05a' : '#8a6a3a';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(s.x, s.y + 4); ctx.quadraticCurveTo(s.x + 4, s.y - h * 0.5, s.x, s.y - h); ctx.stroke();
    ctx.fillStyle = s.kind === 'shrub' ? '#8fe06a' : '#7fae5a';
    ctx.beginPath(); ctx.arc(s.x - 6, s.y - h * 0.72, 6 + p * 5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(s.x + 7, s.y - h * 0.55, 5 + p * 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = s.kind === 'shrub' ? '#b6f08c' : '#a8cf7a';
    ctx.beginPath(); ctx.ellipse(s.x - 10, s.y - h * 0.82, 5 + p * 2, 2.6, -0.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(s.x + 10, s.y - h * 0.66, 4.6 + p * 2, 2.4, 0.5, 0, Math.PI * 2); ctx.fill();
    // 成熟前的红色倒数环（从 0 收满一圈）
    ctx.strokeStyle = p > 0.72 ? `rgba(255,120,100,${0.55 + 0.3 * Math.abs(Math.sin(gameTime * 14))})` : 'rgba(255,180,130,0.45)';
    ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.arc(s.x, s.y, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, p)); ctx.stroke();
    ctx.restore();
  }
  // 飞行中的投掷物落点红圈（V1.53 美术：旋转虚线外环 + 径向渐变 + 落地进度弧）
  for (const s of ruinShots) {
    const p = Math.min(1, s.t / (s.dur || 1));
    const hot = p > 0.7;
    const kick = s.kind === 'ruinKick';
    const rgb = kick ? '255,110,95' : '255,170,110';
    ctx.save();
    const g = ctx.createRadialGradient(s.tx, s.ty, 2, s.tx, s.ty, s.r);
    g.addColorStop(0, `rgba(${rgb},${0.12 + p * 0.24})`);
    g.addColorStop(1, 'rgba(255,70,60,0.04)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(s.tx, s.ty, s.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = hot ? `rgba(${rgb},${0.75 + 0.25 * Math.abs(Math.sin(gameTime * 20))})` : `rgba(${rgb},0.78)`;
    ctx.lineWidth = hot ? 3.5 : 2.5;
    ctx.beginPath(); ctx.arc(s.tx, s.ty, s.r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = `rgba(255,225,205,${0.45 + p * 0.4})`;
    ctx.lineWidth = 1.6; ctx.setLineDash([6, 5]); ctx.lineDashOffset = gameTime * 26;
    ctx.beginPath(); ctx.arc(s.tx, s.ty, s.r + 6, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = `rgba(255,215,200,${0.5 + p * 0.45})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(s.tx, s.ty, Math.max(5, s.r * (1 - p * 0.88)), 0, Math.PI * 2); ctx.stroke();
    // 落点中心冲击十字
    ctx.strokeStyle = `rgba(255,235,220,${0.3 + p * 0.35})`;
    ctx.lineWidth = 1.4;
    const cr = s.r * 0.22;
    ctx.beginPath();
    ctx.moveTo(s.tx - cr, s.ty); ctx.lineTo(s.tx + cr, s.ty);
    ctx.moveTo(s.tx, s.ty - cr); ctx.lineTo(s.tx, s.ty + cr);
    ctx.stroke();
    ctx.restore();
  }
  // BOSS 蓄力预警（普通攻击横扫 / 拔树 / 踢树 / 垂死冲刺）
  for (const e of enemies) {
    if (e.dead || e.type !== 'boss' || e.kind !== 'ruin') continue;
    if (e.ruinState === 'atkWind') {
      // 普通攻击「枝鞭横扫」：正前方扇形红区（半径 135 / 半角约 66°）+ 内圈收缩读条
      const p = Math.min(1, (e.ruinT || 0) / HIDDEN_BOSS.atkWind);
      const dir = e.castDir || 0, R = HIDDEN_BOSS.atkRange, half = HIDDEN_BOSS.atkArc;
      ctx.save();
      ctx.translate(e.x, e.y);
      // 径向渐变填充：越靠外越亮，扇形范围一目了然
      const fan = ctx.createRadialGradient(0, 0, e.r * 0.5, 0, 0, R);
      fan.addColorStop(0, `rgba(255,80,50,${0.06 + p * 0.12})`);
      fan.addColorStop(1, `rgba(255,95,60,${0.20 + p * 0.30})`);
      ctx.fillStyle = fan;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, R, dir - half, dir + half); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = `rgba(255,130,110,${0.45 + p * 0.45})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, R, dir - half, dir + half); ctx.stroke();
      // 扇形两侧边界（提示横扫左右范围）
      ctx.strokeStyle = `rgba(255,120,95,${0.30 + p * 0.35})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(Math.cos(dir - half) * R, Math.sin(dir - half) * R);
      ctx.moveTo(0, 0); ctx.lineTo(Math.cos(dir + half) * R, Math.sin(dir + half) * R);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,220,200,${0.35 + p * 0.45})`;
      ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.arc(0, 0, Math.max(8, R * (0.35 + p * 0.65)), dir - half, dir + half); ctx.stroke();
      ctx.setLineDash([]);
      // 横扫方向上的亮弧（从左到右扫过）
      const sweep = dir - half + half * 2 * p;
      ctx.strokeStyle = `rgba(255,240,210,${0.35 + p * 0.55})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, R * 0.92, sweep - 0.18, sweep + 0.18); ctx.stroke();
      ctx.restore();
    }
    if (e.ruinState === 'throwWind' || e.ruinState === 'kickWind') {
      const wind = e.ruinState === 'throwWind' ? HIDDEN_BOSS.uprootWind : HIDDEN_BOSS.kickWind;
      const p = Math.min(1, (e.ruinT || 0) / wind);
      const rr = e.ruinState === 'throwWind' ? HIDDEN_BOSS.treeR : HIDDEN_BOSS.kickR;
      ctx.save();
      const g = ctx.createRadialGradient(e.castX, e.castY, 2, e.castX, e.castY, rr);
      g.addColorStop(0, `rgba(255,90,70,${0.14 + p * 0.22})`);
      g.addColorStop(1, 'rgba(255,70,60,0.04)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(e.castX, e.castY, rr, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,100,90,0.8)'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(e.castX, e.castY, rr, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = `rgba(255,210,190,${0.45 + p * 0.4})`; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(e.castX, e.castY, Math.max(5, rr * (1 - p * 0.85)), 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = 'rgba(255,210,190,0.8)'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.moveTo(e.x, e.y); ctx.lineTo(e.castX, e.castY); ctx.stroke();
      ctx.setLineDash([]);
      // 预计飞行方向箭头
      const ang = Math.atan2(e.castY - e.y, e.castX - e.x);
      const ax = e.castX - Math.cos(ang) * rr, ay = e.castY - Math.sin(ang) * rr;
      ctx.save();
      ctx.translate(ax, ay); ctx.rotate(ang);
      ctx.fillStyle = `rgba(255,150,120,${0.6 + p * 0.35})`;
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-5, -6); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill();
      ctx.restore();
      ctx.restore();
    }
    if (e.ruinState === 'dying' && e.dyingMode === 'dash' && e.dyingT < HIDDEN_BOSS.dyingDashWind) {
      const p = Math.min(1, e.dyingT / HIDDEN_BOSS.dyingDashWind);
      const len = HIDDEN_BOSS.dyingDashSpd * HIDDEN_BOSS.dyingDashTime;
      ctx.save();
      ctx.translate(e.srcX || e.x, e.srcY || e.y);
      ctx.rotate(Math.atan2(e.castY, e.castX));
      const g = ctx.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, `rgba(255,60,50,${0.10 + p * 0.22})`);
      g.addColorStop(1, `rgba(255,90,60,${0.22 + p * 0.3})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, -e.r, len, e.r * 2);
      ctx.strokeStyle = 'rgba(255,120,110,0.85)'; ctx.lineWidth = 2.5;
      ctx.strokeRect(0, -e.r, len, e.r * 2);
      ctx.strokeStyle = `rgba(255,225,190,${0.45 + 0.35 * Math.abs(Math.sin(gameTime * 18))})`;
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 9]); ctx.lineDashOffset = -gameTime * 80;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(len, 0); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,150,115,0.85)';
      ctx.beginPath(); ctx.moveTo(len + 14, 0); ctx.lineTo(len - 2, -e.r * 0.6); ctx.lineTo(len - 2, e.r * 0.6); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
}

// 飞行中的拔起的树（落点红圈在 drawRuinGround；踢出的树怪由 drawEnemies 直接画飞行位置）
function drawRuinAir() {
  for (const s of ruinShots) {
    if (s.kind !== 'ruinTree') continue;
    const k = Math.min(1, s.t / (s.dur || 1));
    const x = s.sx + (s.tx - s.sx) * k;
    const y = s.sy + (s.ty - s.sy) * k - Math.sin(k * Math.PI) * 70;
    const alt = Math.sin(k * Math.PI);
    // V1.53 美术：地面落影 + 叶片拖尾
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${0.10 + alt * 0.18})`;
    ctx.beginPath(); ctx.ellipse(x, s.ty, 18 + alt * 10, 6 + alt * 3, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 3; i++) {
      const ph = Math.max(0, k - 0.08 - i * 0.06);
      if (ph <= 0) continue;
      const lx = s.sx + (s.tx - s.sx) * ph - 8 * i;
      const ly = s.sy + (s.ty - s.sy) * ph - Math.sin(ph * Math.PI) * 70 + 10 * i;
      ctx.save();
      ctx.globalAlpha = 0.55 - i * 0.12;
      ctx.translate(lx, ly);
      ctx.rotate(k * 8 + i * 1.3);
      ctx.fillStyle = i % 2 ? '#6f9a4f' : '#4f7a3c';
      ctx.beginPath(); ctx.ellipse(0, 0, 7, 3.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(k * 5);
    ctx.fillStyle = '#4a3320';
    ctx.fillRect(-6, -6, 12, 34);
    ctx.fillStyle = '#3f6a32';
    ctx.beginPath(); ctx.arc(0, -18, 20, 0, Math.PI * 2); ctx.arc(-14, -6, 13, 0, Math.PI * 2); ctx.arc(14, -8, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6f9a4f';
    ctx.beginPath(); ctx.arc(-5, -24, 9, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
}

// 树林庇护后的友方树灵
function drawForestAllies() {
  if (!forestAllies.length) return;
  for (const a of forestAllies) {
    if (a.hp <= 0) continue;
    ctx.save();
    // V1.53 美术：柔光底 + 旋转虚线光环 + 环绕光点
    const halo = ctx.createRadialGradient(a.x, a.y - a.r * 0.4, a.r * 0.3, a.x, a.y - a.r * 0.4, a.r * 2.2);
    halo.addColorStop(0, 'rgba(150,235,140,0.22)');
    halo.addColorStop(0.6, 'rgba(110,220,140,0.08)');
    halo.addColorStop(1, 'rgba(110,220,140,0)');
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(a.x, a.y - a.r * 0.4, a.r * 2.2, 0, Math.PI * 2); ctx.fill();
    drawTreant({ x: a.x, y: a.y, r: a.r }, true);
    ctx.strokeStyle = 'rgba(140,235,155,0.8)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.lineDashOffset = -gameTime * 20;
    ctx.beginPath(); ctx.arc(a.x, a.y - a.r * 0.4, a.r * 1.55, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 3; i++) {
      const ang = gameTime * 1.4 + i * (Math.PI * 2 / 3);
      const px = a.x + Math.cos(ang) * a.r * 1.65;
      const py = a.y - a.r * 0.4 + Math.sin(ang) * a.r * 0.7;
      const tw = 0.5 + 0.5 * Math.sin(gameTime * 5 + i * 2);
      ctx.fillStyle = `rgba(210,255,180,${0.35 + tw * 0.55})`;
      ctx.beginPath(); ctx.arc(px, py, 2 + tw * 1.2, 0, Math.PI * 2); ctx.fill();
    }
    // V1.54：树灵范围攻击（震击）的扩散光环
    if (a.slamT > 0) {
      const k = 1 - Math.max(0, Math.min(1, a.slamT / 0.35));
      ctx.strokeStyle = `rgba(170,255,150,${0.75 * (1 - k)})`;
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.arc(a.x, a.y, HIDDEN_BOSS.allyAtkR * (0.35 + k * 0.65), 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = `rgba(150,240,130,${0.10 * (1 - k)})`;
      ctx.beginPath(); ctx.arc(a.x, a.y, HIDDEN_BOSS.allyAtkR, 0, Math.PI * 2); ctx.fill();
    }
    // 血条（圆角）
    const w = 30, pct = Math.max(0, Math.min(1, a.hp / (a.maxHp || 1)));
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath(); ctx.roundRect(a.x - w / 2 - 1, a.y - a.r * 2.15 - 1, w + 2, 6, 3); ctx.fill();
    ctx.fillStyle = '#8fe06a';
    ctx.beginPath(); ctx.roundRect(a.x - w / 2, a.y - a.r * 2.15, Math.max(1, w * pct), 4, 2); ctx.fill();
    ctx.restore();
  }
}

// 敌人模型：保持圆润、粗描边和高对比眼部，但用轮廓与道具区分职责。
// 新增敌人优先复用这些几何语言，不使用写实贴图，保证 Canvas 小尺寸仍清晰。
function drawEnemyModelLegacy(e, color) {
  const r = e.r;
  const t = nearestSoldier(e.x, e.y);
  const ang = t ? Math.atan2(t.y - e.y, t.x - e.x) : 0;
  const grad = ctx.createLinearGradient(0, -r, 0, r);
  grad.addColorStop(0, color); grad.addColorStop(1, '#263942');
  const fill = (style, path) => { ctx.fillStyle = style; ctx.beginPath(); path(); ctx.closePath(); ctx.fill(); };
  const stroke = () => { ctx.strokeStyle = '#102b35'; ctx.lineWidth = Math.max(1.4, r * .1); ctx.stroke(); };
  const ellipse = (x, y, rx, ry, style) => { ctx.fillStyle = style; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); };
  const eye = (x, y, scale = 1) => {
    ellipse(x, y, r * .18 * scale, r * .22 * scale, '#fff8e9');
    ellipse(x + Math.cos(ang) * r * .05, y + Math.sin(ang) * r * .05, r * .075 * scale, r * .105 * scale, '#182532');
  };
  ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(Math.max(-.25, Math.min(.25, ang)));
  ellipse(2, r * .82, r * 1.02, r * .3, '#06191c55');
  if (e.type === 'bomber') {
    fill(grad, () => { ctx.arc(0, 1, r, 0, Math.PI * 2); }); stroke();
    ctx.strokeStyle = '#e4b15d'; ctx.lineWidth = Math.max(1.5, r * .12); ctx.beginPath(); ctx.moveTo(0, -r + 2); ctx.quadraticCurveTo(r * .18, -r * 1.45, r * .5, -r * 1.32); ctx.stroke();
    ellipse(r * .56, -r * 1.3, r * .12, r * .12, '#ffdf6e');
    ellipse(-r * .32, -r * .1, r * .13, r * .12, '#ffdb83'); ellipse(r * .32, -r * .1, r * .13, r * .12, '#ffdb83');
    if (e.bomberT > 0) {                 // 引信已点燃：外圈高频闪烁（V1.31）
      ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(gameTime * 16));
      ctx.strokeStyle = '#ff6a30';
      ctx.lineWidth = Math.max(1.5, r * 0.16);
      ctx.beginPath(); ctx.arc(0, 1, r * 1.14, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  } else if (e.type === 'fast') {
    fill(grad, () => { ctx.ellipse(0, 2, r * .72, r * 1.05, 0, 0, Math.PI * 2); }); stroke();
    fill(color, () => { ctx.moveTo(-r * .62, -r * .45); ctx.lineTo(-r * .35, -r * 1.45); ctx.lineTo(-r * .02, -r * .7); ctx.lineTo(r * .15, -r * .7); ctx.lineTo(r * .48, -r * 1.35); ctx.lineTo(r * .68, -.35 * r); }); stroke();
    eye(-r * .22, -.25 * r, .8); eye(r * .22, -.25 * r, .8);
    ctx.strokeStyle = '#f6cd79'; ctx.lineWidth = Math.max(1, r * .12); ctx.beginPath(); ctx.moveTo(-r * .4, r * .55); ctx.lineTo(-r * .85, r * .85); ctx.moveTo(r * .35, r * .55); ctx.lineTo(r * .8, r * .35); ctx.stroke();
  } else if (e.type === 'ranged') {
    fill(grad, () => { ctx.moveTo(-r * .9, r * .72); ctx.quadraticCurveTo(-r * .62, -r * .35, 0, -r * 1.05); ctx.quadraticCurveTo(r * .62, -r * .35, r * .9, r * .72); }); stroke();
    ctx.fillStyle = '#f4c6e9'; ctx.beginPath(); ctx.arc(0, -r * .7, r * .28, 0, Math.PI * 2); ctx.fill();
    eye(-r * .22, -.58 * r, .7); eye(r * .22, -.58 * r, .7);
    ctx.strokeStyle = '#f1c8ff'; ctx.lineWidth = Math.max(1.2, r * .1); ctx.beginPath(); ctx.moveTo(r * .72, r * .55); ctx.lineTo(r * 1.35, -r * .95); ctx.stroke();
    ellipse(r * 1.35, -r * .98, r * .2, r * .2, '#e4a9ff');
  } else if (e.type === 'hunter') {
    fill(grad, () => { ctx.ellipse(0, 2, r * .95, r * .78, 0, 0, Math.PI * 2); }); stroke();
    fill(color, () => { ctx.moveTo(-r * .7, -.25 * r); ctx.lineTo(-r * .95, -r * 1.35); ctx.lineTo(-r * .25, -.72 * r); ctx.lineTo(r * .35, -.72 * r); ctx.lineTo(r * .95, -r * 1.2); ctx.lineTo(r * .72, -.12 * r); }); stroke();
    eye(-r * .3, -.15 * r, .75); eye(r * .3, -.15 * r, .75);
    ctx.strokeStyle = '#f2b1bd'; ctx.lineWidth = Math.max(1.2, r * .11); ctx.beginPath(); ctx.arc(r * .48, .1 * r, r * .45, -.9, .9); ctx.stroke();
  } else if (e.type === 'healer') {
    fill(grad, () => { ctx.moveTo(-r * .9, r * .7); ctx.quadraticCurveTo(-r * .65, -r * .2, 0, -r * .9); ctx.quadraticCurveTo(r * .65, -.2 * r, r * .9, r * .7); }); stroke();
    ellipse(0, -r * .65, r * .35, r * .25, '#d7f7d0'); eye(-r * .22, -.58 * r, .65); eye(r * .22, -.58 * r, .65);
    ctx.strokeStyle = '#f1ffe6'; ctx.lineWidth = Math.max(1.5, r * .15); ctx.beginPath(); ctx.moveTo(0, -.65 * r); ctx.lineTo(0, -.18 * r); ctx.moveTo(-.24 * r, -.42 * r); ctx.lineTo(.24 * r, -.42 * r); ctx.stroke();
  } else if (e.type === 'shielder') {
    fill(grad, () => { ctx.roundRect(-r * .82, -r * .76, r * 1.64, r * 1.65, r * .28); }); stroke();
    eye(-r * .22, -.25 * r, .7); eye(r * .22, -.25 * r, .7);
    ctx.fillStyle = '#b9e8fa'; ctx.strokeStyle = '#163a4a'; ctx.lineWidth = Math.max(1.2, r * .1); ctx.beginPath(); ctx.moveTo(r * .62, -.45 * r); ctx.lineTo(r * 1.22, -.15 * r); ctx.lineTo(r * 1.08, r * .7); ctx.lineTo(r * .62, r * .48); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (e.type === 'summoner') {
    fill(grad, () => { ctx.moveTo(-r * .85, r * .75); ctx.lineTo(-r * .58, -.55 * r); ctx.lineTo(0, -r * 1.25); ctx.lineTo(r * .58, -.55 * r); ctx.lineTo(r * .85, r * .75); }); stroke();
    eye(-r * .22, -.25 * r, .65); eye(r * .22, -.25 * r, .65);
    ctx.strokeStyle = '#e6b8ff'; ctx.lineWidth = Math.max(1.2, r * .1); ctx.beginPath(); ctx.arc(0, r * .42, r * .3, 0, Math.PI * 2); ctx.stroke(); ellipse(0, r * .42, r * .12, r * .12, '#efc7ff');
  } else if (e.type === 'elite') {
    fill(grad, () => { ctx.roundRect(-r * .9, -r * .72, r * 1.8, r * 1.42, r * .28); }); stroke();
    ctx.fillStyle = '#d9a6ff'; ctx.beginPath(); ctx.moveTo(-r * .85, -.55 * r); ctx.lineTo(-r * 1.2, -r * 1.05); ctx.lineTo(-r * .35, -.78 * r); ctx.moveTo(r * .85, -.55 * r); ctx.lineTo(r * 1.2, -r * 1.05); ctx.lineTo(r * .35, -.78 * r); ctx.fill();
    eye(-r * .25, -.2 * r, .85); eye(r * .25, -.2 * r, .85);
  } else if (e.type === 'boss') {
    fill(grad, () => { ctx.roundRect(-r * 1.05, -r * .88, r * 2.1, r * 1.72, r * .4); }); stroke();
    ctx.fillStyle = '#f1c40f'; ctx.beginPath(); ctx.moveTo(-r * .74, -r * .7); ctx.lineTo(-r * .45, -r * 1.35); ctx.lineTo(0, -.88 * r); ctx.lineTo(r * .45, -r * 1.35); ctx.lineTo(r * .74, -.7 * r); ctx.closePath(); ctx.fill();
    eye(-r * .3, -.2 * r, 1.15); eye(r * .3, -.2 * r, 1.15);
    ctx.fillStyle = BOSS_KINDS[e.kind]?.color || color; ctx.beginPath(); ctx.arc(0, r * .46, r * .18, 0, Math.PI * 2); ctx.fill();
  } else {
    fill(grad, () => { ctx.ellipse(0, 0, r, r * .92, 0, 0, Math.PI * 2); }); stroke();
    fill(color, () => { ctx.moveTo(-r * .68, -.48 * r); ctx.lineTo(-r * .5, -r * 1.2); ctx.lineTo(-r * .05, -.7 * r); ctx.lineTo(r * .1, -.7 * r); ctx.lineTo(r * .58, -r * 1.18); ctx.lineTo(r * .72, -.42 * r); }); stroke();
    eye(-r * .3, -.18 * r, .8); eye(r * .3, -.18 * r, .8);
  }
  ctx.restore();
}

// 敌人模型：每种敌人先用轮廓表达行为，再用颜色和标记补充状态。
// 统一采用深色描边、柔和渐变和少量高光，确保小尺寸下仍能一眼区分。
// 怪物模型。V1.34 起多了一个可选的 `avatarCtx`：传了就画到那张 context 上（做方形头像用），
// 不传就画到主画布 —— 函数体一行没改，只是把全局 ctx 通过 `paint` 的参数**同名遮蔽**掉。
// V1.79 天气元素「本源」动态美术：高亮核心 + 半透明外显 + 环绕粒子（gameTime + 位置种子驱动，只读）
function drawWeatherMobArt(ctx, e, r, flash) {
  const art = WEATHER_ART[e.type];
  if (!art) return;
  const cfg = WEATHER_MOB_CFG[e.type] || {};
  const t = gameTime;
  const seed = e.x * 0.07 + e.y * 0.05;
  const sw = cfg.meleeWind || 0.45;
  const windK = e.swingT > 0 ? 1 - Math.max(0, Math.min(1, e.swingT / sw)) : 0;
  const chargeK = e.wmCastT > 0 ? 1 - Math.max(0, Math.min(1, e.wmCastT / (cfg.castWind || 0.25))) : 0;
  let sc = 1;
  let evoK = 0;
  if (e.wmEvolveT > 0) {
    evoK = 1 - e.wmEvolveT / (e.wmEvolveMax || 0.6);
    const k = Math.max(0, Math.min(1, evoK));
    sc = k < 0.5 ? 0.8 + 0.55 * (k / 0.5) : 1.35 - 0.35 * ((k - 0.5) / 0.5);
  }
  ctx.save();
  ctx.scale(sc, sc);
  if (evoK > 0) {                           // V1.82 进化演出：扩散冲击环 + 六向汇聚线（纯读 gameTime / wmEvolveT）
    const k = Math.max(0, Math.min(1, evoK));
    ctx.strokeStyle = `rgba(255,246,205,${(0.8 * (1 - k)).toFixed(3)})`;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, r * (1.0 + k * 2.0), 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = art.c1;
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + seed;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * (2.1 - k * 0.7), Math.sin(a) * r * (2.1 - k * 0.7));
      ctx.lineTo(Math.cos(a) * r * (1.25 - k * 0.35), Math.sin(a) * r * (1.25 - k * 0.35));
      ctx.stroke();
    }
  }
  // 本源光晕
  ctx.globalAlpha = Math.max(0, 0.16 + 0.08 * Math.sin(t * 3 + seed) + windK * 0.16 + chargeK * 0.16);
  ctx.fillStyle = art.c2;
  ctx.beginPath(); ctx.arc(0, 0, r * (1.55 + windK * 0.35), 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;
  if (art.shape === 'flame') {
    const wb = Math.sin(t * 9 + seed) * r * 0.14;
    ctx.fillStyle = art.c1;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.62 + wb);
    ctx.quadraticCurveTo(r * 0.98, -r * 0.25, r * 0.72, r * 0.48);
    ctx.quadraticCurveTo(0, r * 1.02, -r * 0.72, r * 0.48);
    ctx.quadraticCurveTo(-r * 0.98, -r * 0.25, 0, -r * 1.62 + wb);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = art.c2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.95 + wb * 0.6);
    ctx.quadraticCurveTo(r * 0.6, -r * 0.1, r * 0.45, r * 0.42);
    ctx.quadraticCurveTo(0, r * 0.82, -r * 0.45, r * 0.42);
    ctx.quadraticCurveTo(-r * 0.6, -r * 0.1, 0, -r * 0.95 + wb * 0.6);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = art.c3;
    ctx.beginPath(); ctx.arc(0, r * 0.15, r * 0.34, 0, Math.PI * 2); ctx.fill();
  } else if (art.shape === 'bolt') {
    const j = Math.sin(t * 18 + seed) * r * 0.1;
    ctx.fillStyle = art.c1;
    ctx.beginPath();
    ctx.moveTo(j, -r * 1.45);
    ctx.lineTo(r * 0.62, -r * 0.36);
    ctx.lineTo(r * 0.28, -r * 0.05);
    ctx.lineTo(r * 0.78, r * 0.28);
    ctx.lineTo(r * 0.22, r * 1.08);
    ctx.lineTo(0, r * 1.24);
    ctx.lineTo(-r * 0.5, r * 0.52);
    ctx.lineTo(-r * 0.2, r * 0.12);
    ctx.lineTo(-r * 0.72, -r * 0.3);
    ctx.lineTo(-r * 0.18, -r * 0.62);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = art.c2;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = art.c3;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2); ctx.fill();
    for (let k = 0; k < 3; k++) {           // 环绕电火花
      const a = t * 3.2 + k * 2.09 + seed;
      ctx.fillStyle = art.c1;
      ctx.beginPath(); ctx.arc(Math.cos(a) * r * 1.25, Math.sin(a) * r * 1.25, r * 0.11, 0, Math.PI * 2); ctx.fill();
    }
    if (windK > 0) {                        // 近战前摇：从身体伸出电苗（长度到判定半径）
      const reach = cfg.meleeRange || 80;
      ctx.strokeStyle = `rgba(200,240,255,${(0.45 + 0.5 * windK).toFixed(3)})`;
      ctx.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + 0.6 + Math.sin(t * 20 + k) * 0.2;
        const len = r * 0.8 + (reach - r * 0.8) * windK;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5);
        ctx.lineTo(Math.cos(a + 0.18) * len * 0.55, Math.sin(a + 0.18) * len * 0.55);
        ctx.lineTo(Math.cos(a - 0.12) * len, Math.sin(a - 0.12) * len);
        ctx.stroke();
      }
    }
  } else if (art.shape === 'mote') {
    const drift = Math.sin(t * 1.6 + seed) * r * 0.16;
    for (let k = 0; k < 4; k++) {           // 雾团：多层半透明云团
      const a = k * 1.57 + 0.4;
      ctx.globalAlpha = 0.55 - k * 0.08;
      ctx.fillStyle = k % 2 ? art.c2 : art.c1;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * r * 0.42 + drift * (k % 2 ? 1 : -1), Math.sin(a) * r * 0.32 - r * 0.12, r * 0.56, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.62;
    ctx.fillStyle = art.c2;
    ctx.beginPath(); ctx.arc(drift * 0.4, r * 0.1, r * 0.95, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = art.c3;
    ctx.beginPath(); ctx.arc(drift * 0.5, r * 0.06, r * 0.34, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = art.c3; ctx.lineWidth = 1.4; ctx.globalAlpha = 0.45 + 0.25 * Math.sin(t * 4 + seed);
    for (let k = 0; k < 2; k++) {
      const a = t * 1.2 + k * Math.PI + seed;
      ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.55, r * 0.55, a, a + 1.7); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (art.shape === 'drop') {
    const bob = Math.sin(t * 4 + seed) * r * 0.08;
    ctx.fillStyle = art.c2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.42 + bob);
    ctx.bezierCurveTo(r * 0.25, -r * 0.8, r * 0.92, -r * 0.15, r * 0.82, r * 0.38);
    ctx.bezierCurveTo(r * 0.72, r * 0.98, -r * 0.72, r * 0.98, -r * 0.82, r * 0.38);
    ctx.bezierCurveTo(-r * 0.92, -r * 0.15, -r * 0.25, -r * 0.8, 0, -r * 1.42 + bob);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = art.c1;
    ctx.beginPath(); ctx.ellipse(-r * 0.18, -r * 0.08, r * 0.34, r * 0.42, -0.3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = art.c3;
    ctx.beginPath(); ctx.arc(-r * 0.26, -r * 0.2, r * 0.14, 0, Math.PI * 2); ctx.fill();
    for (let k = 0; k < 3; k++) {           // 内部上浮气泡
      const ph = (t * 0.8 + k * 0.33 + seed) % 1;
      ctx.fillStyle = art.c3;
      ctx.globalAlpha = 0.6 * (1 - ph);
      ctx.beginPath(); ctx.arc(Math.sin(k * 2.1 + seed) * r * 0.4, r * 0.55 - ph * r * 0.9, 1.6 + (1 - ph) * 1.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.rotate(Math.sin(t * 1.2 + seed) * 0.16);
    ctx.fillStyle = art.c2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.5); ctx.lineTo(r * 0.62, -r * 0.5); ctx.lineTo(r * 0.5, r * 0.55);
    ctx.lineTo(0, r * 1.25); ctx.lineTo(-r * 0.5, r * 0.55); ctx.lineTo(-r * 0.62, -r * 0.5);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = art.c1;
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.1); ctx.lineTo(r * 0.32, -r * 0.35); ctx.lineTo(r * 0.24, r * 0.4);
    ctx.lineTo(0, r * 0.86); ctx.lineTo(-r * 0.24, r * 0.4); ctx.lineTo(-r * 0.32, -r * 0.35);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = art.c3;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = art.c1; ctx.lineWidth = 1.4;
    for (let k = 0; k < 3; k++) {
      const a = t * 1.5 + k * Math.PI / 3 + seed;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5);
      ctx.lineTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
      ctx.stroke();
    }
  }
  if (art.elite) {                          // 精英：常驻外环 + 王冠尖刺
    ctx.strokeStyle = art.c1; ctx.lineWidth = 2;
    ctx.globalAlpha = 0.55 + 0.25 * Math.sin(t * 4 + seed);
    ctx.setLineDash([8, 6]);
    ctx.beginPath(); ctx.arc(0, 0, r * 1.3, t * 0.8, t * 0.8 + Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.fillStyle = art.c3;
    for (let k = -1; k <= 1; k++) {
      const bx = k * r * 0.36;
      ctx.beginPath();
      ctx.moveTo(bx - r * 0.14, -r * 1.15);
      ctx.lineTo(bx, -r * (1.62 + (k === 0 ? 0.16 : 0)));
      ctx.lineTo(bx + r * 0.14, -r * 1.15);
      ctx.closePath(); ctx.fill();
    }
  }
  if (chargeK > 0) {                        // 引雷蓄力环
    ctx.strokeStyle = `rgba(140,200,255,${(0.5 + 0.4 * chargeK).toFixed(3)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, r + 6 + chargeK * 22, 0, Math.PI * 2); ctx.stroke();
  }
  if (e.wmDashT > 0) {                      // 雷驰拖尾
    ctx.strokeStyle = 'rgba(160,220,255,0.5)'; ctx.lineWidth = 2;
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath(); ctx.moveTo(k * r * 0.45, r * 0.5); ctx.lineTo(k * r * 0.55, r * 1.5); ctx.stroke();
    }
  }
  if (e.wmChargeT > 0) {                    // 精英被落雷命中：充能电弧
    ctx.strokeStyle = `rgba(220,245,255,${(0.5 + 0.4 * Math.abs(Math.sin(t * 26))).toFixed(3)})`;
    ctx.lineWidth = 1.8;
    for (let k = 0; k < 3; k++) {
      const a = t * 9 + k * 2.1;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
      ctx.lineTo(Math.cos(a + 0.3) * r * 1.4, Math.sin(a + 0.3) * r * 1.4);
      ctx.lineTo(Math.cos(a + 0.05) * r * 1.65, Math.sin(a + 0.05) * r * 1.65);
      ctx.stroke();
    }
  }
  if (e.wmAttackFxT > 0) {                  // 出手瞬间亮闪
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2); ctx.fill();
  }
  // V1.82：天气元素头顶名牌（数量上限 4，常显不杂乱）+ 进化进度环 / 上箭头
  const cue = weatherMobEvolveCue(e);
  const nm = (ENEMY_TYPES[e.type] || {}).name || '';
  if (nm) {
    ctx.save();
    ctx.font = 'bold 9px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    const tw = ctx.measureText(nm).width + 10;
    const ly = -r * 1.95;
    ctx.fillStyle = art.elite ? 'rgba(10,20,38,0.82)' : 'rgba(8,18,26,0.66)';
    ctx.beginPath(); ctx.roundRect(-tw / 2, ly - 10, tw, 13, 6); ctx.fill();
    ctx.strokeStyle = art.elite ? `rgba(255,225,150,${(0.5 + 0.3 * Math.sin(t * 5)).toFixed(3)})` : `${art.c1}88`;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = art.elite ? '#ffe9a8' : art.c1;
    ctx.fillText(nm, 0, ly);
    if (cue > 0) {
      ctx.strokeStyle = `rgba(255,238,160,${(0.6 + 0.35 * Math.sin(t * 9)).toFixed(3)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.46, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.08, cue));
      ctx.stroke();
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      ctx.moveTo(0, ly - 15); ctx.lineTo(4.5, ly - 21); ctx.lineTo(-4.5, ly - 21); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  if (flash) {
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath(); ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawEnemyModel(e, enemyColor, avatarCtx) {
  const paint = (ctx) => {
  const r = e.r;
  const flash = e.hitFlashUntil > gameTime;
  const body = flash ? '#fff0cf' : enemyColor;
  const dark = flash ? '#8f7259' : '#263942';
  const line = '#102a31';
  // V1.59：按「半径 + 配色」缓存局部渐变（所有敌人共用，不再每帧每只新建）
  const grad = cachedGradient(ctx, `enemy|${r}|${body}|${dark}`, (c) => {
    const g = c.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, body); g.addColorStop(1, dark);
    return g;
  });
  const poly = (points, fill = grad, stroke = line, width = 1.5) => {
    ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = width;
    ctx.beginPath(); points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.closePath(); ctx.fill(); ctx.stroke();
  };
  const ellipse = (x, y, rx, ry, fill = grad, stroke = line, width = 1.5) => {
    ctx.fillStyle = fill; ctx.strokeStyle = stroke; ctx.lineWidth = width;
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  };
  const eye = (x, y, color = '#fff1d3', pupil = '#18272c') => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, Math.max(1.5, r * .14), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = pupil; ctx.beginPath(); ctx.arc(x + r * .035, y, Math.max(.7, r * .065), 0, Math.PI * 2); ctx.fill();
  };
  const face = (look = 0) => {
    eye(-r * .28 + look, -r * .16); eye(r * .28 + look, -r * .16);
    ctx.strokeStyle = '#1b3035'; ctx.lineWidth = Math.max(1, r * .07);
    ctx.beginPath(); ctx.moveTo(-r * .16, r * .16); ctx.quadraticCurveTo(0, r * .28, r * .16, r * .16); ctx.stroke();
  };
  ctx.save(); ctx.translate(e.x, e.y); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  if (e.type === 'grunt') {
    ellipse(0, 0, r * 1.02, r * .9);
    poly([[-r*.72,-r*.52],[-r*.95,-r*1.18],[-r*.28,-r*.82]], body);
    poly([[r*.72,-r*.52],[r*.95,-r*1.18],[r*.28,-r*.82]], body);
    face();
    ctx.fillStyle = '#e8c98b';
    poly([[-r*.72,r*.2],[-r*.45,r*.58],[-r*.18,r*.18]], '#e8c98b', line, 1);
    poly([[r*.72,r*.2],[r*.45,r*.58],[r*.18,r*.18]], '#e8c98b', line, 1);
  } else if (e.type === 'fast') {
    poly([[-r*1.15,r*.35],[-r*.65,-r*.55],[-r*.05,-r*.78],[r*.7,-r*.45],[r*1.2,r*.1],[r*.5,r*.72],[-r*.55,r*.7]], grad);
    poly([[-r*.45,-r*.55],[-r*.2,-r*1.35],[r*.05,-r*.7]], body, line, 1.2);
    poly([[r*.42,-r*.48],[r*.68,-r*1.18],[r*.78,-r*.35]], body, line, 1.2);
    eye(r*.1, -r*.08, '#fff7e7', '#1e2630');
    ctx.strokeStyle = '#ffe39b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-r*1.1,r*.5); ctx.lineTo(-r*1.45,r*.78); ctx.stroke();
  } else if (e.type === 'ranged') {
    ellipse(0, r*.08, r*.95, r*.82);
    poly([[-r*.94,-r*.2],[-r*.38,-r*1.22],[r*.44,-r*1.1],[r*.95,-r*.2],[r*.5,-r*.42],[-r*.45,-r*.42]], body);
    ctx.fillStyle = '#f4cde4'; ctx.beginPath(); ctx.arc(-r*.28,-r*.13,r*.1,0,Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(r*.28,-r*.13,r*.1,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle = '#e8b8df'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(-r*1.18,-r*.4); ctx.lineTo(-r*1.18,r*.75); ctx.stroke();
    ctx.beginPath(); ctx.arc(-r*1.18,-r*.5,r*.36,0,Math.PI*2); ctx.stroke();
  } else if (e.type === 'bomber') {
    ellipse(0, 0, r*.92, r*.92);
    ctx.fillStyle = '#c9a06a'; ctx.beginPath(); ctx.arc(-r*.28,-r*.15,r*.12,0,Math.PI*2); ctx.fill(); ctx.beginPath(); ctx.arc(r*.28,-r*.15,r*.12,0,Math.PI*2); ctx.fill();
    ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0,-r*.9); ctx.quadraticCurveTo(r*.65,-r*1.35,r*.42,-r*1.7); ctx.stroke();
    const blink = .55 + .45 * Math.sin(gameTime * 14); ctx.fillStyle = `rgba(255,70,45,${blink})`; ctx.beginPath(); ctx.arc(r*.42,-r*1.7,Math.max(2,r*.18),0,Math.PI*2); ctx.fill();
  } else if (e.type === 'hunter') {
    ellipse(0, r*.1, r*.86, r*.7);
    poly([[-r*.9,-r*.15],[-r*.2,-r*.75],[r*.88,-r*.2],[r*.2,r*.18],[-r*.8,r*.22]], body);
    ctx.fillStyle = '#1b2730'; ctx.fillRect(-r*.55,-r*.18,r*1.1,r*.2); eye(-r*.26,-r*.08,'#ffcad6','#541e39'); eye(r*.26,-r*.08,'#ffcad6','#541e39');
    ctx.strokeStyle = '#f3a0bf'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(r*.5,r*.15,r*.62,-.9,.9); ctx.stroke();
  } else if (e.type === 'healer') {
    poly([[-r*.78,r*.68],[-r*.58,-r*.55],[0,-r*.95],[r*.58,-r*.55],[r*.78,r*.68]], grad);
    ctx.fillStyle = '#d9f5c8'; ctx.fillRect(-r*.12,-r*.45,r*.24,r*.8); ctx.fillRect(-r*.4,-r*.18,r*.8,r*.24);
    eye(-r*.25,-r*.52,'#efffe8','#285a3a'); eye(r*.25,-r*.52,'#efffe8','#285a3a');
  } else if (e.type === 'shielder') {
    ellipse(0, 0, r*.82, r*.86);
    face();
    ctx.fillStyle = '#bdefff'; ctx.strokeStyle = '#276d8b'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-r*.9,r*.05,r*.78,-1.2,1.2); ctx.lineTo(-r*.9,r*.75); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(-r*.9,-r*.48); ctx.lineTo(-r*.9,r*.5); ctx.stroke();
  } else if (e.type === 'summoner') {
    poly([[-r*.75,r*.78],[-r*.6,-r*.35],[0,-r*.92],[r*.6,-r*.35],[r*.75,r*.78]], grad);
    face();
    ctx.strokeStyle = '#d9b4ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(r*.85,r*.78); ctx.lineTo(r*1.1,-r*1.1); ctx.stroke();
    ctx.fillStyle = '#e8c6ff'; ctx.beginPath(); ctx.arc(r*1.1,-r*1.2,r*.2,0,Math.PI*2); ctx.fill();
  } else if (e.type === 'ember_wisp') {
    // V1.74 余烬鬼火：飘忽的小火团 + 尾焰 + 亮眼
    const wob = Math.sin(gameTime * 9 + e.x * .05) * r * .12;
    ctx.fillStyle = 'rgba(255,120,40,0.22)';
    ctx.beginPath(); ctx.arc(0, 0, r * 1.55, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ff6b2b';
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.5 + wob);
    ctx.quadraticCurveTo(r * .95, -r * .2, r * .72, r * .45);
    ctx.quadraticCurveTo(0, r * 1.0, -r * .72, r * .45);
    ctx.quadraticCurveTo(-r * .95, -r * .2, 0, -r * 1.5 + wob);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd35c';
    ctx.beginPath(); ctx.arc(0, r * .08, r * .52, 0, Math.PI * 2); ctx.fill();
    eye(-r * .22, r * .02, '#fff8e0', '#7a2a10'); eye(r * .22, r * .02, '#fff8e0', '#7a2a10');
  } else if (e.type === 'ember_spitter') {
    // 炽焰投手：熔岩小怪 + 口部火光
    ellipse(0, 0, r * .9, r * .82);
    poly([[-r * .6, -r * .5], [-r * .42, -r * 1.15], [-r * .12, -r * .62]], '#ff9b4a');
    poly([[r * .6, -r * .5], [r * .42, -r * 1.15], [r * .12, -r * .62]], '#ff9b4a');
    eye(-r * .28, -r * .12, '#fff2cc', '#7a2a10'); eye(r * .28, -r * .12, '#fff2cc', '#7a2a10');
    const glow = .5 + .5 * Math.sin(gameTime * 8 + e.x * .03);
    ctx.fillStyle = `rgba(255,${Math.round(140 + glow * 60)},60,${(.55 + glow * .4).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(0, r * .24, r * .3, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, r * .24, r * .42, 0, Math.PI * 2); ctx.stroke();
  } else if (e.type === 'frost_wolf') {
    // 霜牙狼：冰蓝狼形（尾 + 身体 + 尖耳 + 吻部）
    poly([[-r * 1.05, r * .12], [-r * 1.5, -r * .28], [-r * .95, -r * .22]], '#bfeaff', line, 1.2);
    ellipse(0, r * .08, r * .9, r * .62, grad);
    poly([[-r * .55, -r * .35], [-r * .42, -r * 1.05], [-r * .08, -r * .48]], '#cdefff', line, 1.2);
    poly([[r * .55, -r * .35], [r * .42, -r * 1.05], [r * .08, -r * .48]], '#cdefff', line, 1.2);
    poly([[r * .35, 0], [r * 1.05, r * .22], [r * .5, r * .5]], '#bfeaff', line, 1.2);
    eye(-r * .15, -r * .16, '#eaffff', '#1d5a8a'); eye(r * .26, -r * .16, '#eaffff', '#1d5a8a');
    ctx.fillStyle = '#e8fbff';
    ctx.beginPath(); ctx.moveTo(r * .78, r * .36); ctx.lineTo(r * .9, r * .56); ctx.lineTo(r * .92, r * .36); ctx.closePath(); ctx.fill();
  } else if (e.type === 'ice_archer') {
    // 冰晶射手：兜帽冰灵 + 手中冰晶弓
    poly([[-r * .72, r * .78], [-r * .58, -r * .35], [0, -r * .95], [r * .58, -r * .35], [r * .72, r * .78]], grad);
    face();
    ctx.strokeStyle = '#d9f5ff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-r * 1.02, 0, r * .72, -1.0, 1.0); ctx.stroke();
    ctx.strokeStyle = 'rgba(210,245,255,0.7)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(-r * 1.02, -r * .58); ctx.lineTo(-r * 1.02, r * .58); ctx.stroke();
    ctx.fillStyle = '#bfeeff';
    ctx.beginPath(); ctx.moveTo(-r * .55, 0); ctx.lineTo(-r * .95, -r * .12); ctx.lineTo(-r * .95, r * .12); ctx.closePath(); ctx.fill();
  } else if (e.type === 'elite') {
    if (e.eliteKind === 'net') {
      // V1.51 绿色精英「灌木」：与树怪同一类造型 —— 棕色树干 + 成团灌木叶 + 红眼鬼魅感
      const sway = Math.sin(gameTime * 2 + e.x * 0.02) * r * 0.06;
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.beginPath(); ctx.ellipse(0, r * .84, r * .8, r * .26, 0, 0, Math.PI * 2); ctx.fill();
      // 树干与分叉枝
      poly([[-r*.28, r*.8], [-r*.16, -r*.3], [r*.16, -r*.3], [r*.28, r*.8]], '#4a3320', '#2b1a0e', 1.2);
      poly([[-r*.1, -r*.12], [-r*.72, -r*.62], [-r*.56, -r*.76], [-r*.04, -r*.34]], '#3c2a18', '#2b1a0e', 1);
      poly([[r*.1, -r*.12], [r*.72, -r*.62], [r*.56, -r*.76], [r*.04, -r*.34]], '#3c2a18', '#2b1a0e', 1);
      // 成团灌木叶（暗底 → 主体 → 受光面，与树怪树冠同色系）
      const bush = (fill, k, dx, dy) => {
        ctx.fillStyle = fill; ctx.beginPath();
        ctx.arc(sway * .5 + dx, -r * .62 + dy, r * .58 * k, 0, Math.PI * 2);
        ctx.arc(sway * .5 + dx - r * .48 * k, -r * .34 + dy, r * .42 * k, 0, Math.PI * 2);
        ctx.arc(sway * .5 + dx + r * .48 * k, -r * .36 + dy, r * .42 * k, 0, Math.PI * 2);
        ctx.arc(sway * .5 + dx, -r * .98 + dy, r * .4 * k, 0, Math.PI * 2);
        ctx.fill();
      };
      bush('#2f5a28', 1.08, 0, r * .06);
      bush('#4f8a3e', 1, 0, 0);
      bush('#8fc06a', 0.4, -r * .22, -r * .28);
      // V1.53 美术：灌木上的小花 / 浆果（一眼认出是灌木而不是普通树怪）
      const berries = [[-r * 0.42, -r * 0.78, '#ffd86a'], [r * 0.36, -r * 0.92, '#ff9e8a'], [r * 0.52, -r * 0.5, '#ffd86a'], [-r * 0.22, -r * 1.12, '#ff9e8a']];
      for (const [bx, by, bcol] of berries) {
        ctx.fillStyle = bcol;
        ctx.beginPath(); ctx.arc(sway * .5 + bx, by, r * 0.07, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath(); ctx.arc(sway * .5 + bx - r * 0.02, by - r * 0.02, r * 0.025, 0, Math.PI * 2); ctx.fill();
      }
      // 红眼（与树怪同款）
      ctx.fillStyle = '#241408';
      ctx.beginPath(); ctx.ellipse(-r * .18, -r * .22, r * .13, r * .11, 0, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.ellipse(r * .18, -r * .22, r * .13, r * .11, 0, 0, Math.PI * 2); ctx.fill();
      const glow = 0.7 + 0.3 * Math.sin(gameTime * 6);
      ctx.fillStyle = `rgba(255,86,60,${glow})`;
      ctx.beginPath(); ctx.arc(-r * .18, -r * .23, r * .06, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r * .18, -r * .23, r * .06, 0, Math.PI * 2); ctx.fill();
      // V1.51：两只小枝手臂 + 读条时手里的道具（普攻举石块 / 控制甩藤蔓环）
      const casting = (e.warnT || 0) > 0;
      const rock = casting && e.castKind === 'rock';
      const netCast = casting && e.castKind !== 'rock';
      const armWave = Math.sin(gameTime * 8) * r * 0.05;
      poly([[-r * .56, -r * .04], [-r * .84, -r * .2], [-r * 1.04, -r * .36 - armWave], [-r * .96, -r * .45 - armWave], [-r * .74, -r * .3], [-r * .5, -r * .14]], '#4a3320', '#2b1a0e', 1);
      const handY = (rock || netCast) ? -r * .99 : -r * .42;
      poly([[r * .56, -r * .04], [r * .84, -r * .2], [r * 1.02, handY + r * .12], [r * .94, handY], [r * .74, -r * .3], [r * .5, -r * .14]], '#4a3320', '#2b1a0e', 1);
      if (rock) {
        // 普攻（落石）：手里举着一块明显棱角分明的灰石头
        const sx = r * 1.28, sy = -r * 1.42 + Math.sin(gameTime * 10) * r * 0.04;
        // V1.53 美术：石块蓄力光晕
        const glowR = ctx.createRadialGradient(sx, sy, 2, sx, sy, r * 0.75);
        glowR.addColorStop(0, `rgba(255,190,120,${0.32 + 0.24 * Math.abs(Math.sin(gameTime * 10))})`);
        glowR.addColorStop(1, 'rgba(255,150,90,0)');
        ctx.fillStyle = glowR;
        ctx.beginPath(); ctx.arc(sx, sy, r * 0.75, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#8f9499'; ctx.strokeStyle = '#343a3f'; ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx - r * .16, sy - r * .22); ctx.lineTo(sx + r * .1, sy - r * .34); ctx.lineTo(sx + r * .3, sy - r * .12);
        ctx.lineTo(sx + r * .24, sy + r * .2); ctx.lineTo(sx - r * .06, sy + r * .28); ctx.lineTo(sx - r * .26, sy + r * .04);
        ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(235,240,245,0.55)';
        ctx.beginPath(); ctx.arc(sx - r * .04, sy - r * .14, r * .1, 0, Math.PI * 2); ctx.fill();
      } else if (netCast) {
        // 控制（补网）：手里甩着一圈带叶的绿色藤蔓环
        const cx = r * 1.3, cy = -r * 1.34 + Math.sin(gameTime * 9) * r * 0.05;
        ctx.save();
        ctx.translate(cx, cy); ctx.rotate(Math.sin(gameTime * 10) * 0.5);
        // V1.53 美术：藤蔓环蓄力光晕
        const glowN = ctx.createRadialGradient(0, 0, 2, 0, 0, r * 0.62);
        glowN.addColorStop(0, `rgba(140,240,150,${0.28 + 0.2 * Math.abs(Math.sin(gameTime * 10))})`);
        glowN.addColorStop(1, 'rgba(110,220,130,0)');
        ctx.fillStyle = glowN;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#2f6f33'; ctx.lineWidth = Math.max(2.5, r * 0.1);
        ctx.beginPath(); ctx.ellipse(0, 0, r * 0.36, r * 0.22, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#8fe06a'; ctx.lineWidth = Math.max(1.4, r * 0.05);
        ctx.beginPath(); ctx.ellipse(0, 0, r * 0.36, r * 0.22, 0, 0.4, Math.PI * 1.5); ctx.stroke();
        ctx.fillStyle = '#9be060';
        ctx.beginPath(); ctx.ellipse(r * .4, -r * .06, r * .12, r * .06, 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.ellipse(-r * .4, r * .08, r * .11, r * .055, Math.PI + 0.5, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    } else if (e.eliteKind === 'ember') {
      // V1.84 熔核行刑者：暗红岩躯 + 熔岩裂纹 + 火焰双角 + 熔火刃
      const t = gameTime, glow = 0.55 + 0.45 * Math.sin(t * 5 + e.x * 0.03);
      const aura = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 1.55);
      aura.addColorStop(0, `rgba(255,120,40,${(0.20 + glow * 0.16).toFixed(3)})`);
      aura.addColorStop(1, 'rgba(255,90,20,0)');
      ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(0, 0, r * 1.55, 0, Math.PI * 2); ctx.fill();
      poly([[-r * .55, -r * .5], [-r * .92, -r * 1.3], [-r * .15, -r * .78]], '#ff8a3c', '#7a2a10', 1.2);
      poly([[r * .55, -r * .5], [r * .92, -r * 1.3], [r * .15, -r * .78]], '#ff8a3c', '#7a2a10', 1.2);
      ellipse(0, 0, r * .92, r * .88, grad);
      ctx.strokeStyle = `rgba(255,180,90,${(0.55 + glow * 0.4).toFixed(3)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-r * .42, -r * .3); ctx.lineTo(-r * .12, 0); ctx.lineTo(-r * .36, r * .34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(r * .44, -r * .32); ctx.lineTo(r * .12, r * .02); ctx.lineTo(r * .38, r * .38); ctx.stroke();
      ctx.fillStyle = `rgba(255,222,140,${(0.6 + glow * 0.35).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(0, r * .2, r * .2, 0, Math.PI * 2); ctx.fill();
      face();
      poly([[r * .76, r * .12], [r * 1.56, -r * .52], [r * 1.3, r * .22], [r * .86, r * .4]], '#ff9b4a', '#7a2a10', 1.2);
    } else if (e.eliteKind === 'frost') {
      // V1.84 寒霜督军：冰蓝铠甲 + 霜晶肩甲 + 冰棱长枪
      const t = gameTime, glow = 0.55 + 0.45 * Math.sin(t * 4 + e.y * 0.03);
      const aura = ctx.createRadialGradient(0, 0, r * 0.5, 0, 0, r * 1.5);
      aura.addColorStop(0, `rgba(150,220,255,${(0.18 + glow * 0.14).toFixed(3)})`);
      aura.addColorStop(1, 'rgba(120,200,255,0)');
      ctx.fillStyle = aura; ctx.beginPath(); ctx.arc(0, 0, r * 1.5, 0, Math.PI * 2); ctx.fill();
      poly([[-r * .82, -r * .34], [-r * 1.18, -r * .84], [-r * .5, -r * .62]], '#d8f4ff', '#3f8dc4', 1.2);
      poly([[r * .82, -r * .34], [r * 1.18, -r * .84], [r * .5, -r * .62]], '#d8f4ff', '#3f8dc4', 1.2);
      ellipse(0, 0, r * .9, r * .86, grad);
      ctx.strokeStyle = `rgba(220,246,255,${(0.5 + glow * 0.4).toFixed(3)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-r * .4, r * .32); ctx.lineTo(0, r * .12); ctx.lineTo(r * .4, r * .32); ctx.stroke();
      face();
      poly([[r * .72, r * .5], [r * 1.72, -r * .72], [r * 1.36, -r * .18], [r * .86, r * .34]], '#cdefff', '#2c5f9e', 1.2);
      for (let k = 0; k < 3; k++) {
        const ph = (t * 0.8 + k * 0.33) % 1;
        ctx.fillStyle = `rgba(232,250,255,${((1 - ph) * 0.6).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(Math.cos(k * 2.1) * r * 1.1, -r * 0.4 - ph * r * 1.1, 1.6 + (1 - ph) * 1.2, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ellipse(0, 0, r*.9, r*.9);
      for (let i=0;i<8;i++) { const a=i*Math.PI/4; poly([[Math.cos(a)*r*.65,Math.sin(a)*r*.65],[Math.cos(a+.18)*(r+9),Math.sin(a+.18)*(r+9)],[Math.cos(a-.18)*(r+9),Math.sin(a-.18)*(r+9)]], body, dark, 1); }
      face();
      if (e.eliteKind === 'buffer') {
        // 增益者：金色战旗
        ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(r*.72, r*.5); ctx.lineTo(r*.78, -r*1.15); ctx.stroke();
        ctx.fillStyle = '#ffd75e'; ctx.beginPath(); ctx.moveTo(r*.78, -r*1.15); ctx.lineTo(r*1.45, -r*.85); ctx.lineTo(r*.78, -r*.55); ctx.closePath(); ctx.fill();
      }
    }
  } else if (WEATHER_MOB_CFG[e.type]) {
    // V1.79 天气元素：本源元素动态美术（按 type 的形状 / 配色分支）
    drawWeatherMobArt(ctx, e, r, flash);
  } else if (e.type === 'mimic') {
    // V1.85 宝箱怪美术重做：木箱 + 铁艺包角 + 金边 + 双排尖牙 + 口腔舌头；
    //   前摇蓄势张大 → 连咬阶段每口快速闭合再张开（由 e.chompT 驱动），咬合瞬间前冲 + 冲击线
    const t = gameTime;
    const gap = Math.max(0.01, MIMIC_CFG.chompGap);
    const inChomp = e.chompLeft > 0;
    const snap = inChomp ? Math.max(0, Math.min(1, (gap - (e.chompT || 0)) / gap)) : 0;   // 0=刚咬合 / 1=张到最大
    const windK = e.swingT > 0 ? Math.max(0, Math.min(1, 1 - e.swingT / MIMIC_CFG.wind)) : 0;
    let open;
    if (e.swingT > 0) open = 0.05 + 0.95 * windK + Math.sin(t * 46) * 0.025;             // 前摇：盖子逐渐张大并微颤
    else if (inChomp) open = 0.06 + 0.94 * Math.sin(snap * Math.PI / 2);                  // 连咬：快速开合
    else open = 0;
    const biteFlash = inChomp && snap < 0.24 ? 1 - snap / 0.24 : 0;
    ctx.save();
    ctx.translate(0, biteFlash * r * 0.06);
    // 地面阴影
    ctx.fillStyle = 'rgba(6,25,28,0.32)';
    ctx.beginPath(); ctx.ellipse(0, r * 0.84, r * 1.02, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    // 张开时露出深色口腔 + 舌头 + 喉部暖光
    if (open > 0.04) {
      const mouthH = r * (0.2 + 0.62 * open);
      const mg = ctx.createLinearGradient(0, -mouthH, 0, r * 0.12);
      mg.addColorStop(0, '#190805'); mg.addColorStop(1, '#5c1d14');
      ctx.fillStyle = mg;
      ctx.beginPath(); ctx.roundRect(-r * 0.82, -mouthH + r * 0.06, r * 1.64, mouthH + r * 0.12, r * 0.12); ctx.fill();
      ctx.fillStyle = 'rgba(255,96,72,0.22)';
      ctx.beginPath(); ctx.ellipse(0, -mouthH * 0.44, r * 0.34, mouthH * 0.24, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#c0403f';
      ctx.beginPath(); ctx.ellipse(r * 0.08, -mouthH * 0.16 + r * 0.06, r * 0.3, r * 0.12, 0.12, 0, Math.PI * 2); ctx.fill();
    }
    // 箱体（木纹渐变）
    const wood = ctx.createLinearGradient(0, -r * 0.22, 0, r * 0.86);
    wood.addColorStop(0, '#a86a32'); wood.addColorStop(0.55, '#8a5528'); wood.addColorStop(1, '#5d3517');
    ctx.fillStyle = wood; ctx.strokeStyle = '#2b1a0c'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.roundRect(-r * 0.88, -r * 0.22, r * 1.76, r * 1.06, r * 0.14); ctx.fill(); ctx.stroke();
    // 木板拼缝
    ctx.strokeStyle = 'rgba(44,24,10,0.55)'; ctx.lineWidth = 1;
    for (let k = 0; k < 2; k++) {
      const yy = r * (0.12 + k * 0.34);
      ctx.beginPath(); ctx.moveTo(-r * 0.82, yy); ctx.lineTo(r * 0.82, yy); ctx.stroke();
    }
    // 底部铁艺箍 + 金边
    ctx.fillStyle = '#6f4a24';
    ctx.fillRect(-r * 0.86, r * 0.62, r * 1.72, r * 0.16);
    ctx.fillStyle = '#d9b56a'; ctx.strokeStyle = '#5c3f18'; ctx.lineWidth = 1.1;
    ctx.fillRect(-r * 0.86, r * 0.6, r * 1.72, r * 0.07);
    ctx.fillRect(-r * 0.86, r * 0.76, r * 1.72, r * 0.05);
    for (const sx of [-1, 1]) {              // 左右金属包角
      ctx.fillStyle = '#c9a25e'; ctx.strokeStyle = '#54401e'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(sx > 0 ? r * 0.68 : -r * 0.88, r * 0.6, r * 0.2, r * 0.34, r * 0.05); ctx.fill(); ctx.stroke();
    }
    // 正面锁扣
    ctx.fillStyle = '#d9b56a'; ctx.strokeStyle = '#5c3f18'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect(-r * 0.11, r * 0.06, r * 0.22, r * 0.3, r * 0.05); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#5a3d12';
    ctx.beginPath(); ctx.arc(0, r * 0.2, r * 0.055, 0, Math.PI * 2); ctx.fill();
    // 下排牙齿（箱体上缘）
    ctx.fillStyle = '#f7efd8'; ctx.strokeStyle = '#6b5a3a'; ctx.lineWidth = 0.8;
    for (let i = -2; i <= 2; i++) {
      const tx = i * r * 0.3;
      const th = r * (0.2 + open * 0.12);
      ctx.beginPath(); ctx.moveTo(tx - r * 0.11, -r * 0.18); ctx.lineTo(tx, -r * 0.18 - th); ctx.lineTo(tx + r * 0.11, -r * 0.18); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // 盖子（绕后侧铰链旋转；咬合瞬间快速闭合）
    ctx.save();
    ctx.translate(-r * 0.86, -r * 0.24);
    ctx.rotate(-open * (1.08 + 0.14 * snap));
    const lidGrad = ctx.createLinearGradient(0, -r * 0.64, 0, 0);
    lidGrad.addColorStop(0, '#c17f3c'); lidGrad.addColorStop(1, '#96602c');
    ctx.fillStyle = lidGrad; ctx.strokeStyle = '#2b1a0c'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.roundRect(0, -r * 0.62, r * 1.74, r * 0.64, r * 0.16); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#d9b56a';
    ctx.fillRect(r * 0.74, -r * 0.58, r * 0.22, r * 0.58);
    ctx.fillStyle = 'rgba(255,235,190,0.28)';
    ctx.beginPath(); ctx.roundRect(r * 0.12, -r * 0.56, r * 1.45, r * 0.16, r * 0.07); ctx.fill();
    // 上排牙齿（盖子下缘）
    ctx.fillStyle = '#f7efd8'; ctx.strokeStyle = '#6b5a3a'; ctx.lineWidth = 0.8;
    for (let i = 0; i < 5; i++) {
      const tx = r * 0.2 + i * r * 0.3;
      ctx.beginPath(); ctx.moveTo(tx - r * 0.1, 0); ctx.lineTo(tx, r * 0.26); ctx.lineTo(tx + r * 0.1, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // 眼睛（前摇 / 张口时发亮，咬合瞬间眯起）
    const eyeOpen = 1 - biteFlash * 0.65;
    const eyeGlow = 0.6 + 0.4 * Math.sin(t * (e.swingT > 0 ? 18 : 9)) * (open > 0.2 ? 1 : 0.45);
    for (const exx of [r * 0.58, r * 1.1]) {
      ctx.fillStyle = `rgba(255,210,90,${eyeGlow.toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(exx, -r * 0.34, r * 0.13, r * 0.15 * eyeOpen, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7a240c';
      ctx.beginPath(); ctx.arc(exx + r * 0.03, -r * 0.34, r * 0.055 * eyeOpen + 0.5, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    // 咬合瞬间冲击线（口腔正面迸出）
    if (biteFlash > 0.02) {
      ctx.save();
      ctx.strokeStyle = `rgba(255,236,190,${(biteFlash * 0.9).toFixed(3)})`;
      ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      for (let k = 0; k < 3; k++) {
        const a = -1.0 + k * 0.34;
        const r0 = r * 0.55, r1 = r * (1.0 + 0.3 * biteFlash);
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * r0, r * 0.08 + Math.sin(a) * r0);
        ctx.lineTo(Math.cos(a) * r1, r * 0.08 + Math.sin(a) * r1);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  } else if (e.type === 'boss') {
    ellipse(0, 0, r*.98, r*.92);
    const kind = e.kind || 'charge';
    if (kind === 'charge') {
      poly([[-r*.72,-r*.48],[-r*1.05,-r*1.25],[-r*.25,-r*.85]], '#eec386');
      poly([[r*.72,-r*.48],[r*1.05,-r*1.25],[r*.25,-r*.85]], '#eec386');
      face();
    } else if (kind === 'ember_colossus') {
      // V1.78 熔核巨像：黑曜岩块 + 熔岩裂纹 + 胸口熔核 + 火焰角；V1.82：热浪外焰 + 动态裂纹 + 上浮余烬
      const meltT = gameTime;
      const auraR = r * (1.34 + 0.05 * Math.sin(meltT * 4.2));
      const ag = ctx.createRadialGradient(0, 0, r * 0.75, 0, 0, auraR * 1.25);
      ag.addColorStop(0, 'rgba(255,120,40,0.16)');
      ag.addColorStop(0.6, `rgba(255,80,20,${(0.10 + 0.05 * Math.sin(meltT * 5)).toFixed(3)})`);
      ag.addColorStop(1, 'rgba(255,60,10,0)');
      ctx.fillStyle = ag;
      ctx.beginPath(); ctx.arc(0, 0, auraR * 1.25, 0, Math.PI * 2); ctx.fill();
      poly([[-r*.95,r*.62],[-r*1.08,-r*.42],[-r*.55,-r*1.08],[0,-r*1.28],[r*.58,-r*1.02],[r*1.06,-r*.38],[r*.92,r*.64],[0,r*.86]], '#3a2a24', '#1a0f0c', 2);
      poly([[-r*.72,r*.42],[-r*.8,-r*.3],[-r*.36,-r*.82],[r*.05,-r*.96],[r*.45,-r*.7],[r*.72,-r*.22],[r*.6,r*.42],[0,r*.62]], '#5a3a2c', '#1a0f0c', 1.4);
      const crackPulse = 0.75 + 0.25 * Math.abs(Math.sin(meltT * 6));
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#ff8a32'; ctx.lineWidth = 3;
      ctx.globalAlpha = crackPulse;
      ctx.beginPath();
      ctx.moveTo(-r*.45,-r*.62); ctx.lineTo(-r*.22,-r*.28); ctx.lineTo(-r*.46,r*.02);
      ctx.moveTo(r*.5,-r*.55); ctx.lineTo(r*.26,-r*.2); ctx.lineTo(r*.5,r*.14);
      ctx.moveTo(-r*.62,r*.34); ctx.lineTo(-r*.34,r*.5); ctx.lineTo(-r*.12,r*.72);
      ctx.stroke();
      ctx.globalAlpha = 1;
      const core = 0.65 + 0.35 * Math.abs(Math.sin(gameTime * 5));
      const cg = ctx.createRadialGradient(0, r*.06, 1, 0, r*.06, r*.42);
      cg.addColorStop(0, `rgba(255,235,170,${core.toFixed(3)})`);
      cg.addColorStop(0.45, 'rgba(255,150,50,0.95)');
      cg.addColorStop(1, 'rgba(200,60,20,0)');
      ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(0, r*.06, r*.42, 0, Math.PI * 2); ctx.fill();
      poly([[-r*.5,-r*.95],[-r*.78,-r*1.58],[-r*.2,-r*1.12]], '#ff9d3b', '#7a2c10', 1.4);
      poly([[r*.5,-r*.95],[r*.78,-r*1.58],[r*.2,-r*1.12]], '#ff9d3b', '#7a2c10', 1.4);
      ctx.fillStyle = '#ffe066'; ctx.beginPath(); ctx.arc(-r*.28,-r*.36,r*.12,0,Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(r*.28,-r*.36,r*.12,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = '#3a1208'; ctx.beginPath(); ctx.arc(-r*.26,-r*.36,r*.055,0,Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(r*.3,-r*.36,r*.055,0,Math.PI*2); ctx.fill();
      // 上浮余烬（环绕本体缓慢升起，纯读 gameTime）
      for (let k = 0; k < 5; k++) {
        const ph = (meltT * 0.42 + k * 0.21) % 1;
        const a = k * 1.26 + meltT * 0.35;
        const rr = r * (0.9 + 0.3 * Math.sin(meltT * 1.7 + k));
        ctx.fillStyle = `rgba(255,${170 + (k % 2) * 35},70,${((1 - ph) * 0.6).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * rr, Math.sin(a) * rr - ph * r * 0.9, 1.6 + (1 - ph) * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      if (e.phase2) {                       // 狂暴：外圈热浪 + 跳动火舌
        ctx.strokeStyle = `rgba(255,140,60,${(0.35 + 0.25 * Math.sin(gameTime * 9)).toFixed(3)})`;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(0, 0, r*1.34, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = `rgba(255,170,70,${(0.4 + 0.25 * Math.sin(gameTime * 11)).toFixed(3)})`;
        for (let k = 0; k < 8; k++) {
          const a = k * Math.PI / 4 + gameTime * 0.6;
          const l = r * (0.34 + 0.10 * Math.sin(gameTime * 13 + k));
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * r * 1.18, Math.sin(a) * r * 1.18);
          ctx.lineTo(Math.cos(a + 0.16) * (r * 1.18 + l), Math.sin(a + 0.16) * (r * 1.18 + l));
          ctx.lineTo(Math.cos(a - 0.16) * (r * 1.18 + l), Math.sin(a - 0.16) * (r * 1.18 + l));
          ctx.closePath(); ctx.fill();
        }
      }
    } else if (kind === 'frost_lord') {
      // V1.78 霜牙领主：冰蓝兽形 + 冰晶王冠 + 霜牙
      poly([[-r*.9,r*.3],[-r*1.5,-r*.05],[-r*.98,-r*.42]], '#bfeeff', '#20506a', 1.5);
      poly([[-r*.82,r*.64],[-r*1.02,-r*.1],[-r*.6,-r*.86],[0,-r*1.1],[r*.62,-r*.84],[r*1.02,-r*.08],[r*.82,r*.64],[0,r*.86]], '#3b7fae', '#132e42', 2);
      poly([[-r*.68,r*.4],[-r*.78,-r*.2],[-r*.34,-r*.68],[r*.05,-r*.84],[r*.46,-r*.62],[r*.74,-r*.16],[r*.58,r*.4],[0,r*.62]], '#6fb4dc', '#132e42', 1.4);
      for (const [cx, cy, h] of [[-0.46, -0.92, 0.56], [0, -1.0, 0.74], [0.46, -0.92, 0.56]]) {
        poly([[r*(cx-0.16), r*cy], [r*cx, r*(cy-h)], [r*(cx+0.16), r*cy]], '#d9f7ff', '#2a6d90', 1.2);
      }
      ctx.fillStyle = '#eaffff'; ctx.beginPath(); ctx.arc(-r*.26,-r*.34,r*.12,0,Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(r*.26,-r*.34,r*.12,0,Math.PI*2); ctx.fill();
      ctx.fillStyle = '#1b5a82'; ctx.beginPath(); ctx.arc(-r*.24,-r*.34,r*.055,0,Math.PI*2); ctx.fill();
      ctx.beginPath(); ctx.arc(r*.28,-r*.34,r*.055,0,Math.PI*2); ctx.fill();
      poly([[-r*.3,r*.1],[0,r*.34],[r*.3,r*.1],[0,r*.5]], '#e8fbff', '#2a6d90', 1.2);
      if (e.phase2) {
        ctx.strokeStyle = `rgba(160,225,255,${(0.35 + 0.25 * Math.sin(gameTime * 8)).toFixed(3)})`;
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(0, 0, r*1.34, 0, Math.PI * 2); ctx.stroke();
      }
    } else if (kind === 'barrage') {
      ctx.strokeStyle = '#e7b9ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0,0,r*.72,0,Math.PI*2); ctx.stroke();
      ctx.fillStyle = '#f4dcff'; ctx.beginPath(); ctx.arc(0,0,r*.22,0,Math.PI*2); ctx.fill(); face();
    } else if (kind === 'summoner') {
      poly([[-r*.8,r*.82],[-r*.65,-r*.4],[0,-r*1.1],[r*.65,-r*.4],[r*.8,r*.82]], grad);
      ctx.strokeStyle = '#bceee5'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(r*.8,r*.8); ctx.lineTo(r*1.1,-r*1.2); ctx.stroke(); ctx.fillStyle='#d7fff4'; ctx.beginPath(); ctx.arc(r*1.1,-r*1.28,r*.2,0,Math.PI*2); ctx.fill(); face();
    } else {
      poly([[-r*.72,-r*.5],[0,-r*1.35],[r*.72,-r*.5],[r*.45,r*.75],[-r*.45,r*.75]], grad);
      ctx.strokeStyle = '#ffd0a0'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-r*.4,0); ctx.lineTo(r*.4,0); ctx.stroke(); face();
    }
  } else {
    ellipse(0, 0, r, r); face();
  }
  ctx.restore();
  };
  paint(avatarCtx || ctx);   // 这里的 ctx 是模块级主画布（外层没被遮蔽）
}

// 头像（V1.34）：把「角色外观」或某个怪物模型画成一个小方块头像。
// 角色侧 drawCharacter / drawCowCharacter 第一参数本来就是 context，直接能用；
// 怪物侧因为 drawEnemyModel 读的是全局 ctx，所以走上面那个 avatarCtx 参数。
// av 为假值 -> 用当前角色外观；monster 的 id 非法 -> 退回角色外观。
function drawAvatar(c, x, y, r, av, character, opt = {}) {
  const kind = avatarIndex(av) > 0 ? 'monster' : 'char';
  c.save();
  c.beginPath(); c.rect(x - r, y - r, r * 2, r * 2); c.clip();
  if (kind === 'monster') {
    // 假单位：只喂给 drawEnemyModel 真正用到的字段（type / kind / r / x / y / hitFlashUntil）。
    // 体型给 0.72r —— 怪物模型带尖角 / 耳朵会超出本体半径，留一圈余量免得贴边框。
    const def = ENEMY_TYPES[av.type];
    const fake = { type: av.type, kind: def.bossKind || 'charge', r: r * 0.72, x: 0, y: 0, hitFlashUntil: -1 };
    c.translate(x, y);
    drawEnemyModel(fake, def.color, c);
  } else {
    // 角色模型的原点在「身体中心」，本体纵向约 -45 ~ +19，所以缩放后要往上偏一点才居中
    const ch = character || (typeof meta !== 'undefined' && meta.character) || defaultCharacter();
    drawCharacter(c, x, y + r * 0.29, r * 0.44, 0, ch, { time: opt.time || 0, weapon: false });
  }
  c.restore();
}
