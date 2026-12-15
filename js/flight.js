'use strict';
// Voo 3D com 6 graus de liberdade: gravidade, sustentação, arrasto, aquecimento de reentrada,
// propulsores principais e VTOL, assistente de voo (estabiliza, nivela e paira) e câmera de perseguição.
// Eixos da nave: +X frente, +Y cima, +Z direita.

const FL = {
  ACC: 26,          // empuxo principal (m/s²)
  BOOST: 62,        // pós-combustor
  RETRO: 18,
  VTOL: 7,          // empuxo vertical extra do jogador (além do que o assistente usa para pairar)
  ROLL: 2.4, PITCH: 1.25, YAW: 0.85, // taxas máximas (rad/s)
  ANG_ACC: 4.2,
  KD0: 0.0007, KD_BROAD: 0.0034, KL: 0.00105, KSIDE: 0.0045,
  // fluxo de calor ~ sqrt(rho) v³: com o ar alto do planeta grande, o plasma começa perto de 1,2 km/s
  // (velocidade de órbita ~1,5 km/s) e satura acima de ~2,5 km/s
  HEAT0: 1.5e8, HEAT1: 6e8,
  CLEAR: 2.6,       // altura do centro da nave acima do solo quando pousada
};

const PLASMA_FRAG = GLSL_NOISE + `
uniform float heat; uniform float time;
varying vec3 vN; varying vec3 vP; varying vec3 vL;
void main() {
  vec3 V = normalize(cameraPosition - vP);
  float fres = pow(1.0 - abs(dot(normalize(vN), V)), 1.6);
  float front = smoothstep(-0.35, 0.9, vL.x);
  float streak = vnoise(vec3(vL.x * 3.0 - time * 9.0, vL.y * 7.0, vL.z * 7.0));
  float a = heat * (front * 0.9 + 0.25) * (0.45 + fres) * (0.6 + 0.7 * streak);
  vec3 c = mix(vec3(1.0, 0.42, 0.12), vec3(1.0, 0.35, 0.75), smoothstep(0.55, 1.0, heat));
  c = mix(c, vec3(1.0, 0.85, 0.6), front * front * 0.6);
  gl_FragColor = vec4(c * a * 9.0, 0.0);
}`;

const WAKE_FRAG = GLSL_NOISE + `
uniform float heat; uniform float time;
varying vec2 vUv;
void main() {
  float along = vUv.y;
  float n = vnoise(vec3(vUv.x * 12.0, along * 6.0 - time * 14.0, 0.0));
  float edge = sin(vUv.x * 3.14159);
  float a = heat * pow(along, 1.6) * edge * (0.5 + n);
  vec3 c = mix(vec3(1.0, 0.3, 0.1), vec3(1.0, 0.75, 0.45), along);
  gl_FragColor = vec4(c * a * 6.0, 0.0);
}`;

const PLUME_FRAG = `
uniform float power; uniform vec3 col; uniform float time;
varying vec2 vUv;
void main() {
  float t = vUv.y;
  float core = pow(t, 3.0);
  float flick = 0.85 + 0.15 * sin(time * 60.0 + vUv.x * 30.0);
  float edge = pow(sin(vUv.x * 3.14159), 0.7);
  float a = power * core * edge * flick;
  gl_FragColor = vec4(mix(col, vec3(1.0), core * 0.6) * a * 4.0, 0.0);
}`;

