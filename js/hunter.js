'use strict';
// Caçada da Casa Dorn: depois que o Inspetor Varga confessa, uma nave de escolta da Casa caça a Andorinha
// no céu de Tarsa. Ela persegue, mira com antecipação e atira em rajadas; a Andorinha responde com o canhão
// de proa (tecla V ou clique com o mouse preso). Desfechos: abater, fugir (sair do alcance, voltar ao espaço
// ou se esconder pousada), buscar refúgio na base do elevador, ou levar uma advertência quando o casco cai demais.
// Tudo no referencial do planeta (como a física da nave); o desenho converte para o referencial da tela.

const Hunter = {
  on: false,
  done: false,
  tried: false,
  mouseFire: false,

  bind(canvas) {
    canvas.addEventListener('pointerdown', e => { if (e.button === 0 && document.pointerLockElement === canvas) this.mouseFire = true; });
    window.addEventListener('pointerup', () => { this.mouseFire = false; });
  },

  // A caçada só acontece em Tarsa, em voo, depois da confissão, uma vez por descida ao planeta
  maybeStart(s) {
    if (this.on || this.tried || !Story.st || !Story.st.huntDue || s.p.story !== 'tarsa') return;
    if (s.phase !== 'flight' || G.modal || (s.agl ?? 0) < 150 || Surface.era === 'passado') return;
    this.tried = true;
    this.start(s);
  },

  start(s) {
    const T = THREE;
    this.on = true;
    this.t = 0;
    this.far = 0;
    this.ground = 0;
    this.burst = 0;
    this.cd = 4;          // primeiros segundos: só se aproxima
    this.pcd = 0;
    this.said = {};
    // aparece atrás e acima da Andorinha, a 5 km
    const up = s.P.clone().normalize(), fwd = new T.Vector3(1, 0, 0).applyQuaternion(s.Q);
    fwd.addScaledVector(up, -fwd.dot(up)).normalize();
    this.P = s.P.clone().addScaledVector(fwd, -5000).addScaledVector(up, 600);
    this.f = fwd.clone();
    this.speed = 380;
    this.hp = 100;
    this.hitFlash = 0;
    this.bolts = [];
    this.boom = null;
    this.build();
    Story.sync('hunt_start');
  },

  build() {
    const T = THREE, g = new T.Group();
    const hull = new T.MeshStandardMaterial({ color: 0x3a3d44, metalness: 0.7, roughness: 0.4, emissive: 0x000000 });
    const dark = new T.MeshStandardMaterial({ color: 0x16181c, metalness: 0.5, roughness: 0.6 });
    const body = new T.Mesh(new T.CylinderGeometry(1.2, 2.4, 15, 6).rotateZ(-Math.PI / 2), hull);
    const nose = new T.Mesh(new T.ConeGeometry(1.2, 5, 6).rotateZ(-Math.PI / 2), hull);
    nose.position.x = 10;
    const wing = new T.Mesh(new T.BoxGeometry(6, 0.4, 16), dark);
    wing.position.x = -2;
    const fin = new T.Mesh(new T.BoxGeometry(4, 4, 0.4), dark);
    fin.position.set(-6, 2.2, 0);
    g.add(body, nose, wing, fin);
    for (const z of [-8, 8]) {
      const l = new T.Mesh(new T.SphereGeometry(0.35, 6, 4), new T.MeshBasicMaterial({ color: 0xff2a20 }));
      l.position.set(-2, 0, z);
      g.add(l);
    }
    const glow = R3.sprite(0xff8a3c, 14, 0.9);
    glow.position.x = -8.5;
    g.add(glow);
    g.frustumCulled = false;
    g.traverse(o => { o.frustumCulled = false; });
    Post.linearize(g);
    this.mesh = g;
    this.hullMat = hull;
    this.glow = glow;
    Surface.scene.add(g);
    // projéteis: um conjunto fixo reaproveitado
    const geo = new T.CylinderGeometry(0.22, 0.22, 16, 5).rotateZ(-Math.PI / 2);
    this.pool = [];
    for (let i = 0; i < 48; i++) {
      const m = new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0xffffff, blending: T.AdditiveBlending, transparent: true, depthWrite: false }));
      m.visible = false;
      m.frustumCulled = false;
      Surface.scene.add(m);
      this.pool.push(m);
    }
  },

  fire(P, dir, baseV, enemy) {
    const T = THREE;
    const spread = enemy ? 0.012 : 0.004;
    const d = dir.clone().add(new T.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread)).normalize();
    this.bolts.push({ P: P.clone().addScaledVector(d, enemy ? 14 : 12), V: d.multiplyScalar(enemy ? 950 : 1150).add(baseV), t: 0, enemy });
    Sfx.tone(enemy ? 180 : 620, 0.08, 'square', enemy ? 0.05 : 0.035, enemy ? 90 : 300);
  },

  say(key, text, bad = false) {
    if (this.said[key]) return;
    this.said[key] = true;
    UI.toast(text, bad ? 'bad' : 'info');
  },

  update(dt) {
    const s = G.surface;
    if (!this.on || !s || G.modal) return;
    this.t += dt;
    const T = THREE, sh = G.S.ship;
    // explosão em andamento: só anima e encerra
    if (this.boom) {
      this.boom.t += dt;
      this.P.addScaledVector(this.boomV, dt);
      this.boomV.addScaledVector(this.P.clone().normalize(), -9.8 * dt);
      if (this.boom.t > 3) this.finish('abatido');
      this.stepBolts(dt, s, sh);
      return;
    }
    const toP = s.P.clone().sub(this.P), dist = toP.length();
    // longe: vai para um ponto 320 m atrás da Andorinha; perto: mira nela, com antecipação
    const pv = s.V.length(), pdir = pv > 5 ? s.V.clone().divideScalar(pv) : new T.Vector3(1, 0, 0).applyQuaternion(s.Q);
    const lead = Math.min(1.2, dist / 900);
    const goal = dist > 650 ? s.P.clone().addScaledVector(s.V, lead).addScaledVector(pdir, -320) : s.P.clone().addScaledVector(s.V, lead * 0.8);
    const aim = goal.sub(this.P).normalize();
    const up = this.P.clone().normalize(), alt = this.P.length() - PR;
    if (alt < 650) aim.addScaledVector(up, (650 - alt) / 300).normalize();
    this.f.lerp(aim, Math.min(1, dt * (dist < 900 ? 2.2 : 1.3))).normalize();
    // casa a velocidade com a da Andorinha para ficar na cola, em vez de passar direto
    const want = clamp(pv + clamp((dist - 320) * 0.6, -140, 320), 90, 620);
    this.speed += clamp(want - this.speed, -90 * dt, 90 * dt);
    this.P.addScaledVector(this.f, this.speed * dt);

    // rajadas quando alinhado e perto
    this.cd -= dt;
    const aligned = this.f.dot(toP.clone().normalize()) > 0.965;
    if (aligned && dist < 1600 && this.cd <= 0) {
      this.fire(this.P, this.f, this.f.clone().multiplyScalar(this.speed), true);
      this.burst++;
      this.cd = this.burst % 5 === 0 ? 2.2 : 0.16;
      this.say('tiro', 'A escolta da Casa Dorn está atirando! Segure V (ou clique) para revidar.', true);
    }
    // canhão de proa da Andorinha
    this.pcd -= dt;
    if ((G.keys.has('KeyV') || this.mouseFire) && s.phase === 'flight' && this.pcd <= 0) {
      const fwd = new T.Vector3(1, 0, 0).applyQuaternion(s.Q);
      this.fire(s.P, fwd, s.V, false);
      this.pcd = 0.11;
    }
    this.stepBolts(dt, s, sh);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    this.hullMat.emissive.setRGB(this.hitFlash, this.hitFlash * 0.4, 0);

    // falas no rádio
    if (this.t > 25) this.say('t25', 'Rádio da Casa: "Pouse, piloto. Ninguém precisa sair ferido."');
    if (this.hp < 50) this.say('hp50', 'Rádio da Casa: "Você vai pagar esse casco, Andorinha!"');

    // desfechos
    if (this.hp <= 0) {
      this.boom = { t: 0 };
      this.boomV = this.f.clone().multiplyScalar(this.speed * 0.5);
      this.glow.material.color.set(0xffd080);
      this.glow.scale.setScalar(80);
      Sfx.explosion(true);
      G.flash = Math.max(G.flash, 0.3);
      return;
    }
    if (sh.hull < G.stats.hullMax * 0.15) return this.finish('advertencia');
    this.far = dist > 9000 ? this.far + dt : 0;
    if (this.far > 6) return this.finish('fuga');
    if (s.phase !== 'flight') {
      this.ground += dt;
      if (Surface.atBase && (s.phase === 'walk' || s.phase === 'descent')) return this.finish('refugio');
      if (this.ground > 15) return this.finish('fuga');
    } else this.ground = 0;
  },

  // distância do alvo ao trecho que o projétil andou neste quadro (sem isso ele atravessa o alvo)
  segDist(a, b, p) {
    const ab = b.clone().sub(a), t = clamp(p.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq()), 0, 1);
    return a.clone().addScaledVector(ab, t).distanceTo(p);
  },

  stepBolts(dt, s, sh) {
    for (const b of this.bolts) {
      const a = b.P.clone();
      b.P.addScaledVector(b.V, dt);
      b.t += dt;
      if (b.enemy) {
        if (s.phase === 'flight' && this.segDist(a, b.P, s.P) < 16) {
          b.t = 99;
          const dmg = 4.5;
          if (sh.shield > 0) sh.shield = Math.max(0, sh.shield - dmg * 1.4); else sh.hull = Math.max(1, sh.hull - dmg);
          G.flash = Math.max(G.flash, 0.22);
          s.shake = Math.max(s.shake || 0, 0.8);
          sh.shield > 0 ? Sfx.shieldHit() : Sfx.hit();
        }
      } else if (!this.boom && this.segDist(a, b.P, this.P) < 22) {
        b.t = 99;
        this.hp -= 7;
        this.hitFlash = 1;
        Sfx.hit();
      }
    }
    this.bolts = this.bolts.filter(b => b.t < 2.4);
  },

  finish(result) {
    if (!this.on) return;
    this.on = false;
    this.done = true;
    Story.sync('hunt', { result });
    this.dispose();
  },

  // Chamado ao sair do planeta ou trocar de cena: quem sai do céu de Tarsa escapou
  abort() {
    if (this.on) this.finish('fuga');
    this.dispose();
    this.tried = false;
  },

  dispose() {
    if (this.mesh) { this.mesh.parent?.remove(this.mesh); this.mesh = null; }
    for (const m of this.pool || []) m.parent?.remove(m);
    this.pool = [];
    this.bolts = [];
  },

  // Desenho: nave e projéteis no referencial da tela
  render() {
    if (!this.mesh) return;
    const T = THREE, m4 = this.m4 || (this.m4 = new T.Matrix4());
    const x = this.vx || (this.vx = new T.Vector3()), y = this.vy || (this.vy = new T.Vector3()), z = this.vz || (this.vz = new T.Vector3());
    Globe.toDisplay(this.P, this.mesh.position);
    Globe.dirToDisplay(this.f, x);
    Globe.dirToDisplay(this.P.clone().normalize(), y);
    y.addScaledVector(x, -y.dot(x)).normalize();
    z.crossVectors(x, y);
    this.mesh.quaternion.setFromRotationMatrix(m4.makeBasis(x, y, z));
    if (this.boom) this.glow.material.opacity = Math.max(0, 1 - this.boom.t / 2);
    this.pool.forEach((m, i) => {
      const b = this.bolts[i];
      m.visible = !!b;
      if (!b) return;
      Globe.toDisplay(b.P, m.position);
      Globe.dirToDisplay(b.V.clone().normalize(), x);
      m.quaternion.setFromUnitVectors(this.ux || (this.ux = new T.Vector3(1, 0, 0)), x);
      m.material.color.set(b.enemy ? 0xff5a2a : 0x7fe8ff);
    });
  },

  // Marcador no HUD: onde está o caçador e quanto casco ele ainda tem
  drawHud(x, W, H, dpr, cam) {
    if (!this.on || !this.mesh || this.boom) return;
    const p = this.mesh.position.clone().project(cam);
    const behind = p.z > 1;
    let sx = (p.x + 1) / 2 * W, sy = (1 - p.y) / 2 * H;
    const d = G.surface.P.distanceTo(this.P);
    const pad = 50 * dpr, inside = !behind && sx > pad && sx < W - pad && sy > pad && sy < H - pad;
    const col = 'rgba(255,90,60,0.95)';
    x.save();
    x.fillStyle = col; x.strokeStyle = col; x.lineWidth = 2 * dpr;
    x.font = `600 ${11 * dpr}px "IBM Plex Mono", monospace`;
    x.textAlign = 'center';
    if (inside) {
      const r = 14 * dpr;
      x.strokeRect(sx - r, sy - r, r * 2, r * 2);
      x.fillText(`CASA DORN · ${d > 1000 ? `${fmtNum(d / 1000, 1)} KM` : `${fmtInt(d)} M`}`, sx, sy + r + 14 * dpr);
      x.fillStyle = 'rgba(40,10,10,0.7)';
      x.fillRect(sx - r, sy - r - 9 * dpr, r * 2, 4 * dpr);
      x.fillStyle = col;
      x.fillRect(sx - r, sy - r - 9 * dpr, r * 2 * Math.max(0, this.hp / 100), 4 * dpr);
    } else {
      let dx = sx - W / 2, dy = sy - H / 2;
      if (behind) { dx = -dx; dy = -dy; }
      const a = Math.atan2(dy, dx), k = Math.min((W / 2 - pad) / Math.abs(Math.cos(a) || 1e-6), (H / 2 - pad) / Math.abs(Math.sin(a) || 1e-6));
      x.translate(W / 2 + Math.cos(a) * k, H / 2 + Math.sin(a) * k);
      x.rotate(a);
      x.beginPath(); x.moveTo(14 * dpr, 0); x.lineTo(-6 * dpr, -9 * dpr); x.lineTo(-2 * dpr, 0); x.lineTo(-6 * dpr, 9 * dpr); x.closePath(); x.fill();
    }
    x.restore();
  },
};