const Flight = {
  active: false,
  assist: true,
  mouse: { x: 0, y: 0, moved: 0 },
  view: 'chase',

  bind(canvas) {
    this.canvas = canvas;
    canvas.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || !this.active || G.modal) return;
      if (document.pointerLockElement !== canvas) {
        try { canvas.requestPointerLock(); } catch { /* navegador sem trava de ponteiro */ }
      }
    });
    document.addEventListener('mousemove', e => {
      if (document.pointerLockElement !== canvas || !this.active) return;
      const k = 0.0032;
      this.mouse.x = clamp(this.mouse.x + e.movementX * k, -1, 1);
      this.mouse.y = clamp(this.mouse.y + e.movementY * k, -1, 1);
      const l = Math.hypot(this.mouse.x, this.mouse.y);
      if (l > 1) { this.mouse.x /= l; this.mouse.y /= l; }
      this.mouse.moved = 0.12;
    });
  },

  releaseMouse() {
    if (document.pointerLockElement) document.exitPointerLock?.();
    this.mouse.x = this.mouse.y = 0;
  },

  toggleAssist() {
    if (!this.active) return;
    this.assist = !this.assist;
    UI.toast(this.assist ? 'Assistente de voo ligado: estabiliza, nivela e paira.' : 'Assistente de voo desligado: física pura.', 'info');
  },

  // ---- Estado inicial ----
  initState(s) {
    const T = THREE;
    s.P = s.P || new T.Vector3();
    s.V = s.V || new T.Vector3();
    s.Q = s.Q || new T.Quaternion();
    s.W = s.W || new T.Vector3();
    s.heat = 0; s.gload = 1; s.hover = false; s.throttle = 0; s.boosting = false; s.vtol = 0;
    s.camOff = null; s.lookYaw = 0; s.lookPitch = 0; s.lastAlt = null; s.inCloud = 0;
    this.v1 = new T.Vector3(); this.v2 = new T.Vector3(); this.v3 = new T.Vector3(); this.v4 = new T.Vector3();
    this.q1 = new T.Quaternion(); this.m1 = new T.Matrix4();
    this.up = new T.Vector3(); this.f = new T.Vector3(); this.u = new T.Vector3(); this.r = new T.Vector3();
  },

  // Chegada do espaço: acima da atmosfera, numa trajetória de entrada.
  arrive(s, arr) {
    this.initState(s);
    const dir = arr.dirPF.clone().normalize();
    if (arr.state) {
      // Chegada direta do espaço 3D: mesmo estado, sem cortes
      s.P.copy(arr.state.P);
      s.V.copy(arr.state.V);
      s.Q.copy(arr.state.Q);
      s.W.set(0, 0, 0);
      Globe.setAnchor(dir);
      this.active = true;
      return;
    }
    s.P.copy(dir).multiplyScalar(PR + ARRIVE_ALT);
    let tan = arr.tanPF.clone();
    tan.addScaledVector(dir, -tan.dot(dir));
    if (tan.lengthSq() < 1e-6) tan.set(0, 1, 0).cross(dir);
    tan.normalize();
    s.V.copy(tan).multiplyScalar(540).addScaledVector(dir, -470);
    this.orient(s.Q, this.v1.copy(s.V).normalize(), dir);
    s.W.set(0, 0, 0);
    Globe.setAnchor(dir);
    this.active = true;
  },

  // Decolagem do solo: a nave sai do pouso já no voo livre.
  fromGround(s) {
    this.initState(s);
    const n = Globe.unproj(s.shipX, s.shipY, this.v1);
    s.P.copy(n).multiplyScalar(PR + s.shipZ + FL.CLEAR);
    Globe.frameAt(s.shipX, s.shipY);
    const fD = this.v2.set(Math.cos(s.shipA), 0, Math.sin(s.shipA));
    const fPF = Globe.dirToPF(fD, this.v3);
    this.orient(s.Q, fPF, n);
    s.V.copy(n).multiplyScalar(6);
    s.W.set(0, 0, 0);
    this.active = true;
  },

  orient(q, fwd, upHint) {
    const f = this.v4.copy(fwd).normalize();
    const r = new THREE.Vector3().crossVectors(f, upHint).normalize();
    const u = new THREE.Vector3().crossVectors(r, f).normalize();
    this.m1.makeBasis(f, u, r);
    q.setFromRotationMatrix(this.m1);
  },

  axes(s) {
    this.f.set(1, 0, 0).applyQuaternion(s.Q);
    this.u.set(0, 1, 0).applyQuaternion(s.Q);
    this.r.set(0, 0, 1).applyQuaternion(s.Q);
  },

  alt(s) { return s.P.length() - PR; },

  groundH(s) {
    if (!Globe.locked) return Surface.spec.liquid ? Math.max(0, Surface.level) : 0;
    const [x, y] = Globe.proj(this.v1.copy(s.P).normalize());
    const g = Surface.groundAt(x, y);
    return Surface.spec.liquid ? Math.max(g, Surface.level) : g;
  },

  density(alt) {
    const A = Globe.atmo;
    return A.density ? A.density * Math.exp(-Math.max(alt, 0) / A.HR) : 0;
  },

  // ---- Comandos ----
  readInput(dt) {
    const K = G.keys, inp = G.input, ax = inp.axes || { lx: 0, ly: 0, rx: 0, ry: 0 };
    if (this.mouse.moved > 0) this.mouse.moved -= dt;
    else { const k = Math.exp(-dt * 2.2); this.mouse.x *= k; this.mouse.y *= k; }
    const key = c => (K.has(c) ? 1 : 0);
    const dz = v => (Math.abs(v) < 0.08 ? 0 : v);
    const pitch = clamp(key('ArrowUp') - key('ArrowDown') - this.mouse.y - dz(ax.ly), -1, 1);
    const yaw = clamp(key('ArrowRight') - key('ArrowLeft') + this.mouse.x + dz(ax.rx) * 0.9, -1, 1);
    const roll = clamp(key('KeyD') - key('KeyA') + dz(ax.lx), -1, 1);
    const touchBoost = inp.boost && !K.has('ShiftLeft') && !K.has('ShiftRight');
    const thrust = K.has('KeyW') || !!Remote.btn.thrust || touchBoost;
    const brake = K.has('KeyS') || (inp.brake && !K.has('ArrowDown'));
    return {
      pitch, yaw, roll, thrust, brake, boost: inp.boost && thrust,
      up: inp.laser, down: inp.down || inp.scan,
      rolling: Math.abs(roll) > 0.05, steering: Math.abs(pitch) > 0.05 || Math.abs(yaw) > 0.05,
    };
  },

  // ---- Física ----
  update(dt) {
    const s = G.surface;
    const c = this.readInput(dt);
    if (s.catT !== undefined) s.catT += dt;
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    let crash = null;
    for (let i = 0; i < steps && !crash; i++) crash = this.step(s, c, h);
    if (crash) this.onImpact(s, crash);

    const alt = this.alt(s);
    // Âncora da superfície detalhada
    if (!Globe.locked && alt < LOCK_ALT) {
      // Perto do cabo de um elevador espacial, a região de pouso é a base da civilização
      const n = this.v1.copy(s.P).normalize();
      const nT = Surface.elevNT;
      Surface.atBase = !!(nT && Math.acos(clamp(n.dot(nT), -1, 1)) * PR < 60000);
      Globe.setAnchor(Surface.atBase ? nT : n);
      Globe.locked = true;
      Surface.onLock();
    } else if (Globe.locked && alt > UNLOCK_ALT) {
      Globe.locked = false;
    }
    if (!Globe.locked) Globe.setAnchor(this.v1.copy(s.P).normalize());
    const [qx, qy] = Globe.locked ? Globe.proj(this.v1.copy(s.P).normalize()) : [0, 0];
    Globe.frameAt(qx, qy);
    // Compatibilidade com o resto da superfície (marcadores, terreno, câmera de solo)
    s.shipX = qx; s.shipY = qy; s.shipZ = alt - FL.CLEAR;
    this.axes(s);
    const fD = Globe.dirToDisplay(this.f, this.v2);
    s.shipA = Math.atan2(fD.z, fD.x);
    const up = this.v3.copy(s.P).normalize();
    s.vs = s.V.dot(up);
    s.hs = Math.sqrt(Math.max(0, s.V.lengthSq() - s.vs * s.vs));
    s.shipSpeed = s.V.length();
    s.agl = alt - this.groundH(s) - FL.CLEAR;
    s.gearOut = s.agl < 60 && s.shipSpeed < 50;

    // Atravessar nuvens
    const cAlt = GLOBE_CLOUD;
    if (s.lastAlt !== null && Globe.cloudMat && (s.lastAlt - cAlt) * (alt - cAlt) < 0) {
      const cov = Globe.cloudAt(s.P);
      if (cov > 0.2) { s.cloudWipe = Math.min(1, cov * 1.2); Sfx.noise(0.8, 0.22 * cov, 1100); }
    }
    s.inCloud = Globe.cloudMat ? Globe.cloudAt(s.P) * (1 - smooth(clamp(Math.abs(alt - cAlt) / 260, 0, 1))) : 0;
    s.lastAlt = alt;

    // Som
    const thr = s.throttle;
    Sfx.setEngine(clamp(0.25 + thr * 0.75 + s.vtol * 0.3, 0, 1), s.boosting);
    Sfx.setWind(clamp(this.density(alt) * (s.shipSpeed / 220) * 0.9 + s.heat * 0.8, 0, 1));
    s.shake = Math.max(s.shake, s.heat * 5 + Math.max(0, s.gload - 2.5) * 0.8 + this.density(alt) * clamp((s.shipSpeed - 180) / 250, 0, 1) * 2);
    if (s.heat > 0.05 && !G.hints.has('reentry')) {
      G.hints.add('reentry');
      UI.toast('Reentrada! Erguer o nariz expõe a barriga e freia mais, mas esquenta. Cuidado com o calor do casco.', 'info');
    }

    if (alt > EXIT_ALT && s.vs > 0) Surface.exitToSpace();
  },

  step(s, c, dt) {
    const st = G.stats, sh = G.S.ship;
    this.axes(s);
    const r = s.P.length();
    const up = this.up.copy(s.P).divideScalar(r);
    const alt = r - PR;
    const g0 = 9.81 * (s.d.g || 1);
    const rho = this.density(alt);
    const acc = this.v1.set(0, 0, 0);
    acc.addScaledVector(up, -g0 * (PR / r) * (PR / r));

    // Aerodinâmica
    const V = s.V, spd = V.length();
    let heatQ = 0;
    const tq = this.v4.set(0, 0, 0); // torque aerodinâmico no corpo
    if (rho > 1e-7 && spd > 0.5) {
      const vh = this.v2.copy(V).divideScalar(spd);
      const ca = vh.dot(this.f);
      const broad = 1 - ca * ca;
      const q = rho * spd * spd;
      acc.addScaledVector(vh, -(FL.KD0 + FL.KD_BROAD * broad + (s.gearOut ? 0.0008 : 0)) * q);
      const vf = V.dot(this.f), vu = V.dot(this.u), vr = V.dot(this.r);
      const aoa = Math.atan2(-vu, Math.max(vf, 1e-3));
      // em regime hipersônico a asa quase não sustenta: o arrasto domina (sem 'quicar' na atmosfera)
      const cl = clamp(2.6 * Math.sin(2 * aoa), -1.6, 1.6) * (vf > 0 ? 1 : 0.25) * (Math.abs(aoa) > 0.6 ? 0.5 : 1) / (1 + (spd / 260) ** 2);
      const ld = this.v3.copy(this.u).addScaledVector(vh, -this.u.dot(vh));
      if (ld.lengthSq() > 1e-8) acc.addScaledVector(ld.normalize(), FL.KL * q * cl);
      acc.addScaledVector(this.r, -FL.KSIDE * rho * spd * vr);
      // Estabilidade: o nariz tende a seguir o vento relativo (e o ar amortece giros)
      const stab = Math.min(q * 0.000035, 3.5);
      tq.set(0, Math.atan2(vr, Math.max(vf, 1e-3)) * -stab * 0.6, aoa * -stab * 0.25);
      s.W.multiplyScalar(Math.exp(-Math.min(rho * spd * 0.0035, 6) * dt));
      heatQ = Math.sqrt(rho) * spd * spd * spd * (0.75 + broad * 0.5);
    }

    // Propulsão
    const fuel = sh.fuel;
    const eff = fuel > 0 ? 1 : 0.4; // reserva de emergência
    s.throttle = c.thrust ? 1 : 0;
    s.boosting = c.boost && fuel > 0;
    if (c.thrust) {
      acc.addScaledVector(this.f, (s.boosting ? FL.BOOST : FL.ACC) * eff * (st.accel ? st.accel / 255 : 1));
      sh.fuel = Math.max(0, sh.fuel - (s.boosting ? 0.9 : 0.12) * dt);
    }
    if (c.brake) {
      if (rho < 0.02 && spd > 1) acc.addScaledVector(V, -FL.RETRO * eff / spd);
      else acc.addScaledVector(this.f, -FL.RETRO * 0.75 * eff);
      sh.fuel = Math.max(0, sh.fuel - 0.08 * dt);
    }
    // VTOL + assistente de pairar: em baixa velocidade a nave se sustenta como um VTOL
    s.vtol = 0;
    s.hover = false;
    const hoverK = this.assist && !c.thrust && rho > 0.02 ? 1 - smooth(clamp((spd - 30) / 40, 0, 1)) : 0;
    if (hoverK > 0) {
      const vUp = V.dot(up);
      const want = (c.up ? 9 : 0) - (c.down ? 9 : 0);
      const a = this.v3.copy(up).multiplyScalar(g0 * (PR / r) * (PR / r) + (want - vUp) * 1.6);
      const hor = this.v2.copy(V).addScaledVector(up, -vUp);
      a.addScaledVector(hor, -(c.brake ? 1.6 : 0.55));
      const lim = g0 * 1.9 + 8;
      if (a.length() > lim) a.setLength(lim);
      acc.addScaledVector(a, hoverK * eff);
      s.vtol = hoverK * clamp(a.length() / (g0 * 1.2), 0, 1.4);
      s.hover = hoverK > 0.6;
      sh.fuel = Math.max(0, sh.fuel - 0.03 * hoverK * dt);
    } else if (c.up || c.down) {
      acc.addScaledVector(this.u, ((c.up ? 1 : 0) - (c.down ? 1 : 0)) * (FL.VTOL + g0 * 0.6) * eff);
      s.vtol = c.up ? 0.8 : 0.3;
    }

    // Rotação com assistente (comando de taxa) ou física pura
    const cmd = this.v2.set(c.roll * FL.ROLL, -c.yaw * FL.YAW, c.pitch * FL.PITCH);
    if (this.assist && rho > 0.02 && !c.rolling) {
      // Nivela as asas sozinho quando você solta a rolagem
      const level = 1 - Math.abs(this.f.dot(up));
      cmd.x += clamp(this.r.dot(up) * 2.6, -1.5, 1.5) * level;
      // Curva coordenada: inclinar puxa o nariz para o lado da curva
      cmd.y += -this.r.dot(up) * 0.35 * level;
    }
    // Anticolisão automática (Auto-GCAS): a poucos segundos do impacto, nivela as asas e levanta o nariz
    s.gcas = false;
    if (this.assist && !c.steering && rho > 0.01 && s.agl !== undefined) {
      const vsN = V.dot(up);
      if (vsN < -12 && s.agl < 1500 && s.agl / -vsN < 4.5) {
        s.gcas = true;
        cmd.z += 1.3 * (this.u.dot(up) > 0 ? 1 : -0.3);
        cmd.x += clamp(this.r.dot(up) * 3, -2, 2);
      }
    }
    if (this.assist || c.rolling || c.steering) {
      const k = this.assist ? 1 : 0;
      for (const ax of ['x', 'y', 'z']) {
        const want = this.assist || Math.abs(cmd[ax]) > 0.01 ? cmd[ax] : s.W[ax];
        const err = (want - s.W[ax]) * (k ? 6 : 3);
        s.W[ax] += clamp(err, -FL.ANG_ACC, FL.ANG_ACC) * dt;
      }
    }
    s.W.addScaledVector(tq, dt);
    const wl = s.W.length();
    if (wl > 1e-6) {
      this.q1.setFromAxisAngle(this.v3.copy(s.W).divideScalar(wl), wl * dt);
      s.Q.multiply(this.q1).normalize();
    }

    // Integração
    V.addScaledVector(acc, dt);
    s.P.addScaledVector(V, dt);
    const aNonGrav = this.v3.copy(acc).addScaledVector(up, g0 * (PR / r) * (PR / r)).length();
    s.gload = lerp(s.gload, aNonGrav / 9.81, 1 - Math.exp(-dt * 4));

    // Calor de reentrada
    const plasma = smooth(clamp((heatQ - FL.HEAT0) / (FL.HEAT1 - FL.HEAT0), 0, 1));
    s.heat = lerp(s.heat, plasma, 1 - Math.exp(-dt * 3));
    // o escudo da catapulta protege o casco nos primeiros segundos após o lançamento
    const shielded = s.catT !== undefined && s.catT < 30;
    if (!shielded) sh.heat = clamp(sh.heat + (plasma * plasma * 14 - (st.cooling || 9.5) * 0.6) * dt, 0, 120);
    if (sh.heat > 100) hurt((sh.heat - 100) * 0.35 * dt + 4 * dt, 'O casco derreteu na reentrada.');

    // Solo
    const gh = this.groundH(s);
    const altNew = s.P.length() - PR;
    if (altNew < gh + FL.CLEAR) {
      const upN = this.v2.copy(s.P).normalize();
      const vn = V.dot(upN);
      s.P.copy(upN).multiplyScalar(PR + gh + FL.CLEAR);
      if (vn < 0) {
        const hv = Math.sqrt(Math.max(0, V.lengthSq() - vn * vn));
        V.addScaledVector(upN, -vn * 1.25);
        V.multiplyScalar(0.55);
        return { vn: -vn, hv, level: this.u.dot(upN) };
      }
    }
    return null;
  },

  onImpact(s, hit) {
    const soft = hit.vn < 7 && hit.hv < 14 && hit.level > 0.85;
    if (soft) {
      // Pouso manual
      const why = Globe.locked ? Surface.landSpot(s.shipX, s.shipY) : 'liquid';
      if (!why) {
        s.shipSpeed = 0;
        s.shipZ = Surface.groundAt(s.shipX, s.shipY);
        this.active = false;
        this.releaseMouse();
        Surface.touchdown();
        return;
      }
    }
    if (hit.vn > 6 || hit.hv > 40) {
      const dmg = Math.max(0, hit.vn - 6) * 2.4 + Math.max(0, hit.hv - 40) * 0.25;
      G.flash = Math.min(0.6, 0.15 + dmg * 0.01);
      s.shake = Math.max(s.shake, 6 + dmg * 0.4);
      Sfx.bump();
      Surface.dustBurst?.();
      hurt(dmg, 'A Andorinha se espatifou contra o solo.');
    }
  },

  hudForPad() {
    const s = G.surface;
    if (!s || !s.P) return {};
    const alt = this.alt(s);
    return { alt: Math.max(0, alt), altTxt: alt > 9999 ? `${(alt / 1000).toFixed(1)} km` : `${Math.round(alt)} m`, assist: this.assist };
  },

  // ---- Modelo 3D da Andorinha Mk II ----
  buildShip() {
    const T = THREE;
    const root = new T.Group();
    // Textura de painéis do casco
    const c = makeCanvas(1024, 512), x = c.getContext('2d');
    x.fillStyle = '#c9d2e0'; x.fillRect(0, 0, 1024, 512);
    const rng = makeRng(4242);
    for (let i = 0; i < 260; i++) {
      const w = rng.range(30, 160), h = rng.range(20, 90), px = rng.range(0, 1024), py = rng.range(0, 512);
      const v = rng.range(-14, 14);
      x.fillStyle = `rgb(${201 + v},${210 + v},${224 + v})`;
      x.fillRect(px, py, w, h);
      x.strokeStyle = 'rgba(40,50,70,0.55)'; x.lineWidth = 1.5; x.strokeRect(px, py, w, h);
    }
    x.fillStyle = '#ffb547'; x.fillRect(0, 226, 1024, 22);
    x.fillStyle = '#1a2236'; x.fillRect(0, 252, 1024, 8);
    x.fillStyle = '#20283c'; x.font = 'bold 54px Oxanium, sans-serif'; x.fillText('ANDORINHA · EXP. COLIBRI', 260, 300);
    for (let i = 0; i < 90; i++) { x.fillStyle = 'rgba(30,36,52,0.6)'; x.beginPath(); x.arc(rng.range(0, 1024), rng.range(0, 512), 2.2, 0, TAU); x.fill(); }
    const hullTex = new T.CanvasTexture(c);
    hullTex.wrapS = hullTex.wrapT = T.RepeatWrapping;
    hullTex.anisotropy = 8;
    const hull = new T.MeshStandardMaterial({ color: 0xffffff, map: hullTex, bumpMap: hullTex, bumpScale: 0.02, metalness: 0.55, roughness: 0.38 });
    const dark = new T.MeshStandardMaterial({ color: 0x1b2232, metalness: 0.7, roughness: 0.42 });
    const amber = new T.MeshStandardMaterial({ color: 0xffb547, metalness: 0.4, roughness: 0.35, emissive: 0xff9a20, emissiveIntensity: 0.25 });
    const glass = new T.MeshStandardMaterial({ color: 0x0e2a3c, metalness: 0.95, roughness: 0.04, emissive: 0x0a3a52, emissiveIntensity: 0.35 });
    const glowB = new T.MeshBasicMaterial({ color: 0x9fe9ff });

    // Fuselagem (torno): nariz em +X
    const prof = [[0, 9.6], [0.35, 9.2], [0.9, 8.2], [1.45, 6.4], [1.85, 4.2], [2.0, 1.5], [1.95, -1.5], [1.8, -4.5], [1.55, -6.6], [1.2, -7.8], [0.9, -8.2]];
    const fus = new T.LatheGeometry(prof.map(([rr, yy]) => new T.Vector2(rr, yy)), 40);
    fus.rotateZ(-Math.PI / 2);
    fus.scale(1, 0.66, 1.08);
    const fm = new T.Mesh(fus, hull);
    fm.castShadow = fm.receiveShadow = true;
    root.add(fm);
    // Dorso blindado
    const spine = new T.Mesh(new T.BoxGeometry(9, 0.7, 1.6), dark);
    spine.position.set(-2.5, 1.25, 0);
    root.add(spine);

    // Asas em delta com enflechamento
    const ws = new T.Shape();
    ws.moveTo(3.2, 0); ws.lineTo(-4.6, 9.4); ws.lineTo(-6.9, 9.6); ws.lineTo(-7.2, 0); ws.lineTo(-6.9, -9.6); ws.lineTo(-4.6, -9.4); ws.closePath();
    const wg = new T.ExtrudeGeometry(ws, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.14, bevelSegments: 2 });
    wg.rotateX(Math.PI / 2);
    wg.translate(0, -0.15, 0);
    const wing = new T.Mesh(wg, hull);
    wing.castShadow = wing.receiveShadow = true;
    root.add(wing);
    // Bordas de ataque âmbar
    for (const sg of [-1, 1]) {
      const edge = new T.Mesh(new T.BoxGeometry(11.6, 0.12, 0.28), amber);
      edge.position.set(-0.7, 0.0, sg * 4.75);
      edge.rotation.y = -sg * (Math.PI - Math.atan2(9.4, 7.8));
      root.add(edge);
      // Winglets
      const wl = new T.Mesh(new T.BoxGeometry(2.6, 2.4, 0.18), hull);
      wl.position.set(-6.0, 1.0, sg * 9.5);
      wl.rotation.x = sg * 0.32;
      wl.castShadow = true;
      root.add(wl);
      // Naceles
      const nac = new T.Mesh(new T.CylinderGeometry(1.0, 1.15, 6.4, 24), dark);
      nac.rotation.z = Math.PI / 2;
      nac.position.set(-4.4, 0.35, sg * 2.9);
      nac.castShadow = true;
      root.add(nac);
      const ring = new T.Mesh(new T.TorusGeometry(1.08, 0.12, 10, 28), amber);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(-1.25, 0.35, sg * 2.9);
      root.add(ring);
      const noz = new T.Mesh(new T.CylinderGeometry(0.95, 0.75, 1.0, 24, 1, true), new T.MeshStandardMaterial({ color: 0x3a3f4c, metalness: 0.9, roughness: 0.3, side: T.DoubleSide }));
      noz.rotation.z = Math.PI / 2;
      noz.position.set(-8.0, 0.35, sg * 2.9);
      root.add(noz);
      const core = new T.Mesh(new T.CircleGeometry(0.62, 24), new T.MeshBasicMaterial({ color: 0x3f7f99 }));
      core.rotation.y = -Math.PI / 2;
      core.position.set(-7.75, 0.35, sg * 2.9);
      root.add(core);
      // Portas VTOL sob as asas
      const vt = new T.Mesh(new T.CircleGeometry(0.9, 24), glowB.clone());
      vt.rotation.x = Math.PI / 2;
      vt.position.set(-2.6, -0.36, sg * 5.2);
      root.add(vt);
      (root.userData.vtolDiscs ||= []).push(vt);
      // Luzes de navegação
      const nav = new T.Mesh(new T.SphereGeometry(0.16, 10, 8), new T.MeshBasicMaterial({ color: sg < 0 ? 0xff3d30 : 0x3dff8a }));
      nav.position.set(-6.9, 0.05, sg * 9.65);
      root.add(nav);
      (root.userData.navs ||= []).push(nav);
    }
    // Deriva dupla inclinada
    for (const sg of [-1, 1]) {
      const fin = new T.Mesh(new T.BoxGeometry(3.4, 2.6, 0.16), hull);
      fin.position.set(-6.4, 1.9, sg * 1.25);
      fin.rotation.set(sg * -0.3, 0, -0.35);
      fin.castShadow = true;
      root.add(fin);
    }
    // Cabine
    const can = new T.Mesh(new T.SphereGeometry(1, 32, 16, 0, TAU, 0, Math.PI / 2), glass);
    can.scale.set(3.1, 1.05, 1.25);
    can.position.set(4.3, 0.95, 0);
    root.add(can);
    const frame = new T.Mesh(new T.TorusGeometry(1.25, 0.07, 6, 24, Math.PI), dark);
    frame.position.set(4.3, 0.95, 0);
    frame.rotation.y = Math.PI / 2;
    root.add(frame);
    // Antena do scanner
    const dish = new T.Mesh(new T.CylinderGeometry(0.8, 0.25, 0.25, 16), amber);
    dish.position.set(-1.0, 1.85, 0);
    root.add(dish);
    root.userData.dish = dish;
    // Farol de pouso
    const spot = new T.SpotLight(0xfff2dd, 0, 420, 0.42, 0.5, 1.2);
    spot.position.set(7.5, -0.4, 0);
    spot.target.position.set(40, -12, 0);
    root.add(spot, spot.target);
    root.userData.spot = spot;
    const strobe = new T.Mesh(new T.SphereGeometry(0.2, 8, 6), new T.MeshBasicMaterial({ color: 0xffffff }));
    strobe.position.set(-7.6, 3.1, 0);
    root.add(strobe);
    root.userData.strobe = strobe;
    root.traverse(o => { if (o.isMesh) { o.castShadow = o.castShadow || false; } });

    // Efeitos (camada de efeitos próximos)
    const fx = new T.Group();
    const plumeGeo = new T.CylinderGeometry(0.85, 0.12, 1, 20, 1, true);
    plumeGeo.translate(0, -0.5, 0);
    plumeGeo.rotateZ(-Math.PI / 2); // aponta para -X
    const plumeMat = new T.ShaderMaterial({
      uniforms: { power: { value: 0 }, col: { value: new T.Vector3(0.45, 0.8, 1.0) }, time: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: PLUME_FRAG, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    });
    plumeMat.userData.lin = true;
    const plumes = [];
    for (const sg of [-1, 1]) {
      const pl = new T.Mesh(plumeGeo, plumeMat);
      pl.position.set(-8.3, 0.35, sg * 2.9);
      fx.add(pl);
      plumes.push(pl);
      const gl = R3.sprite(0x9fe9ff, 4, 0);
      gl.position.set(-8.4, 0.35, sg * 2.9);
      fx.add(gl);
      plumes.push(gl);
    }
    const vtolGlows = [];
    for (const sg of [-1, 1]) {
      const vg = R3.sprite(0x9fe9ff, 7, 0);
      vg.position.set(-2.6, -1.0, sg * 5.2);
      fx.add(vg);
      vtolGlows.push(vg);
    }
    const plasmaMat = new T.ShaderMaterial({
      uniforms: { heat: { value: 0 }, time: { value: 0 } },
      vertexShader: WORLD_VERT, fragmentShader: PLASMA_FRAG, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    });
    plasmaMat.userData.lin = true;
    const sheath = new T.Mesh(new T.SphereGeometry(1, 40, 24), plasmaMat);
    sheath.scale.set(13, 8, 13);
    const wakeGeo = new T.CylinderGeometry(9, 2, 70, 32, 1, true);
    wakeGeo.translate(0, -35, 0);
    wakeGeo.rotateZ(-Math.PI / 2);
    const wakeMat = new T.ShaderMaterial({
      uniforms: { heat: { value: 0 }, time: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: WAKE_FRAG, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    });
    wakeMat.userData.lin = true;
    const wake = new T.Mesh(wakeGeo, wakeMat);
    const plasmaG = new T.Group();
    const noseGlow = R3.sprite(0xff9a50, 34, 0);
    noseGlow.position.set(9, 0, 0);
    plasmaG.add(sheath, wake, noseGlow);
    plasmaG.userData.nose = noseGlow;
    plasmaG.visible = false;
    const plasmaLight = new T.PointLight(0xff8a3c, 0, 160, 1.5);
    Post.fxLayer(fx);
    Post.fxLayer(plasmaG);
    this.model = { root, fx, plumes, plumeMat, vtolGlows, plasmaG, plasmaMat, wakeMat, plasmaLight };
    return this.model;
  },

  // Posiciona a nave e a câmera no referencial de desenho (chamado em Surface.render).
  place(s, cam, dt, time) {
    const M = this.model;
    const shipD = Globe.toDisplay(s.P, this.v1);
    const g = Surface.ship;
    g.position.copy(shipD).addScaledVector(this.v2.set(0, 1, 0), 0);
    g.quaternion.copy(Globe.qM).multiply(s.Q);
    Surface.shipBody.rotation.set(0, 0, 0);
    Surface.shipBody.position.set(0, 0, 0);

    // Efeitos
    const pw = s.throttle * (s.boosting ? 1.7 : 1) + (s.throttle ? 0 : 0.08);
    M.plumeMat.uniforms.power.value = lerp(M.plumeMat.uniforms.power.value, pw, 1 - Math.exp(-dt * 12));
    M.plumeMat.uniforms.time.value = time;
    M.plumeMat.uniforms.col.value.set(s.boosting ? 0.5 : 0.45, s.boosting ? 0.65 : 0.8, 1.0);
    for (let i = 0; i < M.plumes.length; i += 2) {
      M.plumes[i].scale.set((s.boosting ? 16 : 9) * (0.3 + M.plumeMat.uniforms.power.value), 1, 1);
      M.plumes[i + 1].material.opacity = clamp(M.plumeMat.uniforms.power.value * 0.9, 0, 1);
    }
    for (const vg of M.vtolGlows) vg.material.opacity = clamp(s.vtol * 0.8, 0, 0.9) * (0.85 + Math.random() * 0.15);
    for (const d of M.root.userData.vtolDiscs || []) d.material.color.setRGB(0.4 + s.vtol, 0.7 + s.vtol * 0.5, 1);
    M.fx.position.copy(g.position);
    M.fx.quaternion.copy(g.quaternion);

    const heat = s.heat;
    M.plasmaG.visible = heat > 0.01;
    if (M.plasmaG.visible) {
      const vD = Globe.dirToDisplay(this.v3.copy(s.V).normalize(), this.v3);
      M.plasmaG.position.copy(g.position).addScaledVector(vD, 3);
      // eixo +X do plasma = direção do movimento
      const a = this.v4.set(1, 0, 0);
      M.plasmaG.quaternion.setFromUnitVectors(a, vD);
      M.plasmaMat.uniforms.heat.value = heat;
      M.plasmaG.userData.nose.material.opacity = clamp(heat * 1.2, 0, 1) * (0.8 + Math.random() * 0.2);
      M.plasmaMat.uniforms.time.value = time;
      M.wakeMat.uniforms.heat.value = heat;
      M.wakeMat.uniforms.time.value = time;
      if (Math.random() < heat * 0.9) {
        const back = this.v2.copy(vD).multiplyScalar(-1);
        Surface.spawnSpk(g.position.x + (Math.random() - 0.5) * 8, g.position.y + (Math.random() - 0.5) * 4, g.position.z + (Math.random() - 0.5) * 8,
          back.x * 120 + (Math.random() - 0.5) * 30, back.y * 120 + (Math.random() - 0.5) * 30, back.z * 120 + (Math.random() - 0.5) * 30,
          0.5, 3, 1, 0.55, 0.2);
      }
    }
    M.plasmaLight.position.copy(g.position);
    M.plasmaLight.intensity = heat * 6;

    const ud = M.root.userData;
    if (ud.dish) ud.dish.rotation.y += dt * (G.scanning ? 7 : 0.8);
    const blink = Math.sin(time * 5) > 0;
    for (const n of ud.navs || []) n.visible = blink;
    if (ud.strobe) ud.strobe.visible = (time % 1.2) < 0.06;

    // Câmera
    this.axes(s);
    const up = this.up.copy(s.P).normalize();
    const look = Remote.pads ? (G.input.axes?.ry || 0) : 0;
    s.lookPitch = lerp(s.lookPitch, look * 0.8, 1 - Math.exp(-dt * 4));
    if (this.view === 'cockpit' || Surface.view === 'first') {
      const p = this.v2.copy(s.P).addScaledVector(this.f, 5.4).addScaledVector(this.u, 1.35);
      Globe.toDisplay(p, cam.position);
      const t = this.v3.copy(s.P).addScaledVector(this.f, 200).addScaledVector(this.u, 1.35 - s.lookPitch * 120);
      cam.up.copy(Globe.dirToDisplay(this.u, this.v4));
      cam.lookAt(Globe.toDisplay(t, this.v3));
      Surface.ship.visible = false;
    } else {
      Surface.ship.visible = true;
      const D = 24 / clamp(G.cam.targetZoom, 0.45, 1.6) * 0.75, H = 6.5;
      const want = this.v2.copy(this.f).multiplyScalar(-D).addScaledVector(this.u, Math.max(H, D * 0.34)).addScaledVector(up, 1.5 - s.lookPitch * 10);
      if (!s.camOff) s.camOff = want.clone();
      s.camOff.lerp(want, 1 - Math.exp(-dt * 6));
      const cp = this.v3.copy(s.P).add(s.camOff);
      // não deixa a câmera entrar no chão
      const ch = cp.length() - PR;
      const gh = this.groundH(s) + 1.5;
      if (ch < gh) cp.setLength(PR + gh);
      Globe.toDisplay(cp, cam.position);
      const tgt = this.v4.copy(s.P).addScaledVector(this.f, 160).addScaledVector(this.u, D * 0.2);
      const camUp = this.v2.copy(this.u).lerp(up, 0.35).normalize();
      cam.up.copy(Globe.dirToDisplay(camUp, this.v1));
      cam.lookAt(Globe.toDisplay(tgt, this.v3));
    }
    if (s.shake > 0.01) {
      cam.rotation.x += (Math.random() - 0.5) * s.shake * 0.0035;
      cam.rotation.y += (Math.random() - 0.5) * s.shake * 0.0035;
      cam.rotation.z += (Math.random() - 0.5) * s.shake * 0.002;
    }
    const fov = 64 + clamp(s.shipSpeed / 45, 0, 12) + heat * 6;
    Surface.setFov(lerp(cam.fov, fov, 1 - Math.exp(-dt * 3)));

    // Farol de pouso à noite ou perto do chão
    if (ud.spot) ud.spot.intensity = (1 - (Surface.dayK ?? 1)) * 6 + (s.agl < 120 ? 2 : 0);
  },

  // ---- Painel de voo (HUD) ----
  drawHud(x, W, H, dpr, cam, time) {
    const s = G.surface;
    if (!s || !s.P) return;
    this.axes(s);
    const v = this.v1, proj = (dx, dy, dz) => {
      v.set(cam.position.x + dx * 1000, cam.position.y + dy * 1000, cam.position.z + dz * 1000).project(cam);
      return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, ok: v.z < 1 && v.z > -1 };
    };
    const amber = 'rgba(255,181,71,0.92)', cyan = 'rgba(111,227,255,0.92)', red = 'rgba(255,93,79,0.95)';
    x.save();
    x.lineWidth = 1.5 * dpr;
    x.font = `500 ${11 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
    x.textBaseline = 'middle';

    // Escada de arfagem relativa ao horizonte local
    const fwd = Globe.dirToDisplay(this.f, this.v2);
    const hx = fwd.x, hz = fwd.z, hl = Math.hypot(hx, hz) || 1;
    const hdx = hx / hl, hdz = hz / hl;
    const rx = -hdz, rz = hdx;
    x.strokeStyle = 'rgba(123,227,160,0.55)';
    x.fillStyle = 'rgba(123,227,160,0.7)';
    for (let a = -80; a <= 80; a += 10) {
      const t = (a * Math.PI) / 180, ct = Math.cos(t), st = Math.sin(t);
      const L = a === 0 ? 0.25 : 0.06;
      const p1 = proj(hdx * ct - rx * L, st, hdz * ct - rz * L);
      const p2 = proj(hdx * ct + rx * L, st, hdz * ct + rz * L);
      if (!p1.ok || !p2.ok) continue;
      if (Math.max(p1.x, p2.x) < -W || Math.min(p1.x, p2.x) > 2 * W) continue;
      x.setLineDash(a < 0 ? [6 * dpr, 5 * dpr] : []);
      x.beginPath(); x.moveTo(p1.x, p1.y); x.lineTo(p2.x, p2.y); x.stroke();
      if (a !== 0) { x.textAlign = 'left'; x.fillText(`${a}`, p2.x + 6 * dpr, p2.y); }
    }
    x.setLineDash([]);

    // Mira do nariz e vetor de velocidade
    const bp = proj(fwd.x, fwd.y, fwd.z);
    if (bp.ok) {
      x.strokeStyle = amber;
      x.beginPath();
      x.moveTo(bp.x - 16 * dpr, bp.y); x.lineTo(bp.x - 6 * dpr, bp.y); x.lineTo(bp.x - 3 * dpr, bp.y + 5 * dpr);
      x.lineTo(bp.x, bp.y); x.lineTo(bp.x + 3 * dpr, bp.y + 5 * dpr); x.lineTo(bp.x + 6 * dpr, bp.y); x.lineTo(bp.x + 16 * dpr, bp.y);
      x.stroke();
    }
    if (s.shipSpeed > 3) {
      const vd = Globe.dirToDisplay(this.v3.copy(s.V).normalize(), this.v3);
      const fp = proj(vd.x, vd.y, vd.z);
      if (fp.ok) {
        x.strokeStyle = cyan;
        x.beginPath(); x.arc(fp.x, fp.y, 6 * dpr, 0, TAU); x.stroke();
        x.beginPath(); x.moveTo(fp.x - 14 * dpr, fp.y); x.lineTo(fp.x - 6 * dpr, fp.y); x.moveTo(fp.x + 6 * dpr, fp.y); x.lineTo(fp.x + 14 * dpr, fp.y);
        x.moveTo(fp.x, fp.y - 6 * dpr); x.lineTo(fp.x, fp.y - 12 * dpr); x.stroke();
      }
    }
    // Manche virtual do mouse
    if (document.pointerLockElement && (Math.abs(this.mouse.x) > 0.02 || Math.abs(this.mouse.y) > 0.02)) {
      x.strokeStyle = 'rgba(255,255,255,0.35)';
      x.beginPath(); x.arc(W / 2, H / 2, 70 * dpr, 0, TAU); x.stroke();
      x.fillStyle = 'rgba(255,255,255,0.75)';
      x.beginPath(); x.arc(W / 2 + this.mouse.x * 70 * dpr, H / 2 + this.mouse.y * 70 * dpr, 4 * dpr, 0, TAU); x.fill();
    }

    // Fitas de velocidade e altitude
    const alt = this.alt(s);
    const tape = (cx, label, val, sub, color, align) => {
      x.textAlign = align;
      x.fillStyle = 'rgba(5,8,16,0.55)';
      const w = 128 * dpr, hgt = 54 * dpr, x0 = align === 'right' ? cx - w : cx;
      x.fillRect(x0, H / 2 - hgt / 2, w, hgt);
      x.strokeStyle = color; x.strokeRect(x0, H / 2 - hgt / 2, w, hgt);
      x.fillStyle = color;
      const tx = align === 'right' ? cx - 10 * dpr : cx + 10 * dpr;
      x.font = `500 ${10 * dpr}px "IBM Plex Mono", monospace`;
      x.fillText(label, tx, H / 2 - 15 * dpr);
      x.font = `700 ${17 * dpr}px Oxanium, sans-serif`;
      x.fillText(val, tx, H / 2 + 3 * dpr);
      x.font = `500 ${10 * dpr}px "IBM Plex Mono", monospace`;
      x.fillText(sub, tx, H / 2 + 19 * dpr);
    };
    const fmtAlt = a => (Math.abs(a) >= 10000 ? `${(a / 1000).toFixed(1)} km` : `${Math.round(a)} m`);
    tape(W * 0.26, 'VELOCIDADE', `${Math.round(s.shipSpeed)} m/s`, `${(s.gload).toFixed(1)} G`, cyan, 'right');
    const vsTxt = `${s.vs >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(s.vs))} m/s`;
    tape(W * 0.74, Globe.locked ? `ALTITUDE · SOLO ${fmtAlt(Math.max(0, s.agl))}` : 'ALTITUDE', fmtAlt(alt), vsTxt, amber, 'left');

    // Faixa inferior: modo, empuxo, calor e órbita
    const sh = G.S.ship;
    const yb = H - 96 * dpr;
    x.textAlign = 'center';
    x.font = `600 ${11 * dpr}px Oxanium, sans-serif`;
    const tags = [];
    tags.push([this.assist ? 'ASSISTENTE ON' : 'ASSISTENTE OFF', this.assist ? 'rgba(123,227,160,0.95)' : 'rgba(255,181,71,0.95)']);
    if (s.gcas) tags.push(['ANTICOLISÃO ATIVA', 'rgba(255,93,79,0.95)']);
    if (s.hover) tags.push(['VTOL · PAIRANDO', cyan]);
    if (s.boosting) tags.push(['PÓS-COMBUSTÃO', cyan]);
    if (alt > ATMO_H) {
      const mu = 9.81 * (s.d.g || 1) * PR * PR;
      const r = s.P.length(), v2 = s.V.lengthSq();
      const hvec = this.v3.copy(s.P).cross(s.V).length();
      const eps = v2 / 2 - mu / r;
      const e = Math.sqrt(Math.max(0, 1 + (2 * eps * hvec * hvec) / (mu * mu)));
      const rp = (hvec * hvec) / (mu * (1 + e));
      const pa = rp - PR;
      tags.push([`PERIAPSE ${pa < 0 ? 'IMPACTO' : fmtAlt(pa)}`, pa < ATMO_H * 0.6 ? 'rgba(255,181,71,0.95)' : 'rgba(200,210,230,0.85)']);
    }
    let tx0 = W / 2 - (tags.length - 1) * 80 * dpr;
    for (const [t, c] of tags) { x.fillStyle = c; x.fillText(t, tx0, yb); tx0 += 160 * dpr; }
    // Barras: calor do casco e plasma
    const bar = (cx, label, k, color) => {
      const w = 150 * dpr;
      x.fillStyle = 'rgba(255,255,255,0.12)';
      x.fillRect(cx - w / 2, yb + 18 * dpr, w, 5 * dpr);
      x.fillStyle = color;
      x.fillRect(cx - w / 2, yb + 18 * dpr, w * clamp(k, 0, 1), 5 * dpr);
      x.font = `500 ${9 * dpr}px "IBM Plex Mono", monospace`;
      x.fillText(label, cx, yb + 32 * dpr);
    };
    bar(W / 2 - 90 * dpr, `CASCO · CALOR ${Math.round(sh.heat)}%`, sh.heat / 100, sh.heat > 80 ? red : amber);
    bar(W / 2 + 90 * dpr, `PLASMA ${Math.round(s.heat * 100)}%`, s.heat, 'rgba(255,140,80,0.95)');

    // Alertas
    let warn = null;
    const tImpact = s.vs < -1 ? s.agl / -s.vs : Infinity;
    if (s.agl < 2500 && tImpact < 6 && s.vs < -25) warn = 'ARREMETA!';
    else if (sh.heat > 85) warn = 'SUPERAQUECIMENTO';
    else if (s.heat > 0.15) warn = s.vs > 0 ? 'ATRITO ATMOSFÉRICO' : 'REENTRADA';
    const soft = warn === 'REENTRADA' || warn === 'ATRITO ATMOSFÉRICO';
    if (warn && (soft || Math.sin(time * 10) > -0.2)) {
      x.font = `800 ${22 * dpr}px Oxanium, sans-serif`;
      x.fillStyle = soft ? 'rgba(255,170,90,0.9)' : red;
      x.fillText(warn, W / 2, H * 0.28);
    }
    x.restore();
  },
};
