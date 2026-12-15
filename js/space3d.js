'use strict';
// Espaço 3D em escala real: voo com 6 graus de liberdade, motor de dobra dentro do sistema,
// salto entre estrelas, scan, atraque, pouso, mineração e drones. Cada sistema estelar tem seu
// próprio referencial (origem na estrela, X = x do mapa, Z = y do mapa, Y = norte da eclíptica).
// Detalhes da arquitetura em PLANO-ESPACO-3D.md.

const ORBIT_K = 2e8;            // metros por unidade de órbita do mapa (600 un → 0,8 UA)
const STAR_K = 2.5e6;           // metros por unidade de raio estelar
const GAS_R = PR * 2.6;         // raio dos gigantes gasosos
const NEAR_FIELD = 2e6;         // além disso, os corpos vão para o "espaço escalado"
const C_LIGHT = 2.998e8;
const MAX_WARP = 1500 * C_LIGHT;
const LAND_HANDOFF = 45000;     // abaixo dessa altitude, a cena passa para o voo planetário
const LY = 9.4607e15;
const SECTOR_LY = 4;            // anos-luz entre setores vizinhos
const AST_K = 4;                // metros por unidade de raio de asteroide
const ANCHOR_ALT = 160000;      // altitude do terminal orbital do elevador espacial
const ELEV_FUEL_PRICE = 0.6;    // deutério barato nos terminais das civilizações

// Ponto da superfície onde o cabo do elevador está preso (lado do dia, fixo para cada planeta)
function elevatorFoot(planetPos, seed) {
  const n = planetPos.clone().negate().normalize();
  n.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.45 + ((seed % 50) / 50 - 0.5) * 0.5);
  n.y += 0.08;
  return n.normalize();
}

const STAR3D_FRAG = GLSL_NOISE + `
uniform vec3 color; uniform float time; uniform float power;
varying vec3 vN; varying vec3 vP; varying vec3 vL;
void main() {
  vec3 V = normalize(cameraPosition - vP);
  float mu = max(dot(normalize(vN), V), 0.0);
  vec3 q = normalize(vL);
  // granulação em duas escalas, células que fervem devagar
  float g1 = vnoise(q * 34.0 + vec3(time * 0.05, 0.0, time * 0.03));
  float g2 = vnoise(q * 110.0 - vec3(0.0, time * 0.12, 0.0));
  float cells = smoothstep(0.25, 0.85, g1) * 0.65 + g2 * 0.35;
  // manchas escuras perto do equador, que mudam com o tempo
  float lat = abs(q.y);
  float spot = smoothstep(0.7, 0.82, vnoise(q * 7.0 + vec3(time * 0.004))) * (1.0 - smoothstep(0.25, 0.5, lat));
  // escurecimento do limbo: a borda fica mais fria e mais vermelha
  float limb = pow(mu, 0.55);
  vec3 limbCol = mix(color * vec3(1.0, 0.62, 0.38), color, smoothstep(0.0, 0.7, mu));
  vec3 c = limbCol * power * (0.22 + 0.78 * limb) * (0.55 + cells * 0.9) * (1.0 - 0.8 * spot);
  // fáculas claras perto da borda
  c += color * power * 0.25 * smoothstep(0.7, 0.95, g1) * (1.0 - mu);
  gl_FragColor = vec4(c, 1.0);
}`;

const HALO_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vec2 sc = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
  mv.xy += position.xy * sc;
  gl_Position = projectionMatrix * mv;
}`;
const HALO_FRAG = GLSL_NOISE + `
uniform vec3 color; uniform float power; uniform float time; uniform float rs;
varying vec2 vUv;
void main() {
  vec2 p = vUv - 0.5;
  float r = length(p) * 2.0;                 // 1 = borda do quadrado do halo
  float x = r / rs;                          // em raios da estrela
  if (x < 0.98) discard;                     // o disco é desenhado pela esfera
  float ang = atan(p.y, p.x);
  // coroa: brilho que cai rápido e raios (streamers) que mudam devagar
  float streak = vnoise(vec3(cos(ang) * 3.0, sin(ang) * 3.0, time * 0.02)) * 0.7 + vnoise(vec3(cos(ang) * 9.0, sin(ang) * 9.0, time * 0.05)) * 0.3;
  float corona = pow(1.0 / max(x, 1.0), 7.0) * 0.32 + pow(1.0 / max(x, 1.0), 2.5) * 0.09 * (0.3 + 1.8 * streak * streak);
  corona *= smoothstep(0.98, 1.04, x);
  float edge = 1.0 - smoothstep(0.75, 1.0, r);
  gl_FragColor = vec4(color * power * corona * edge, 1.0);
}`;

const BEACON_VERT = `
attribute float phase; attribute vec3 color;
uniform float time; uniform float dpr;
varying vec3 vC; varying float vA;
void main() {
  vC = color;
  float t = fract(time * 0.5 + phase);
  vA = 0.25 + 0.75 * smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.12, 0.3, t));
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = 3.2 * dpr;
  gl_Position = projectionMatrix * mv;
}`;
const BEACON_FRAG = `
varying vec3 vC; varying float vA;
void main() {
  float d = length(gl_PointCoord - 0.5);
  gl_FragColor = vec4(vC * 6.0 * vA * smoothstep(0.5, 0.1, d), 1.0);
}`;

const Space3D = {
  active: false,
  ready: false,

  // ---- Montagem (uma vez) ----
  init() {
    if (this.ready) return;
    const T = THREE;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(66, 1, 1, 1e9);
    this.v1 = new T.Vector3(); this.v2 = new T.Vector3(); this.v3 = new T.Vector3(); this.v4 = new T.Vector3();
    this.q1 = new T.Quaternion();
    this.f = new T.Vector3(); this.u = new T.Vector3(); this.r = new T.Vector3();

    this.sun = new T.DirectionalLight(0xffffff, 3);
    this.scene.add(this.sun, this.sun.target);
    this.amb = new T.AmbientLight(0x1a2236, 0.5);
    this.scene.add(this.amb);

    // Céu: estrelas fixas no referencial do sistema
    const sg = R3.sky.geometry.clone();
    const ca = sg.attributes.color.array;
    for (let i = 0; i < ca.length; i++) ca[i] *= 0.55;
    this.starMat = R3.skyMat.clone();
    this.starMat.uniforms.dpr.value = R3.dpr || 1;
    this.starMat.userData.lin = true;
    this.stars = new T.Points(sg, this.starMat);
    this.stars.scale.setScalar(1.5e7); // dentro do plano distante da câmera (2·10⁷)
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -20;
    this.stars.quaternion.copy(Skybox.galQ()); // estrelas mais densas no mesmo plano da Via Láctea
    this.scene.add(this.stars);
    Skybox.init(R3.renderer);

    // Nave
    this.model = Flight.buildShip();
    this.ship = new T.Group();
    this.ship.add(this.model.root);
    this.scene.add(this.ship, this.model.fx, this.model.plasmaG, this.model.plasmaLight);

    // Asteroides instanciados
    {
      const g = new T.IcosahedronGeometry(1, 2);
      const pa = g.attributes.position, N = makeNoise(31);
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
        const k = 0.7 + N.noise3(x * 1.6 + 3, y * 1.6, z * 1.6) * 0.45 + N.noise3(x * 4, y * 4, z * 4) * 0.12;
        pa.setXYZ(i, x * k, y * k * 0.82, z * k);
      }
      g.computeVertexNormals();
      this.astMesh = new T.InstancedMesh(g, new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.08, flatShading: true }), 900);
      for (let i = 0; i < 900; i++) this.astMesh.setColorAt(i, new T.Color(1, 1, 1));
      this.astMesh.frustumCulled = false;
      this.astMesh.count = 0;
      this.scene.add(this.astMesh);
    }

    // Laser
    const lg = new T.CylinderGeometry(1, 1, 1, 8, 1, true);
    lg.translate(0, 0.5, 0);
    lg.rotateZ(-Math.PI / 2);
    this.laser = new T.Mesh(lg, new T.MeshBasicMaterial({ color: 0xff7a40, blending: T.AdditiveBlending, transparent: true, depthWrite: false }));
    this.laser.visible = false;
    this.laserHit = R3.sprite(0xffb070, 30, 0.9);
    this.laserHit.visible = false;
    this.scene.add(this.laser, this.laserHit);

    // Partículas (tiros, faíscas, minério) e riscos de dobra
    const mkPts = (n, size) => {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 3), 3).setUsage(T.DynamicDrawUsage));
      g.setAttribute('color', new T.BufferAttribute(new Float32Array(n * 3), 3).setUsage(T.DynamicDrawUsage));
      const p = new T.Points(g, new T.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false }));
      p.frustumCulled = false;
      this.scene.add(p);
      return p;
    };
    this.pts = mkPts(1400, 4 * (R3.dpr || 1));
    this.pickPts = mkPts(300, 7 * (R3.dpr || 1));
    {
      const n = 260, g = new T.BufferGeometry();
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(n * 6), 3).setUsage(T.DynamicDrawUsage));
      this.streaks = new T.LineSegments(g, new T.LineBasicMaterial({ color: 0x9fd8ff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 }));
      this.streaks.frustumCulled = false;
      this.streakSeed = Array.from({ length: n }, () => new T.Vector3((Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, Math.random()));
      this.scene.add(this.streaks);
    }
    for (const o of [this.model.fx, this.model.plasmaG, this.laser, this.laserHit, this.pts, this.pickPts, this.streaks]) Post.fxLayer(o);
    Post.linearize(this.ship);
    Post.linearize(this.astMesh);

    this.sysG = null;
    this.parts = [];
    this.pickups = [];
    this.bolts = [];
    this.ready = true;

    document.addEventListener('mousedown', e => {
      if (this.active && document.pointerLockElement && e.button === 0) G.input.laser = true;
    });
    document.addEventListener('mouseup', e => {
      if (this.active && e.button === 0 && document.pointerLockElement) G.input.laser = false;
    });
  },

  // ---- Estado da nave ----
  start() {
    this.init();
    const S = G.S, T = THREE;
    const s = (this.s = {
      P: new T.Vector3(), V: new T.Vector3(), Q: new T.Quaternion(), W: new T.Vector3(),
      d: { g: 1 }, heat: 0, gload: 1, throttle: 0, boosting: false, vtol: 0, shake: 0, camOff: null, lookPitch: 0,
      warp: { on: false, spool: 0, thr: 0.75, speed: 0 }, jump: null, target: null, agl: 1e9, scanT: null,
    });
    Flight.initState(s);
    const sv = S.ship3;
    if (sv && sv.P) {
      this.enterSystem(sv.sx, sv.sy);
      s.P.fromArray(sv.P); s.V.fromArray(sv.V || [0, 0, 0]); s.Q.fromArray(sv.Q || [0, 0, 0, 1]);
    } else {
      const [sx, sy] = G.world.sectorOf(S.ship.x, S.ship.y);
      this.enterSystem(sx, sy);
      const st = this.bodies.find(b => b.kind === 'station') || this.bodies.find(b => b.kind === 'planet');
      if (st) this.placeNear(st.ref);
    }
    this.active = true;
    Flight.active = true;
    Nav.auto = null;
    if (!s.target) s.target = Nav.suggest();
    this.sync();
  },

  stop() {
    this.active = false;
    Nav.auto = null;
    Nav.want = null;
    Flight.active = false;
    Flight.releaseMouse();
    Sfx.setEngine(0);
    Sfx.setLaser(false);
  },

  // Põe a nave perto de um objeto (estação ou planeta), parada, olhando para longe dele.
  placeNear(ref) {
    const b = this.bodies.find(x => x.ref === ref);
    if (!b) return;
    const s = this.s;
    // do lado iluminado (entre o corpo e a estrela, um pouco de lado), olhando para ele
    const out = this.v1.copy(b.pos).negate().normalize();
    if (out.lengthSq() < 0.5) out.set(1, 0, 0);
    out.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.7).normalize();
    out.y += 0.12;
    out.normalize();
    const dist = b.kind === 'station' ? b.r + 2200 : b.r + 260000;
    s.P.copy(b.pos).addScaledVector(out, dist);
    s.V.set(0, 0, 0);
    s.W.set(0, 0, 0);
    Flight.orient(s.Q, out.clone().negate(), new THREE.Vector3(0, 1, 0));
    s.camOff = null;
    s.warp.on = false;
    s.warp.speed = 0;
    this.sync();
  },

  // Sincroniza com o resto do jogo: posição no mapa 2D e salvamento.
  sync() {
    const S = G.S, s = this.s, o = this.origin;
    S.ship.x = o.x + s.P.x / ORBIT_K;
    S.ship.y = o.y + s.P.z / ORBIT_K;
    this.axes();
    S.ship.a = Math.atan2(this.f.z, this.f.x);
    S.ship.vx = s.V.x / ORBIT_K;
    S.ship.vy = s.V.z / ORBIT_K;
    S.ship3 = { sx: this.sec.sx, sy: this.sec.sy, P: s.P.toArray(), V: s.V.toArray(), Q: s.Q.toArray() };
    G.cam.x = S.ship.x; G.cam.y = S.ship.y;
  },

  axes() {
    const Q = this.s.Q;
    this.f.set(1, 0, 0).applyQuaternion(Q);
    this.u.set(0, 1, 0).applyQuaternion(Q);
    this.r.set(0, 0, 1).applyQuaternion(Q);
  },

  // ---- Sistema estelar ----
  mapTo3(x, y, lift = 0) {
    return new THREE.Vector3((x - this.origin.x) * ORBIT_K, lift, (y - this.origin.y) * ORBIT_K);
  },

  enterSystem(sx, sy) {
    const T = THREE;
    if (this.sysG) this.disposeSystem();
    G.world.update(sx * SECTOR, sy * SECTOR);
    const sec = G.world.getSector(sx, sy);
    this.sec = sec;
    G.csx = sx; G.csy = sy;
    const star = sec.star;
    this.origin = star ? { x: star.x, y: star.y } : { x: sec.cx, y: sec.cy };
    this.sysG = new T.Group();
    this.scene.add(this.sysG);
    this.bodies = [];
    const add = b => { this.bodies.push(b); if (b.mesh) this.sysG.add(b.mesh); return b; };
    const seedA = (seed, k) => (((seed * 9301 + 49297 * k) % 233280) / 233280);

    // Estrela
    if (star) {
      const st = star.type;
      const r = star.r * STAR_K * (st.blackhole ? 0.25 : 1);
      const col = new T.Color(st.blackhole ? '#000000' : st.color || '#fff2d0');
      const g = new T.Group();
      const sm = new T.ShaderMaterial({ uniforms: { color: { value: col.clone().convertSRGBToLinear() }, time: { value: 0 }, power: { value: st.blackhole ? 0 : 14 } }, vertexShader: WORLD_VERT, fragmentShader: STAR3D_FRAG });
      sm.userData.lin = true;
      g.add(new T.Mesh(new T.SphereGeometry(1, 64, 32), sm));
      const hm = new T.ShaderMaterial({
        uniforms: { color: { value: (st.blackhole ? new T.Color(1, 0.55, 0.25) : col.clone()).convertSRGBToLinear() }, power: { value: st.blackhole ? 3 : 6 }, time: { value: 0 }, rs: { value: st.blackhole ? 2 / 30 : 2 / 16 } },
        vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, blending: T.AdditiveBlending,
      });
      hm.userData.lin = true;
      const halo = new T.Mesh(new T.PlaneGeometry(1, 1), hm);
      halo.scale.setScalar(st.blackhole ? 30 : 16);
      halo.renderOrder = 5;
      g.add(halo);
      if (st.blackhole) {
        const dm = new T.MeshBasicMaterial({ color: 0xffa060, transparent: true, opacity: 0.85, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false });
        const disk = new T.Mesh(new T.RingGeometry(1.6, 5, 96, 1), dm);
        disk.rotation.x = -Math.PI / 2 + 0.2;
        g.add(disk);
      }
      add({ kind: 'star', ref: star, name: star.name, pos: new T.Vector3(), r, mesh: g, mats: this.matsOf(g), scanR: r * 40, drop: r * 6, starMat: sm, haloMat: hm, unit: true });
      this.starLin = col.clone().convertSRGBToLinear();
      this.sunColor = st.blackhole ? new T.Color(1, 0.6, 0.35) : col.clone().lerp(new T.Color(1, 1, 1), 0.45).convertSRGBToLinear();
      this.wbCol = st.blackhole ? null : this.sunColor;
    } else {
      this.sunColor = new T.Color(0.6, 0.65, 0.8);
      this.wbCol = null;
    }

    // Planetas
    for (const p of sec.planets) {
      const R = p.typeKey === 'gasoso' ? GAS_R : PR;
      const a = p.angle0, inc = (seedA(p.seed, 1) - 0.5) * 0.12, orb = p.orbitR * ORBIT_K;
      const pos = new T.Vector3(Math.cos(a) * orb, Math.sin(a) * orb * Math.sin(inc), Math.sin(a) * orb * Math.cos(inc));
      const tilt = new T.Quaternion().setFromEuler(new T.Euler(0, seedA(p.seed, 2) * TAU, ((p.seed % 40) - 20) / 100));
      const b = add({ kind: 'planet', ref: p, name: p.name, pos, r: R, globeQ: tilt, scanR: R * 70, drop: R * 9 });
      this.buildPlanet(b);
      this.sysG.add(b.mesh);
      // Luas
      (p.moons || []).forEach((m, mi) => {
        const ma = m.angle0, md = R * (7 + mi * 3.5);
        const mp = pos.clone().add(new T.Vector3(Math.cos(ma) * md, Math.sin(m.tilt) * md * 0.3, Math.sin(ma) * md));
        const mr = (m.r / p.r) * R;
        const mesh = new T.Mesh(new T.SphereGeometry(1, 48, 24), new T.MeshStandardMaterial({ color: new T.Color(m.color), roughness: 0.95 }));
        add({ kind: 'moon', ref: m, name: `Lua de ${p.name}`, pos: mp, r: mr, mesh, mats: [mesh.material], drop: mr * 8, noTarget: true, unit: true });
      });
    }

    // Elevadores espaciais das civilizações (nível 2 e 3)
    for (const pb of this.bodies.filter(b => b.kind === 'planet' && b.ref.civ >= 2)) {
      const p = pb.ref, nT = elevatorFoot(pb.pos, p.seed);
      pb.nT = nT;
      const anc = {
        id: `el:${p.id}`, kind: 'station', elevator: true, planet: p, star: p.star, r: 60,
        name: `Terminal do Elevador · ${p.name}`,
        greet: `Bem-vinda ao terminal orbital da ${p.civName}. O cabo leva você à superfície sem gastar uma gota de deutério.`,
        prices: Object.fromEntries(Object.keys(ORES).map(k => [k, 1.15])), fuelPrice: ELEV_FUEL_PRICE, x: 0, y: 0,
      };
      const wrap = new T.Group();
      const it = R3.buildStation(anc, wrap);
      it.group.position.set(0, 0, 0);
      it.group.scale.setScalar(0.55);
      // Cabo: do terminal até a superfície e, acima, até o contrapeso (unidades de 5 m)
      const len = ANCHOR_ALT / 5, up = 6000;
      const holder = new T.Group();
      holder.add(it.group);
      // fita de nanotubos: quatro cabos finos com brilho fraco, mais grossos perto do terminal
      const cm = new T.MeshStandardMaterial({ color: 0x9aa8b8, metalness: 0.85, roughness: 0.35, emissive: 0x2a4a60, emissiveIntensity: 0.35 });
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4;
        const down = new T.Mesh(new T.CylinderGeometry(0.9, 0.35, len, 6, 1, true), cm);
        down.position.set(Math.cos(a) * 3, -len / 2, Math.sin(a) * 3);
        const top = new T.Mesh(new T.CylinderGeometry(0.4, 0.9, up, 6, 1, true), cm);
        top.position.set(Math.cos(a) * 3, up / 2, Math.sin(a) * 3);
        holder.add(down, top);
      }
      // de longe o cabo vira uma linha fina e as luzes de sinalização dão a escala
      const lg = new T.BufferGeometry().setFromPoints([new T.Vector3(0, up, 0), new T.Vector3(0, -len, 0)]);
      holder.add(new T.Line(lg, new T.LineBasicMaterial({ color: 0x9fc9e0, transparent: true, opacity: 0.45 })));
      {
        const pts = [], ph = [], cols = [];
        for (let y = up; y >= -len; y -= 400) {
          pts.push(0, y, 0); ph.push(((y / 400) % 2 + 2) % 2 * 0.5); // alternadas
          const red = Math.round(y / 400) % 3 === 0;
          cols.push(red ? 1.0 : 0.85, red ? 0.18 : 0.95, red ? 0.12 : 1.0);
        }
        const bg = new T.BufferGeometry();
        bg.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
        bg.setAttribute('phase', new T.Float32BufferAttribute(ph, 1));
        bg.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
        const bm = new T.ShaderMaterial({
          uniforms: { time: { value: 0 }, dpr: { value: R3.dpr || 1 } },
          vertexShader: BEACON_VERT, fragmentShader: BEACON_FRAG,
          transparent: true, depthWrite: false, blending: T.AdditiveBlending,
        });
        bm.userData.lin = true;
        const beacons = new T.Points(bg, bm);
        beacons.frustumCulled = false;
        holder.add(beacons);
        holder.userData.beaconMat = bm;
      }
      // contrapeso: um asteroide capturado no alto do cabo, com uma coroa de luzes
      {
        const g = new T.IcosahedronGeometry(1, 2), pa = g.attributes.position, N = makeNoise(p.seed + 5);
        for (let i = 0; i < pa.count; i++) {
          const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
          const k = 0.75 + N.noise3(x * 1.7 + 2, y * 1.7, z * 1.7) * 0.4;
          pa.setXYZ(i, x * k, y * k * 0.8, z * k);
        }
        g.computeVertexNormals();
        const rock = new T.Mesh(g, new T.MeshStandardMaterial({ color: 0x6b6258, roughness: 0.95, flatShading: true }));
        rock.scale.setScalar(260);
        rock.position.y = up + 200;
        holder.add(rock);
        const ring = new T.Mesh(new T.TorusGeometry(330, 6, 6, 48), new T.MeshBasicMaterial({ color: 0xffd9a0 }));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = up + 40;
        holder.add(ring);
      }
      // cabines que sobem e descem pelo cabo
      const climbers = [];
      {
        const body = new T.CylinderGeometry(9, 9, 26, 12);
        const winM = new T.MeshBasicMaterial({ color: 0xffe2b0 });
        const hullM = new T.MeshStandardMaterial({ color: 0xc9ced6, metalness: 0.6, roughness: 0.4 });
        for (let i = 0; i < 4; i++) {
          const c = new T.Group();
          c.add(new T.Mesh(body, hullM));
          const win = new T.Mesh(new T.CylinderGeometry(9.3, 9.3, 3, 12, 1, true), winM);
          win.position.y = 4;
          c.add(win);
          const glow = R3.sprite(0xffd090, 120, 0.55);
          c.add(glow);
          holder.add(c);
          climbers.push({ g: c, off: i / 4, dir: i % 2 ? 1 : -1 });
        }
      }
      holder.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), nT);
      wrap.add(holder);
      const pos = pb.pos.clone().addScaledVector(nT, pb.r + ANCHOR_ALT);
      add({ kind: 'elevator', ref: anc, name: `Terminal do Elevador · ${p.name}`, pos, r: 900, mesh: wrap, mats: this.matsOf(wrap), scale: 5, scanR: 0, drop: 30000, planetB: pb, nT, climbers, beaconMat: holder.userData.beaconMat, cabLen: len });
    }

    // Estações em órbita do primeiro planeta rochoso (ou do primeiro planeta)
    for (const st of sec.stations) {
      const host = this.bodies.find(b => b.kind === 'planet' && b.ref.typeKey !== 'gasoso') || this.bodies.find(b => b.kind === 'planet');
      let pos;
      if (host) {
        const out = host.pos.clone().normalize();
        const side = new T.Vector3(0, 1, 0).cross(out).normalize();
        pos = host.pos.clone().addScaledVector(out, host.r * 4).addScaledVector(side, host.r * 1.5);
      } else pos = this.mapTo3(st.x || this.origin.x + 800, st.y || this.origin.y, 0);
      const wrap = new T.Group();
      const it = R3.buildStation(st, wrap);
      it.group.position.set(0, 0, 0);
      wrap.userData.it = it;
      add({ kind: 'station', ref: st, name: st.name, pos, r: 1300, mesh: wrap, mats: this.matsOf(wrap), scale: 11, scanR: 0, drop: 9000, it });
    }

    // Campos de asteroides
    this.fields = [];
    const mkField = (cx, cy, list, label) => {
      if (!list.length) return;
      const center = this.mapTo3(cx, cy, 0);
      const rng = makeRng(hash32(G.world.seed, sec.sx, sec.sy, 555 + this.fields.length));
      for (const a of list) {
        if (!a.p3) {
          const rr = Math.pow(rng.next(), 0.6) * 9000, th = rng.range(0, TAU), ph = rng.range(-0.25, 0.25);
          a.p3 = [Math.cos(th) * rr, Math.sin(ph) * rr * 0.4, Math.sin(th) * rr];
          a.spin3 = [rng.range(0, TAU), rng.range(0, TAU), rng.range(-0.15, 0.15)];
        }
        a.field = this.fields.length;
      }
      const f = { center, list };
      this.fields.push(f);
      add({ kind: 'field', ref: f, name: label, pos: center, r: 9000, drop: 16000, scanR: 0 });
    };
    if (sec.asteroids.length) {
      if (star) {
        let mx = 0, my = 0, rr = 0;
        for (const a of sec.asteroids) { mx += a.x - star.x; my += a.y - star.y; rr += Math.hypot(a.x - star.x, a.y - star.y); }
        rr /= sec.asteroids.length;
        const ang = Math.atan2(my || 0.1, mx || 1);
        mkField(star.x + Math.cos(ang) * rr, star.y + Math.sin(ang) * rr, sec.asteroids, 'Cinturão de asteroides');
      } else {
        mkField(sec.field ? sec.field.x : sec.cx, sec.field ? sec.field.y : sec.cy, sec.asteroids, 'Campo de asteroides');
      }
    }

    // Anomalias
    for (const an of sec.anomalies) {
      const lift = ((strHash(an.id) % 200) - 100) * 4e6;
      const pos = this.mapTo3(an.x, an.y, lift);
      const wrap = new T.Group();
      R3.buildAnomaly(an, wrap);
      wrap.children.forEach(c => c.position.set(0, 0, 0));
      const sz = { wreck: 6, monolith: 10, wormhole: 30, farol: 60 }[an.kind] || 8;
      const labels = { wreck: an.name, monolith: 'Monólito dos Antigos', wormhole: 'Buraco de minhoca', farol: 'O Farol' };
      add({ kind: an.kind, ref: an, name: labels[an.kind] || an.kind, pos, r: (an.r || 50) * sz, mesh: wrap, mats: this.matsOf(wrap), scale: sz, scanR: an.kind === 'farol' ? 0 : 40000, drop: (an.r || 50) * sz * 12 });
    }

    // Drones: ficam junto ao monólito, aos destroços ou ao campo mais perto do ponto original
    this.drones = [];
    for (const d of sec.drones) {
      if (!d.p3) {
        let best = null, bd = Infinity;
        for (const b of this.bodies) {
          if (!['monolith', 'wreck', 'field'].includes(b.kind)) continue;
          const src = b.kind === 'field' ? null : b.ref;
          const dd = src ? Math.hypot(src.x - d.ax, src.y - d.ay) : 1e9 * 0.5;
          if (dd < bd) { bd = dd; best = b; }
        }
        const anchor = best ? best.pos : this.mapTo3(d.ax, d.ay, 0);
        const rr = 1500 + Math.random() * 2500, th = Math.random() * TAU;
        d.p3 = [anchor.x + Math.cos(th) * rr, anchor.y + (Math.random() - 0.5) * 1200, anchor.z + Math.sin(th) * rr];
        d.a3 = anchor.toArray();
        d.v3 = [0, 0, 0];
      }
      this.addDroneMesh(d);
    }

    Post.linearize(this.sysG);
    this.scene.background = Skybox.build(G.world, sec);
    if (this.s) this.s.target = null;
    Nav.secCache.clear();
    markVisited();
    refreshObjective();
    if (star && !G.hints.has(sec.key)) {
      G.hints.add(sec.key);
      const np = sec.planets.length, civ = sec.planets.filter(p => p.civ >= 2).length;
      UI.toast(`Sistema ${star.name} · ${star.type.label} · ${np ? `${np} planeta${np > 1 ? 's' : ''}${civ ? `, ${civ} com elevador espacial` : ''}` : 'sem planetas'}. Tab abre a navegação.`, 'info');
    } else if (!star && !G.hints.has(sec.key)) {
      G.hints.add(sec.key);
      UI.toast('Espaço vazio: nenhuma estrela neste setor. Tab abre a navegação com as estrelas vizinhas.', 'info');
    }
  },

  addDroneMesh(d) {
    const m = R3.makeDrone(!!d.elite);
    m.g.scale.setScalar(5);
    d.mesh3 = m;
    this.sysG.add(m.g);
    Post.linearize(m.g);
    this.drones.push(d);
  },

  matsOf(root) {
    const out = [];
    root.traverse(o => {
      if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) out.push(m);
    });
    return out;
  },

  buildPlanet(b) {
    const T = THREE, p = b.ref, d = describePlanet(p);
    const A = Globe.atmoFor(p, d);
    b.atmo = A;
    b.d = d;
    const sunIrr = this.sunColor.clone().multiplyScalar(3.1);
    const extinct = new T.Vector3(...A.betaR.map((x, i) => x * A.HR + A.betaM * 1.1 * A.mieTint[i] * A.HM));
    const mid = p.type.palette[Math.floor(p.type.palette.length / 2)][1];
    const civ = p.civ || 0;
    const mat = new T.ShaderMaterial({
      uniforms: {
        map: { value: null }, hasMap: { value: 0 }, baseColor: { value: new T.Color(mid).convertSRGBToLinear() },
        sunDir: { value: new T.Vector3(0, 1, 0) }, sunIrr: { value: sunIrr }, extinct: { value: extinct },
        density: { value: A.density }, glow: { value: p.typeKey === 'vulcanico' ? 1 : 0 },
        icy: { value: p.typeKey === 'gelado' || p.typeKey === 'cristalino' ? 1 : 0 },
        nightBio: { value: ['flora', 'fauna', 'ruins'].includes(d.life) ? 1 : 0 },
        cityLights: { value: civ >= 1 ? 0.35 + civ * 0.3 : 0 }, cityCol: { value: new T.Color(1.0, 0.72, 0.38) },
        tileOn: { value: 0 }, tileC: { value: new T.Vector2() }, tileHalf: { value: 0 }, seed: { value: (p.seed % 997) + 1 },
        uQ: { value: new T.Vector2() }, Rp: { value: b.r },
      },
      vertexShader: GLOBE_VERT, fragmentShader: GLOBE_FRAG,
    });
    mat.extensions = { derivatives: true };
    mat.userData.lin = true;
    const g = new T.Group();
    mat.defines = qualityDefines();
    const seg = Math.round(Quality.p.globeSeg * 0.6);
    const body = new T.Mesh(new T.SphereGeometry(1, seg, Math.round(seg / 2)), mat);
    body.quaternion.copy(b.globeQ);
    g.add(body);
    b.mat = mat;
    b.needMap = true;
    if (hasClouds(p) || (A.density > 0.5 && p.typeKey !== 'cristalino')) {
      const tint = p.typeKey === 'toxico' ? [0.86, 0.9, 0.5] : p.typeKey === 'vulcanico' ? [0.42, 0.38, 0.36] : p.typeKey === 'desertico' ? [0.92, 0.78, 0.6] : [1, 1, 1];
      const cm = new T.ShaderMaterial({
        uniforms: {
          cmap: { value: null }, hasMap: { value: 0 }, sunDir: { value: new T.Vector3() }, sunIrr: { value: sunIrr },
          extinct: { value: extinct }, density: { value: A.density }, cover: { value: p.typeKey === 'toxico' ? 1.25 : 1 },
          tint: { value: new T.Vector3(...tint) }, time: { value: 0 }, seed: { value: (p.seed % 613) * 0.37 },
          planetC: { value: new T.Vector3() }, Rc: { value: b.r + GLOBE_CLOUD },
        },
        vertexShader: GLOBE_VERT, fragmentShader: CLOUD_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide,
      });
      cm.extensions = { derivatives: true };
      cm.userData.lin = true;
      cm.defines = qualityDefines();
      const cl = new T.Mesh(cloudSphereGeo(Math.round(seg * 0.8), Math.round(seg * 0.4)), cm);
      cl.quaternion.copy(b.globeQ);
      cl.scale.setScalar(1 + GLOBE_CLOUD / b.r);
      cl.renderOrder = 2;
      g.add(cl);
      b.cloudMat = cm;
    }
    if (p.rings) {
      const rg = new T.RingGeometry(1.32, 2.35, 192, 1);
      const uv = rg.attributes.uv, pos = rg.attributes.position;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (Math.hypot(pos.getX(i), pos.getY(i)) - 1.32) / 1.03, 0.5);
      const rgb = p.typeKey === 'cristalino' ? [205, 175, 255] : p.typeKey === 'gelado' ? [210, 238, 255] : [234, 212, 180];
      const rm = new T.ShaderMaterial({
        uniforms: { map: { value: new T.CanvasTexture(ringCanvas(p.seed, rgb)) }, sunDir: { value: new T.Vector3() }, sunIrr: { value: sunIrr }, planetC: { value: new T.Vector3() }, R: { value: b.r } },
        vertexShader: GLOBE_VERT, fragmentShader: RING_PF_FRAG, transparent: true, depthWrite: false, side: T.DoubleSide,
      });
      rm.userData.lin = true;
      const ring = new T.Mesh(rg, rm);
      ring.quaternion.setFromEuler(new T.Euler(-Math.PI / 2 + p.ringTilt, p.ringRot, 0));
      g.add(ring);
      b.ringMat = rm;
    }
    b.mesh = g;
    b.mats = this.matsOf(g);
    b.unit = true; // malha de raio 1: escala = raio
  },

  disposeSystem() {
    this.sysG.traverse(o => {
      if (o.geometry && !R3.shared.has(o.geometry) && !o.isSprite) o.geometry.dispose();
      if (o.material && !o.isSprite) for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k].value; if (v && v.isTexture && v !== R3.tGlow && v !== R3.tFlare) v.dispose(); }
        m.dispose();
      }
    });
    this.scene.remove(this.sysG);
    this.sysG = null;
    for (const d of this.sec?.drones || []) d.mesh3 = null;
    this.pickups.length = 0;
    this.bolts.length = 0;
  },

  // ---- Consultas ----
  nearestMass() {
    const P = this.s.P;
    let best = null, bd = Infinity;
    for (const b of this.bodies) {
      if (b.kind === 'field') continue;
      const d = P.distanceTo(b.pos) - b.r;
      if (d < bd) { bd = d; best = b; }
    }
    return { b: best, d: bd };
  },

  targets() {
    return this.bodies.filter(b => !b.noTarget);
  },

  cycleTarget() {
    const list = this.targets().map(b => ({ b, d: this.s.P.distanceTo(b.pos) })).sort((a, z) => a.d - z.d);
    if (!list.length) return;
    const i = list.findIndex(x => x.b === this.s.target);
    this.s.target = list[(i + 1) % list.length].b;
    UI.toast(`Alvo: ${Nav.bodyName(this.s.target)} · ${fmtDist(list[(i + 1) % list.length].d)}`, 'info');
  },

  // ---- Motor de dobra ----
  // Raio em que a massa impede ligar a dobra (estruturas artificiais quase não têm massa)
  massLock(b) {
    return ['station', 'elevator', 'field', 'wreck', 'monolith', 'wormhole', 'farol'].includes(b.kind) ? 5000 : Math.max(30000, b.r * 0.6);
  },

  toggleWarp() {
    if (!this.active) return;
    const w = this.s.warp;
    if (w.on || w.spool > 0) { this.dropWarp(); return; }
    const nm = this.nearestMass();
    if (nm.b && nm.d < this.massLock(nm.b)) return UI.toast('Massa próxima demais: afaste-se para ligar a dobra.', 'bad');
    if (G.S.ship.fuel < 1) return UI.toast('Sem deutério para a dobra.', 'bad');
    w.spool = 1.6;
    Sfx.warp();
  },

  dropWarp() {
    const w = this.s.warp;
    if (!w.on && w.spool <= 0) return;
    w.on = false;
    w.spool = 0;
    this.axes();
    this.s.V.copy(this.f).multiplyScalar(Math.min(w.speed, 1500, Nav.dropSpeed()));
    w.speed = 0;
    G.warpFx = 0.6;
    Sfx.dock();
  },

  // ---- Salto entre sistemas ----
  jumpTarget() {
    const S = G.S;
    if (S.jumpTarget && (S.jumpTarget.sx !== this.sec.sx || S.jumpTarget.sy !== this.sec.sy)) return S.jumpTarget;
    const i = S.frags.findIndex(f => !f);
    if (i >= 0) { const f = G.world.fragments[i]; if (f.sx !== this.sec.sx || f.sy !== this.sec.sy) return { sx: f.sx, sy: f.sy }; }
    else if (!S.ended) { const f = G.world.farol; if (f.sx !== this.sec.sx || f.sy !== this.sec.sy) return { sx: f.sx, sy: f.sy }; }
    return null;
  },

  startJump() {
    if (!this.active || this.s.jump) return;
    const t = this.jumpTarget();
    if (!t) return UI.toast('Escolha um destino na carta estelar (M) para saltar.', 'bad');
    const dd = Math.hypot(t.sx - this.sec.sx, t.sy - this.sec.sy);
    const cost = Math.round((6 + dd * 4) * (G.S.catBoost ? 0.5 : 1));
    if (G.S.ship.fuel < cost) return UI.toast(`O salto até o setor ${t.sx} · ${t.sy} precisa de ${cost} de deutério.`, 'bad');
    const nm = this.nearestMass();
    if (nm.b && nm.d < 2e8 && nm.b.kind !== 'field') return UI.toast('Muito perto de uma massa: afaste-se ~200 mil km para saltar.', 'bad');
    this.dropWarp();
    this.s.jump = { t: 0, sx: t.sx, sy: t.sy, cost, dir: new THREE.Vector3(t.sx - this.sec.sx, 0.05, t.sy - this.sec.sy).normalize() };
    UI.toast(`Salto de dobra para o setor ${t.sx} · ${t.sy} (${fmtNum(dd * SECTOR_LY, 1)} anos-luz). Carregando…`, 'info');
    Sfx.warp();
  },

  // Chegada em outro sistema (salto, buraco de minhoca ou buraco negro)
  arriveSystem(sx, sy, fromDir) {
    this.enterSystem(sx, sy);
    const s = this.s;
    let maxOrb = 0;
    for (const b of this.bodies) maxOrb = Math.max(maxOrb, b.pos.length());
    const R = Math.max(5e10, maxOrb + 3e10);
    const dir = fromDir ? fromDir.clone().negate().normalize() : new THREE.Vector3(1, 0.05, 0).normalize();
    s.P.copy(dir).multiplyScalar(R);
    s.V.set(0, 0, 0);
    Flight.orient(s.Q, dir.clone().negate(), new THREE.Vector3(0, 1, 0));
    s.camOff = null;
    Nav.onArrive();
    this.sync();
    writeSave();
  },

  // ---- Simulação ----
  update(dt) {
    if (this.handing) return; // troca de cena pendente: nada se move até a dissolução
    const S = G.S, s = this.s, sh = S.ship, st = G.stats;
    S.time += dt;
    G.flash = Math.max(0, G.flash - dt);
    G.warpFx = Math.max(0, G.warpFx - dt);
    G.shieldFx = Math.max(0, (G.shieldFx || 0) - dt);
    s.shake = Math.max(0, s.shake - dt * 5);
    const c = Flight.readInput(dt);
    const w = s.warp;
    const nm = this.nearestMass();
    s.agl = nm.d;
    Nav.pilot(dt, c, nm);

    // Viagem pelo elevador espacial
    if (s.elev) { this.updateElevator(dt, c); this.sync(); return; }

    // Salto entre sistemas
    if (s.jump) {
      const J = s.jump;
      J.t += dt;
      // alinha com o destino
      this.axes();
      const err = this.v1.crossVectors(this.f, J.dir);
      s.W.lerp(this.v2.copy(err).applyQuaternion(this.q1.copy(s.Q).invert()).multiplyScalar(3), 1 - Math.exp(-dt * 4));
      this.integrateRot(dt);
      if (J.t > 5 && !J.tunnel) {
        J.tunnel = 0.001;
        sh.fuel = Math.max(0, sh.fuel - J.cost);
        if (G.S.catBoost) { G.S.catBoost = false; UI.toast('O impulso da catapulta cortou o gasto do salto pela metade.', 'ok'); }
        Sfx.warp();
      }
      if (J.tunnel) {
        J.tunnel += dt;
        s.shake = 2;
        if (J.tunnel > 3.2) {
          s.jump = null;
          G.warpFx = 1;
          this.arriveSystem(J.sx, J.sy, J.dir);
          UI.toast(`Chegada ao setor ${J.sx} · ${J.sy}.`, 'ok');
        }
      }
      Sfx.setEngine(0.6 + Math.min(1, J.t / 5) * 0.4, true);
      this.sync();
      return;
    }

    // Motor de dobra
    if (w.spool > 0) {
      w.spool -= dt;
      if (w.spool <= 0) { w.on = true; w.speed = Math.max(s.V.length(), 2000); w.thr = Math.max(w.thr, 0.5); }
    }
    if (w.on) {
      if (c.thrust) w.thr = Math.min(1, w.thr + dt * 0.5);
      if (c.brake) w.thr = Math.max(0.05, w.thr - dt * 0.7);
      // velocidade limitada pela massa mais próxima: acelera no vazio e freia sozinha ao chegar
      const vmax = clamp(nm.d * 1.15, 3000, MAX_WARP);
      const want = w.thr * vmax;
      w.speed += (want - w.speed) * (1 - Math.exp(-dt * (want < w.speed ? 6 : 2.5)));
      this.rotate(dt, c, 0.45);
      this.axes();
      s.V.copy(this.f).multiplyScalar(w.speed);
      s.P.addScaledVector(s.V, dt);
      sh.fuel = Math.max(0, sh.fuel - 0.04 * dt);
      // saída automática perto do alvo ou de uma massa
      const tg = s.target;
      if (tg && s.P.distanceTo(tg.pos) < Nav.dropFor(tg)) { this.dropWarp(); if (!Nav.auto) UI.toast(`Fim da dobra: ${Nav.bodyName(tg)} à frente.`, 'ok'); }
      else if (nm.b && nm.d < this.massLock(nm.b) * 0.6) this.dropWarp();
      if (sh.fuel <= 0) this.dropWarp();
      Sfx.setEngine(0.5 + w.thr * 0.5, true);
    } else {
      this.stepNewton(dt, c);
    }

    // Alinhar com o alvo (Y)
    if (Nav.want || (G.keys.has('KeyY') && s.target)) {
      this.axes();
      const want = Nav.want ? this.v3.copy(Nav.want) : this.v3.subVectors(s.target.pos, s.P).normalize();
      // gira pelo ângulo de verdade (com o alvo atrás, o produto vetorial quase zera e o giro ficaria lento)
      const ax = this.v1.crossVectors(this.f, want);
      let al = ax.length();
      if (al < 1e-4) { ax.copy(this.u); al = 1; }
      const ang = Math.atan2(al, this.f.dot(want));
      ax.multiplyScalar(Math.min(ang * 2.5, 1.6) / al);
      s.W.lerp(this.v2.copy(ax).applyQuaternion(this.q1.copy(s.Q).invert()), 1 - Math.exp(-dt * 5));
    }

    this.updateHazards(dt, nm);
    this.updateLaser(dt, c);
    this.updateScan(dt);
    this.updateDrones(dt);
    this.updateBolts(dt);
    this.updatePickups(dt);
    this.updateParts(dt);

    // Energia, escudo, calor
    if (!G.input.laser) sh.energy = Math.min(100, sh.energy + 14 * dt);
    sh.shieldCd = Math.max(0, (sh.shieldCd || 0) - dt);
    if (sh.shieldCd <= 0 && sh.shield < st.shieldMax) sh.shield = Math.min(st.shieldMax, sh.shield + st.shieldRegen * dt);

    // Interações por proximidade
    G.nearStation = null;
    G.nearPlanet = null;
    this.nearElev = null;
    for (const b of this.bodies) {
      const dd = s.P.distanceTo(b.pos);
      if (b.kind === 'station' && dd < 5000) G.nearStation = b.ref;
      if (b.kind === 'elevator' && dd < 6000) this.nearElev = b;
      if (b.kind === 'wormhole' && dd < b.r * 0.5 && !w.on) {
        const an = b.ref;
        UI.toast('O buraco de minhoca arrasta a Andorinha para outro setor!', 'info');
        G.warpFx = 1;
        this.arriveSystem(an.dest.sx, an.dest.sy, this.v1.set(an.dest.sx - this.sec.sx, 0, an.dest.sy - this.sec.sy).normalize().clone());
        return;
      }
      if (b.kind === 'farol' && S.frags.every(Boolean) && !S.ended && dd < b.r * 30) {
        S.ended = true;
        writeSave();
        UI.showEnding();
      }
      // Pouso: abaixo da altitude de transição de um planeta rochoso
      if (b.kind === 'planet' && dd - b.r < LAND_HANDOFF && !w.on) {
        if (b.ref.typeKey === 'gasoso') {
          if (dd - b.r < 20000) {
            hurt(25 * dt, `Esmagada pela pressão de ${b.ref.name}.`);
            s.V.addScaledVector(this.v1.subVectors(s.P, b.pos).normalize(), 80 * dt);
            if (!G.hints.has('gas')) { G.hints.add('gas'); UI.toast('Gigantes gasosos não têm superfície: a pressão vai esmagar a nave!', 'bad'); }
          }
        } else if (!this.handing) {
          this.handToSurface(b);
          return;
        }
      }
    }
    G.canRescue = sh.fuel <= 0 && s.V.length() < 200 && !w.on;
    refreshObjective();
    if (sh.hull < st.hullMax * 0.25 || sh.heat > 90) Sfx.alarm(dt);

    // Sincronia com o mapa e autossalvamento
    this.sync();
    const [mx, my] = [sh.x, sh.y];
    void mx; void my;
    G.saveTimer += dt;
    if (G.saveTimer > 40) { G.saveTimer = 0; writeSave(); }
  },

  rotate(dt, c, k = 1) {
    const s = this.s;
    const cmd = this.v2.set(c.roll * FL.ROLL, -c.yaw * FL.YAW, c.pitch * FL.PITCH).multiplyScalar(k);
    if (Flight.assist || c.rolling || c.steering) {
      for (const ax of ['x', 'y', 'z']) {
        const want = Flight.assist || Math.abs(cmd[ax]) > 0.01 ? cmd[ax] : s.W[ax];
        s.W[ax] += clamp((want - s.W[ax]) * 6, -FL.ANG_ACC, FL.ANG_ACC) * dt;
      }
    }
    this.integrateRot(dt);
  },

  integrateRot(dt) {
    const s = this.s, wl = s.W.length();
    if (wl > 1e-6) {
      this.q1.setFromAxisAngle(this.v4.copy(s.W).divideScalar(wl), wl * dt);
      s.Q.multiply(this.q1).normalize();
    }
  },

  // Voo newtoniano no vácuo com assistente (anula a deriva lateral, freia com retrofoguetes)
  stepNewton(dt, c) {
    const s = this.s, sh = G.S.ship, st = G.stats;
    this.rotate(dt, c);
    this.axes();
    const acc = this.v1.set(0, 0, 0);
    // Gravidade: estrela + corpo mais próximo
    for (const b of this.bodies) {
      if (b.kind !== 'star' && b.kind !== 'planet' && b.kind !== 'moon') continue;
      const dv = this.v3.subVectors(b.pos, s.P);
      const d2 = dv.lengthSq();
      const GM = b.kind === 'star' ? (b.ref.type.mass || 1) * 1.33e20 : 9.81 * b.r * b.r * (b.kind === 'moon' ? 0.2 : 1);
      if (d2 > 1) acc.addScaledVector(dv.normalize(), Math.min(GM / d2, 200));
    }
    const eff = sh.fuel > 0 ? 1 : 0.4;
    s.throttle = c.thrust ? 1 : 0;
    s.boosting = c.boost && sh.fuel > 0;
    if (c.thrust) {
      acc.addScaledVector(this.f, (s.boosting ? FL.BOOST * 2.2 : FL.ACC * 1.5) * eff * (st.accel ? st.accel / 255 : 1));
      sh.fuel = Math.max(0, sh.fuel - (s.boosting ? 0.5 : 0.08) * dt);
    }
    const spd = s.V.length();
    if (c.brake && spd > 0.5) {
      acc.addScaledVector(s.V, -Math.min(FL.RETRO * 2 * eff, spd / dt) / spd);
      sh.fuel = Math.max(0, sh.fuel - 0.05 * dt);
    }
    // Assistente: anula a deriva lateral (RCS)
    if (Flight.assist && !c.brake && spd > 1) {
      const side = this.v2.copy(s.V).addScaledVector(this.f, -s.V.dot(this.f));
      const sl = side.length();
      if (sl > 0.1) acc.addScaledVector(side, -Math.min(14, sl * 1.2) / sl);
    }
    s.V.addScaledVector(acc, dt);
    s.P.addScaledVector(s.V, dt);
    s.gload = lerp(s.gload, acc.length() / 9.81, 1 - Math.exp(-dt * 4));
    s.heat = 0;
    Sfx.setEngine(clamp(0.2 + s.throttle * 0.8, 0, 1), s.boosting);
    // Colisão com corpos sólidos e estações
    for (const b of this.bodies) {
      if (b.kind === 'field' || b.kind === 'wormhole') continue;
      const rr = b.kind === 'station' ? 700 : b.kind === 'star' ? b.r * 1.02 : b.r;
      const dv = this.v3.subVectors(s.P, b.pos);
      const d = dv.length();
      if (d < rr + 10) {
        const n = dv.divideScalar(d || 1);
        const vn = s.V.dot(n);
        s.P.copy(b.pos).addScaledVector(n, rr + 10);
        if (vn < 0) {
          s.V.addScaledVector(n, -vn * 1.5);
          if (-vn > 40 && b.kind !== 'star') { hurt((-vn - 40) * 0.2, `Colidiu com ${b.name}.`); Sfx.bump(); }
        }
      }
    }
    // Asteroides
    if (this.fields.length) {
      for (const a of this.sec.asteroids) {
        if (!a.p3) continue;
        const f = this.fields[a.field];
        const ax = f.center.x + a.p3[0], ay = f.center.y + a.p3[1], az = f.center.z + a.p3[2];
        const dx = s.P.x - ax, dy = s.P.y - ay, dz = s.P.z - az, d = Math.hypot(dx, dy, dz), rr = a.r * AST_K + 12;
        if (d < rr && d > 0) {
          const n = this.v3.set(dx / d, dy / d, dz / d);
          const vn = s.V.dot(n);
          s.P.set(ax, ay, az).addScaledVector(n, rr);
          if (vn < 0) { s.V.addScaledVector(n, -vn * 1.4); if (-vn > 25) { hurt((-vn - 25) * 0.25, 'Colidiu com um asteroide.'); Sfx.bump(); } }
        }
      }
    }
  },

  updateHazards(dt, nm) {
    const s = this.s, sh = G.S.ship, st = G.stats;
    let heatIn = 0;
    const star = this.bodies.find(b => b.kind === 'star');
    if (star && !star.ref.type.blackhole) {
      const d = s.P.distanceTo(star.pos) - star.r;
      const zone = star.r * 4;
      if (d < zone) {
        const k = 1 - d / zone;
        heatIn = k * k * (star.ref.type.pulsar ? 90 : 46);
        if (!star.ref.type.pulsar && k > 0.25) {
          sh.fuel = Math.min(st.fuelMax, sh.fuel + k * 9 * dt);
          if (!G.hints.has('scoop')) { G.hints.add('scoop'); UI.toast('Coletando combustível da coroa estelar. Fique de olho no calor.', 'info'); }
        }
      }
      if (d < 0) hurt(60 * dt, `Incinerada na fotosfera de ${star.ref.name}.`);
    } else if (star && star.ref.type.blackhole) {
      const d = s.P.distanceTo(star.pos);
      if (d < star.r * 3) {
        hurt(G.stats.hullMax * 0.3, 'Esmagada pelas forças de maré de um buraco negro.');
        const r = makeRng(hash32(G.S.seed, this.sec.sx, this.sec.sy, Math.floor(G.S.time)));
        let jx = 0, jy = 0;
        while (Math.hypot(jx, jy) < 4) { jx = r.int(-9, 9); jy = r.int(-9, 9); }
        if (G.mode === 'play') this.arriveSystem(this.sec.sx + jx, this.sec.sy + jy, this.v1.set(jx, 0, jy).normalize().clone());
      }
    }
    sh.heat = clamp(sh.heat + (heatIn - st.cooling) * dt, 0, 120);
    if (sh.heat > 100) hurt((sh.heat - 100) * 0.4 * dt + 5 * dt, 'O casco derreteu de tanto calor.');
    void nm;
  },

  // ---- Laser de mineração ----
  updateLaser(dt, c) {
    const s = this.s, sh = G.S.ship, st = G.stats;
    const on = G.input.laser && sh.energy > 1 && !s.warp.on;
    this.laserOn = on;
    this.laserLen = 0;
    if (!on) { Sfx.setLaser(false); return; }
    sh.energy = Math.max(0, sh.energy - 16 * dt);
    this.axes();
    const o = this.v1.copy(s.P).addScaledVector(this.f, 10);
    const range = st.laserRange * 10;
    let best = range, hit = null;
    const ray = (cx, cy, cz, r) => {
      const ox = cx - o.x, oy = cy - o.y, oz = cz - o.z;
      const t = ox * this.f.x + oy * this.f.y + oz * this.f.z;
      if (t < 0 || t > best) return -1;
      const d2 = ox * ox + oy * oy + oz * oz - t * t;
      return d2 < r * r ? t - Math.sqrt(r * r - d2) : -1;
    };
    for (const a of this.sec.asteroids) {
      if (!a.p3) continue;
      const f = this.fields[a.field];
      const t = ray(f.center.x + a.p3[0], f.center.y + a.p3[1], f.center.z + a.p3[2], a.r * AST_K * 0.9);
      if (t >= 0 && t < best) { best = t; hit = a; }
    }
    for (const d of this.drones) {
      const t = ray(d.p3[0], d.p3[1], d.p3[2], 30);
      if (t >= 0 && t < best) { best = t; hit = d; }
    }
    this.laserLen = best;
    this.laserHitOn = !!hit;
    if (hit) {
      const hp = this.v2.copy(o).addScaledVector(this.f, best);
      if (Math.random() < 0.7) this.spark(hp, randDir(this.v3).multiplyScalar(60 + Math.random() * 120), 0.4, [1, 0.8, 0.5]);
      if (hit.kind === 'asteroid') {
        hit.hp -= st.laserDps * dt;
        hit.flash = 0.05;
        if (hit.hp <= 0) this.breakAsteroid(hit);
      } else {
        hit.hp -= st.laserDps * 1.1 * dt;
        hit.flash = 0.05;
        hit.state = 'chase';
        if (hit.hp <= 0) this.killDrone(hit);
      }
    }
    Sfx.setLaser(true, !!hit);
    void c;
  },

  astPos(a, out) {
    const f = this.fields[a.field];
    return out.set(f.center.x + a.p3[0], f.center.y + a.p3[1], f.center.z + a.p3[2]);
  },

  breakAsteroid(a) {
    const sec = this.sec;
    const i = sec.asteroids.indexOf(a);
    if (i >= 0) sec.asteroids.splice(i, 1);
    const p = this.astPos(a, new THREE.Vector3());
    const col = hexToRgb(ORES[a.ore].color).map(v => v / 255);
    for (let k = 0; k < 40; k++) this.spark(p, randDir(this.v3).multiplyScalar(40 + Math.random() * 220), 1 + Math.random(), col);
    Sfx.explosion(false);
    G.S.stats.mined++;
    if (a.r > 26) {
      const n = a.r > 40 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const r = a.r * 0.55;
        const off = randDir(new THREE.Vector3()).multiplyScalar(r * AST_K);
        const shape = new Float32Array(9);
        for (let j = 0; j < 9; j++) shape[j] = 0.7 + Math.random() * 0.4;
        sec.asteroids.push({
          kind: 'asteroid', x: a.x, y: a.y, vx: 0, vy: 0, r, ore: a.ore, hp: r * 1.3, maxHp: r * 1.3, rot: 0, rotV: 0, shape, flash: 0,
          p3: [a.p3[0] + off.x, a.p3[1] + off.y, a.p3[2] + off.z], spin3: [Math.random() * TAU, Math.random() * TAU, (Math.random() - 0.5) * 0.4], field: a.field,
        });
      }
    }
    const drops = Math.max(1, Math.round(a.r / 15));
    for (let k = 0; k < drops; k++) this.pickups.push({ P: p.clone(), V: randDir(new THREE.Vector3()).multiplyScalar(20 + Math.random() * 40), ore: a.ore, life: 90 });
  },

  killDrone(d) {
    const sec = this.sec;
    const i = sec.drones.indexOf(d);
    if (i >= 0) sec.drones.splice(i, 1);
    const j = this.drones.indexOf(d);
    if (j >= 0) this.drones.splice(j, 1);
    if (d.mesh3) { this.sysG.remove(d.mesh3.g); d.mesh3 = null; }
    const p = new THREE.Vector3().fromArray(d.p3);
    for (let k = 0; k < 50; k++) this.spark(p, randDir(this.v3).multiplyScalar(60 + Math.random() * 260), 1.2, d.elite ? [1, 0.7, 0.3] : [1, 0.4, 0.3]);
    Sfx.explosion(false);
    G.S.stats.drones++;
    this.pickups.push({ P: p.clone(), V: new THREE.Vector3(), ore: d.elite ? 'platina' : 'sucata', life: 90 });
    if (typeof Missions !== 'undefined') Missions.onDroneKilled(d);
  },

  // ---- Scan ----
  updateScan(dt) {
    const s = this.s, st = G.stats;
    let tgt = null;
    const cand = s.target && s.target.scanR && !G.S.scanned[s.target.ref.id] ? [s.target] : this.bodies.filter(b => b.scanR && !G.S.scanned[b.ref.id]);
    let bd = Infinity;
    for (const b of cand) {
      const d = s.P.distanceTo(b.pos);
      if (d < b.scanR * (st.scanRange / 530) && d < bd) { bd = d; tgt = b; }
    }
    G.scan.target = tgt ? tgt.ref : null;
    s.scanT = tgt;
    const scanning = !!tgt && G.input.scan && !s.warp.on;
    G.scanning = scanning;
    if (!scanning) { G.scan.progress = Math.max(0, G.scan.progress - dt); Sfx.setScan(false, 0); return; }
    G.scan.progress += dt / st.scanTime;
    Sfx.setScan(true, G.scan.progress);
    if (G.scan.progress >= 1) {
      G.scan.progress = 0;
      completeScan(tgt.ref);
    }
  },

  // ---- Drones sentinela ----
  updateDrones(dt) {
    const s = this.s, P = s.P;
    for (const d of this.drones) {
      const pos = this.v1.fromArray(d.p3);
      const to = this.v2.subVectors(P, pos);
      const dist = to.length();
      if (d.state !== 'chase' && dist < 6000) d.state = 'chase';
      if (d.state === 'chase' && dist > 15000) d.state = 'idle';
      const v = this.v3.fromArray(d.v3);
      if (d.state === 'chase') {
        const want = to.normalize().multiplyScalar(dist > 900 ? 320 + (d.speed - 230) : -60);
        v.lerp(want.add(this.v4.copy(s.V).multiplyScalar(0.6)), 1 - Math.exp(-dt * 1.2));
        d.fireCd -= dt;
        if (d.fireCd <= 0 && dist < 3500 && !s.warp.on) {
          d.fireCd = 1.1 + Math.random() * 0.8;
          const lead = this.v4.copy(P).addScaledVector(s.V, dist / 1600).sub(pos).normalize();
          this.bolts.push({ P: pos.clone(), V: lead.multiplyScalar(1600).add(v.clone()), life: 3, dmg: d.dmg });
          Sfx.zap?.();
        }
      } else {
        const anc = this.v4.fromArray(d.a3);
        const back = anc.sub(pos);
        v.lerp(back.multiplyScalar(0.02), 1 - Math.exp(-dt * 0.5));
      }
      pos.addScaledVector(v, dt);
      pos.toArray(d.p3);
      v.toArray(d.v3);
      d.flash = Math.max(0, (d.flash || 0) - dt);
    }
  },

  updateBolts(dt) {
    const s = this.s;
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      b.P.addScaledVector(b.V, dt);
      if (b.P.distanceTo(s.P) < 28) { hurt(b.dmg, 'Abatida por drones sentinela.'); this.bolts.splice(i, 1); continue; }
      if (b.life <= 0) this.bolts.splice(i, 1);
    }
  },

  updatePickups(dt) {
    const s = this.s;
    const full = cargoCount() >= G.stats.cargoMax;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.life -= dt;
      const to = this.v1.subVectors(s.P, p.P);
      const d = to.length();
      if (!full && d < 900) p.V.addScaledVector(to.normalize(), (40000 / Math.max(60, d)) * dt);
      p.V.multiplyScalar(Math.exp(-1.2 * dt));
      p.P.addScaledVector(p.V, dt);
      if (d < 45 && !full) {
        G.S.cargo[p.ore] = (G.S.cargo[p.ore] || 0) + 1;
        this.pickups.splice(i, 1);
        Sfx.pickup();
        UI.pickupToast(p.ore);
        continue;
      }
      if (d < 80 && full && !G.hints.has('full')) { G.hints.add('full'); UI.toast('Porão cheio. Venda minérios em um posto ou melhore o porão.', 'bad'); }
      if (p.life <= 0) this.pickups.splice(i, 1);
    }
    if (!full) G.hints.delete('full');
  },

  spark(P, V, life, col) {
    if (this.parts.length > 1300) this.parts.shift();
    this.parts.push({ P: P.clone(), V: V.clone(), life, max: life, col });
  },

  updateParts(dt) {
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      p.P.addScaledVector(p.V, dt);
      if (p.life <= 0) this.parts.splice(i, 1);
    }
  },

  // ---- Elevador espacial ----
  elevatorDialog(eb) {
    const S = G.S, st = G.stats, p = eb.planetB.ref;
    const need = Math.max(0, Math.floor(st.fuelMax - S.ship.fuel));
    const cost = Math.ceil(need * ELEV_FUEL_PRICE);
    this.s.V.set(0, 0, 0);
    UI.dialog({
      kicker: p.civName, title: eb.name,
      body: `<p>${escapeHtml(eb.ref.greet)}</p><p class="muted">O cabo desce ${fmtInt(ANCHOR_ALT / 1000)} km até a base na superfície de ${escapeHtml(p.name)}, sem combustível e sem o calor da reentrada.${p.civ >= 3 ? ' A base tem uma catapulta eletromagnética para voltar à órbita de graça, e o impulso dela barateia o próximo salto.' : ''}</p>`,
      buttons: [
        { label: `Descer pelo elevador`, primary: true, action: () => this.startElevator(eb, -1) },
        { label: need ? `Abastecer (${fmtInt(cost)} cr)` : 'Tanque cheio', action: () => {
          if (!need) return;
          if (S.credits < cost) return UI.toast('Créditos insuficientes.', 'bad');
          S.credits -= cost; S.ship.fuel = st.fuelMax; Sfx.buy();
          UI.toast(`Tanque cheio por ${fmtInt(cost)} créditos (preço de colônia).`, 'ok');
        } },
        { label: 'Mercado e oficina', action: () => UI.openStation(eb.ref) },
        { label: 'Ficar em órbita' },
      ],
    });
  },

  startElevator(eb, dir, alt) {
    const s = this.s;
    this.dropWarp();
    s.elev = { b: eb.planetB, eb, nT: eb.nT, dir, alt: alt ?? ANCHOR_ALT - 600, v: 0 };
    Sfx.dock();
    UI.toast(dir < 0 ? `Cabine acoplada. Descendo para ${eb.planetB.ref.name}…` : 'Subindo para o terminal orbital…', 'info');
  },

  updateElevator(dt, c) {
    const s = this.s, E = s.elev, b = E.b, nT = E.nT;
    const boost = c.thrust ? 3 : 1;
    const vt = clamp(E.alt * 0.045 + 150, 150, 3500) * boost;
    E.v += (vt - E.v) * (1 - Math.exp(-dt * 1.5));
    E.alt += E.dir * E.v * dt;
    const tan = this.v1.set(0, 1, 0).cross(nT).normalize();
    const side = this.v2.crossVectors(tan, nT).normalize();
    // a cabine corre ao lado do cabo (14 m), não dentro dele
    s.P.copy(b.pos).addScaledVector(nT, b.r + E.alt).addScaledVector(side, 14);
    s.V.copy(nT).multiplyScalar(E.dir * E.v);
    Flight.orient(s.Q, tan, nT);
    s.W.set(0, 0, 0);
    Sfx.setEngine(0.25, false);
    if (E.dir < 0 && E.alt <= LAND_HANDOFF) {
      s.elev = null;
      this.handToSurface(b, { nT });
    } else if (E.dir > 0 && E.alt >= ANCHOR_ALT - 600) {
      s.elev = null;
      s.V.set(0, 0, 0);
      s.P.copy(E.eb.pos).addScaledVector(tan, 1500);
      Flight.orient(s.Q, tan, nT);
      s.camOff = null;
      UI.toast(`Chegada ao ${E.eb.name}. Bom voo!`, 'ok');
      writeSave();
    }
  },

  // ---- Transições ----
  handToSurface(b, elevator) {
    this.handing = true;
    const s = this.s, p = b.ref;
    const dirPF = this.v1.subVectors(s.P, b.pos).normalize().clone();
    const sunPF = b.pos.clone().negate().normalize();
    const arr = {
      dirPF, tanPF: s.V.clone().normalize(), sunPF, globeQ: b.globeQ.clone(),
      state: { P: s.P.clone().sub(b.pos).multiplyScalar(PR / b.r), V: s.V.clone(), Q: s.Q.clone() },
      elevator: elevator || null, nT: b.nT || null,
    };
    [p.x, p.y] = [this.origin.x + b.pos.x / ORBIT_K, this.origin.y + b.pos.z / ORBIT_K];
    Fade.request(() => {
      this.stop();
      this.handing = false;
      G.S.scanned[p.id] = G.S.scanned[p.id] || false;
      Surface.enter(p, arr);
    });
  },

  // Volta do voo planetário: o estado do planeta vira estado do sistema
  resumeFromSurface(p, P, V, Q, elevUp) {
    this.init();
    if (!this.sec || this.sec.planets.indexOf(p) < 0) {
      const [sx, sy] = G.world.sectorOf(p.star.x, p.star.y);
      if (!this.s) this.start();
      this.enterSystem(sx, sy);
    }
    const b = this.bodies.find(x => x.ref === p);
    const s = this.s;
    s.P.copy(P).multiplyScalar(b.r / PR).add(b.pos);
    s.V.copy(V);
    s.Q.copy(Q);
    s.W.set(0, 0, 0);
    s.camOff = null;
    s.warp.on = false; s.warp.spool = 0; s.warp.speed = 0;
    this.active = true;
    Flight.active = true;
    if (elevUp) {
      const eb = this.bodies.find(x => x.kind === 'elevator' && x.planetB === b);
      if (eb) this.startElevator(eb, +1, s.P.distanceTo(b.pos) - b.r);
    }
    this.sync();
  },

  // ---- Quadro ----
  render(dt, time) {
    const s = this.s, cam = this.camera, O = s.P;
    this.axes();

    // Corpos: perto em escala real, longe em espaço escalado
    let atmoB = null, atmoD = Infinity;
    for (const b of this.bodies) {
      if (!b.mesh) continue;
      const rel = this.v1.subVectors(b.pos, O);
      const d = rel.length();
      const surf = d - b.r;
      const base = b.unit ? b.r : (b.scale || 1);
      if (surf < NEAR_FIELD) {
        b.mesh.position.copy(rel);
        b.mesh.scale.setScalar(base);
        b.k = 1;
        this.setDepth(b, true, 0);
      } else {
        const dd = NEAR_FIELD * (1 + Math.log(d / NEAR_FIELD) * 0.25);
        const k = dd / d;
        b.mesh.position.copy(rel).multiplyScalar(k);
        b.mesh.scale.setScalar(base * k);
        b.k = k;
        this.setDepth(b, false, -2 - Math.log10(d));
      }
      if (b.kind === 'planet') {
        if (b.needMap) {
          const m = Tex.get(b.ref.id, () => planetMapJob(b.ref));
          if (m) {
            b.needMap = false;
            const t = new THREE.CanvasTexture(m.map); t.anisotropy = 8;
            b.mat.uniforms.map.value = t; b.mat.uniforms.hasMap.value = 1;
            if (b.cloudMat && m.clouds) { b.cloudMat.uniforms.cmap.value = new THREE.CanvasTexture(m.clouds); b.cloudMat.uniforms.hasMap.value = 1; }
          }
        }
        const sd = this.v2.copy(b.pos).negate().normalize();
        b.mat.uniforms.sunDir.value.copy(sd);
        if (b.cloudMat) {
          const cu = b.cloudMat.uniforms;
          cu.sunDir.value.copy(sd); cu.time.value = time;
          cu.planetC.value.copy(b.mesh.position); cu.Rc.value = (b.r + GLOBE_CLOUD) * b.k;
          b.cloudMat.visible = surf < NEAR_FIELD * 4;
        }
        if (b.ringMat) { b.ringMat.uniforms.sunDir.value.copy(sd); b.ringMat.uniforms.planetC.value.copy(b.mesh.position); b.ringMat.uniforms.R.value = b.r * b.k; }
        if (b.atmo.density > 0 && surf < atmoD && surf < NEAR_FIELD * 3) { atmoD = surf; atmoB = b; }
      }
      if (b.kind === 'elevator' && b.climbers) {
        b.beaconMat.uniforms.time.value = time;
        // uma viagem inteira leva uns 8 minutos (≈ 330 m/s)
        for (const c of b.climbers) {
          let t = (time / 480 + c.off) % 1;
          if (c.dir < 0) t = 1 - t;
          c.g.position.y = -60 - t * (b.cabLen - 120);
        }
      }
      if (b.kind === 'star' && b.starMat) { b.starMat.uniforms.time.value = time; b.haloMat.uniforms.time.value = time; }
      if (b.kind === 'station' && b.it) {
        if (b.it.spin) b.it.spin.rotation.y += dt * 0.05;
        if (b.it.spin2) b.it.spin2.rotation.y -= dt * 0.03;
      }
    }

    // Sol
    const sunDir = this.v3.copy(O).negate().normalize();
    if (!this.bodies.some(b => b.kind === 'star')) sunDir.set(0.4, 0.6, 0.3).normalize();
    this.sun.position.copy(sunDir).multiplyScalar(5000);
    this.sun.target.position.set(0, 0, 0);
    this.sun.color.copy(this.sunColor);
    this.sun.intensity = 3.1;

    // Nave e efeitos
    this.ship.position.set(0, 0, 0);
    this.ship.quaternion.copy(s.Q);
    const M = this.model;
    const pw = s.warp.on ? 1.6 : s.throttle * (s.boosting ? 1.7 : 1) + 0.06;
    M.plumeMat.uniforms.power.value = lerp(M.plumeMat.uniforms.power.value, pw, 1 - Math.exp(-dt * 10));
    M.plumeMat.uniforms.time.value = time;
    M.plumeMat.uniforms.col.value.set(s.warp.on ? 0.55 : 0.45, s.warp.on ? 0.6 : 0.8, 1.0);
    for (let i = 0; i < M.plumes.length; i += 2) {
      M.plumes[i].scale.set((s.boosting || s.warp.on ? 18 : 9) * (0.3 + M.plumeMat.uniforms.power.value), 1, 1);
      M.plumes[i + 1].material.opacity = clamp(M.plumeMat.uniforms.power.value * 0.9, 0, 1);
    }
    for (const vg of M.vtolGlows) vg.material.opacity = 0;
    M.fx.position.set(0, 0, 0);
    M.fx.quaternion.copy(s.Q);
    M.plasmaG.visible = false;
    M.plasmaLight.intensity = 0;
    const ud = M.root.userData;
    if (ud.dish) ud.dish.rotation.y += dt * (G.scanning ? 7 : 0.8);
    const blink = Math.sin(time * 5) > 0;
    for (const n of ud.navs || []) n.visible = blink;
    if (ud.strobe) ud.strobe.visible = (time % 1.2) < 0.06;
    if (ud.spot) ud.spot.intensity = 0;

    // Asteroides
    {
      const im = this.astMesh, m4 = R3.m4, q = R3.q, e = R3.e, sc = R3.s3, col = R3.col;
      let n = 0;
      for (const a of this.sec.asteroids) {
        if (!a.p3 || n >= im.instanceMatrix.count) continue;
        const f = this.fields[a.field];
        const x = f.center.x + a.p3[0] - O.x, y = f.center.y + a.p3[1] - O.y, z = f.center.z + a.p3[2] - O.z;
        if (x * x + y * y + z * z > 1.2e11) continue; // ~350 km
        const sp = a.spin3;
        e.set(sp[0] + time * sp[2], sp[1] + time * sp[2] * 0.7, 0);
        q.setFromEuler(e);
        const r = a.r * AST_K;
        sc.set(r, r, r);
        m4.compose(this.v4.set(x, y, z), q, sc);
        im.setMatrixAt(n, m4);
        const oc = a.c3 || (a.c3 = hexToRgb(ORES[a.ore].color));
        col.setRGB(0.42 + (oc[0] / 255) * 0.35, 0.4 + (oc[1] / 255) * 0.35, 0.38 + (oc[2] / 255) * 0.35);
        if (a.flash > 0) { col.setRGB(1.5, 1.2, 0.9); a.flash -= dt; }
        im.setColorAt(n, col);
        n++;
      }
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }

    // Drones
    for (const d of this.drones) {
      if (!d.mesh3) continue;
      d.mesh3.g.position.set(d.p3[0] - O.x, d.p3[1] - O.y, d.p3[2] - O.z);
      d.mesh3.g.lookAt(0, 0, 0);
      if (d.mesh3.mat) d.mesh3.mat.emissive?.setRGB(d.flash > 0 ? 2 : 0.4, 0.05, 0.05);
    }

    // Laser
    this.laser.visible = !!this.laserOn;
    this.laserHit.visible = !!(this.laserOn && this.laserHitOn);
    if (this.laserOn) {
      const o = this.v1.copy(this.f).multiplyScalar(10);
      this.laser.position.copy(o);
      this.laser.quaternion.setFromUnitVectors(this.v2.set(1, 0, 0), this.f);
      this.laser.scale.set(this.laserLen, 0.9 + Math.random() * 0.5, 0.9 + Math.random() * 0.5);
      this.laserHit.position.copy(o).addScaledVector(this.f, this.laserLen);
      this.laserHit.scale.setScalar(9 + Math.random() * 6);
    }

    // Partículas, tiros e minério
    {
      const pa = this.pts.geometry.attributes.position, ca = this.pts.geometry.attributes.color;
      let n = 0;
      for (const p of this.parts) {
        if (n >= pa.count) break;
        pa.setXYZ(n, p.P.x - O.x, p.P.y - O.y, p.P.z - O.z);
        const k = p.life / p.max;
        ca.setXYZ(n, p.col[0] * k * 3, p.col[1] * k * 3, p.col[2] * k * 3);
        n++;
      }
      for (const b of this.bolts) {
        if (n >= pa.count) break;
        pa.setXYZ(n, b.P.x - O.x, b.P.y - O.y, b.P.z - O.z);
        ca.setXYZ(n, 4, 0.6, 0.4);
        n++;
      }
      this.pts.geometry.setDrawRange(0, n);
      pa.needsUpdate = ca.needsUpdate = true;
      const pp = this.pickPts.geometry.attributes.position, pc = this.pickPts.geometry.attributes.color;
      let m = 0;
      for (const p of this.pickups) {
        if (m >= pp.count) break;
        pp.setXYZ(m, p.P.x - O.x, p.P.y - O.y, p.P.z - O.z);
        const oc = hexToRgb(ORES[p.ore]?.color || '#ffffff');
        pc.setXYZ(m, oc[0] / 255 * 2.5, oc[1] / 255 * 2.5, oc[2] / 255 * 2.5);
        m++;
      }
      this.pickPts.geometry.setDrawRange(0, m);
      pp.needsUpdate = pc.needsUpdate = true;
    }

    // Riscos de dobra e túnel de salto
    {
      const w = s.warp, J = s.jump;
      const tunnel = J && J.tunnel ? Math.min(1, J.tunnel / 0.6) : 0;
      const k = Math.max(w.on ? clamp(Math.log10(Math.max(w.speed, 1) / 3000) / 5, 0.15, 1) : 0, tunnel, J ? Math.min(0.4, J.t / 12) : 0);
      this.streaks.material.opacity = k * 0.9;
      if (k > 0.01) {
        const pa = this.streaks.geometry.attributes.position;
        const len = 40 + k * 900;
        const fw = this.f, up = this.u, rt = this.r;
        this.streakT = ((this.streakT || 0) + dt * (0.6 + k * 4)) % 1;
        this.streakSeed.forEach((sd, i) => {
          const z = ((sd.z + this.streakT) % 1) * 1800 - 600;
          const rad = 60 + Math.abs(sd.x) * 260;
          const ang = sd.y * Math.PI;
          const bx = Math.cos(ang) * rad, by = Math.sin(ang) * rad;
          const p0 = this.v1.copy(fw).multiplyScalar(z).addScaledVector(up, by).addScaledVector(rt, bx);
          pa.setXYZ(i * 2, p0.x, p0.y, p0.z);
          p0.addScaledVector(fw, -len);
          pa.setXYZ(i * 2 + 1, p0.x, p0.y, p0.z);
        });
        pa.needsUpdate = true;
      }
    }

    // Câmera de perseguição / cabine
    const nm = this.nearestMass();
    if (Flight.view === 'cockpit' || Surface.view === 'first') {
      cam.position.copy(this.f).multiplyScalar(5.4).addScaledVector(this.u, 1.35);
      cam.up.copy(this.u);
      cam.lookAt(this.v1.copy(cam.position).addScaledVector(this.f, 100));
      this.ship.visible = false;
    } else {
      this.ship.visible = true;
      const D = (24 / clamp(G.cam.targetZoom, 0.45, 1.6)) * 0.75;
      // câmera acima e atrás: a nave fica na parte de baixo da tela e a mira livre
      const want = this.v2.copy(this.f).multiplyScalar(-D).addScaledVector(this.u, D * 0.34);
      if (!s.camOff) s.camOff = want.clone();
      s.camOff.lerp(want, 1 - Math.exp(-dt * 6));
      cam.position.copy(s.camOff);
      cam.up.copy(this.u);
      cam.lookAt(this.v1.copy(this.f).multiplyScalar(160).addScaledVector(this.u, D * 0.2));
    }
    if (s.shake > 0.01) {
      cam.rotation.x += (Math.random() - 0.5) * s.shake * 0.003;
      cam.rotation.y += (Math.random() - 0.5) * s.shake * 0.003;
    }
    const warpK = s.warp.on ? clamp(Math.log10(Math.max(s.warp.speed, 1) / 3000) / 5, 0, 1) : 0;
    const fov = 66 + warpK * 22 + (s.jump && s.jump.tunnel ? 25 : 0);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = lerp(cam.fov, fov, 1 - Math.exp(-dt * 3)); }
    const w = window.innerWidth, h = window.innerHeight;
    cam.aspect = w / h;
    cam.near = clamp(nm.d * 0.0005, 0.6, 5);
    cam.far = 2e7;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.stars.position.copy(cam.position);
    this.starMat.uniforms.time.value = time;

    // Atmosfera do planeta mais próximo (mesma física do voo planetário)
    let atmo = null;
    if (atmoB && atmoB.k === 1) {
      const A = atmoB.atmo, sr = this.sunColor.clone().multiplyScalar(10);
      atmo = {
        planetC: atmoB.mesh.position.clone(), R: atmoB.r, Ra: atmoB.r + ATMO_H, betaR: A.betaR, betaM: A.betaM, mieTint: A.mieTint,
        HR: A.HR, HM: A.HM, mieG: A.mieG, sunDir: this.v3.copy(atmoB.pos).negate().normalize().clone(),
        sunRad: [sr.r, sr.g, sr.b], sunCos: 0.99985, density: A.density,
      };
    }
    // Adaptação do olho: perto da estrela, com o disco enchendo a tela, a exposição cai
    const stB = this.bodies.find(b => b.kind === 'star');
    let expo = 0.85;
    if (stB && !stB.ref.type.blackhole) {
      const as = Math.asin(Math.min(1, stB.r / Math.max(O.length(), stB.r)));
      const fwd = this.v2.set(0, 0, -1).applyQuaternion(cam.quaternion);
      const facing = smooth(clamp((fwd.dot(this.v4.copy(O).negate().normalize()) - Math.cos(as + 0.9)) / 0.6, 0, 1));
      expo = lerp(0.85, clamp(0.85 / (1 + (as / 0.05) ** 2 * 3), 0.02, 0.85), facing);
    }
    this.expo = lerp(this.expo ?? expo, expo, 1 - Math.exp(-dt * 2.5));
    this.wb = this.wbCol ? Post.wbFor(this.wbCol, this.wb) : null;
    Post.render(this.scene, cam, atmo, { exposure: this.expo, bloom: 0.45, heat: 0, time, flash: G.flash * 0.3, sun: this.sunGlare(cam, O), wb: this.wb });
    this.drawHud(time);
  },

  // Onde o sol está na tela e quanto dele aparece (planetas e luas na frente o cobrem)
  sunGlare(cam, O) {
    const st = this.bodies.find(b => b.kind === 'star');
    if (!st || st.ref.type.blackhole || !this.starLin) return null;
    const d = O.length();
    if (d < st.r * 1.02) return null;
    const dir = this.v4.copy(O).negate().divideScalar(d);
    const fwd = this.v2.set(0, 0, -1).applyQuaternion(cam.quaternion);
    if (dir.dot(fwd) < 0.05) return null;
    const as = Math.max(Math.asin(Math.min(1, st.r / d)), 0.0015);
    let vis = 1;
    for (const b of this.bodies) {
      if (b.kind !== 'planet' && b.kind !== 'moon') continue;
      const rel = this.v1.subVectors(b.pos, O);
      const bd = rel.length();
      if (bd > d || bd < b.r) continue;
      const sep = Math.acos(clamp(rel.dot(dir) / bd, -1, 1));
      const rb = Math.asin(Math.min(1, (b.r + (b.atmo && b.atmo.density > 0.05 ? ATMO_H * 0.5 : 0)) / bd));
      vis *= clamp((sep - rb + as) / (2 * as), 0, 1);
      if (vis <= 0) return null;
    }
    const p = this.v1.copy(cam.position).addScaledVector(dir, 1e6).project(cam);
    const uv = [p.x * 0.5 + 0.5, p.y * 0.5 + 0.5];
    const off = Math.max(Math.abs(p.x), Math.abs(p.y));
    vis *= 1 - smooth(clamp((off - 1) / 0.6, 0, 1));
    if (vis <= 0.001) return null;
    // de perto o disco já ocupa a tela: o brilho na lente diminui
    vis /= 1 + (as / 0.04) ** 2;
    const c = this.starLin, w = 0.55, k = 1.4;
    return { uv, vis, col: [lerp(c.r, 1, w) * k, lerp(c.g, 1, w) * k, lerp(c.b, 1, w) * k], size: clamp(Math.sqrt(as / 0.004), 0.6, 1.5) };
  },

  setDepth(b, real, order) {
    if (b.real === real && b.order === order) return;
    b.real = real;
    b.order = order;
    for (const m of b.mats || []) {
      if (m.transparent && m.blending === THREE.AdditiveBlending) continue;
      m.depthTest = real;
      m.depthWrite = real && !m.transparent;
    }
    b.mesh.traverse(o => { o.renderOrder = real ? (o.userData.ro0 ?? (o.userData.ro0 = o.renderOrder)) : order + (o.userData.ro0 ?? (o.userData.ro0 = o.renderOrder)) * 0.01; });
  },

  // ---- Painel (HUD) ----
  drawHud(time) {
    const x = R3.octx, W = R3.W, H = R3.H, dpr = R3.dpr, s = this.s, cam = this.camera;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, W, H);
    const O = s.P;
    const v = this.v1;
    const proj = (dx, dy, dz) => {
      v.set(dx, dy, dz).applyMatrix4(cam.matrixWorldInverse);
      const behind = v.z > 0;
      v.applyMatrix4(cam.projectionMatrix);
      return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, behind };
    };
    const amber = 'rgba(255,181,71,0.95)', cyan = 'rgba(111,227,255,0.92)', violet = 'rgba(180,140,255,0.95)';
    x.font = `500 ${11 * dpr}px "IBM Plex Mono", ui-monospace, monospace`;
    x.textAlign = 'center';
    x.textBaseline = 'top';
    const pad = 40 * dpr;

    // Marcadores dos corpos
    for (const b of this.bodies) {
      if (b.noTarget) continue;
      const rel = this.v2.subVectors(b.pos, O);
      const d = rel.length();
      const dir = rel.divideScalar(d);
      const p = proj(dir.x * 1000, dir.y * 1000, dir.z * 1000);
      const isT = b === s.target;
      const scanned = b.ref && G.S.scanned[b.ref.id];
      const color = isT ? amber : b.kind === 'monolith' ? violet : b.kind === 'station' ? 'rgba(123,227,160,0.95)' : scanned || !b.scanR ? 'rgba(220,228,242,0.8)' : cyan;
      const inside = !p.behind && p.x > pad && p.x < W - pad && p.y > pad && p.y < H - pad;
      if (inside) {
        const r = (isT ? 9 : 5) * dpr;
        x.strokeStyle = color;
        x.lineWidth = (isT ? 2 : 1.4) * dpr;
        if (isT) {
          const k = r * 1.6;
          x.beginPath();
          for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
            x.moveTo(p.x + sx * k, p.y + sy * (k - 6 * dpr)); x.lineTo(p.x + sx * k, p.y + sy * k); x.lineTo(p.x + sx * (k - 6 * dpr), p.y + sy * k);
          }
          x.stroke();
        } else {
          x.beginPath(); x.moveTo(p.x, p.y - r); x.lineTo(p.x + r, p.y); x.lineTo(p.x, p.y + r); x.lineTo(p.x - r, p.y); x.closePath(); x.stroke();
        }
        x.fillStyle = color;
        const important = isT || ['station', 'elevator', 'planet', 'monolith', 'wormhole', 'farol', 'wreck'].includes(b.kind) || (b.scanR && !scanned && d < b.scanR * 3) || d < 2e6;
        if (important) {
          const nm0 = b.kind === 'planet' ? (Nav.bodyName(b) === b.name ? b.name : 'PLANETA') : b.kind === 'elevator' ? `▲ ELEVADOR · ${b.planetB.ref.name}` : b.name;
          const civT = b.kind === 'planet' && b.ref.civ >= 2 ? ' ▲' : '';
          x.fillText(`${nm0.toUpperCase()}${civT} · ${fmtDist(d)}`, p.x, p.y + r + 6 * dpr);
        }
        if (isT && s.scanT === b && G.scan.progress > 0) {
          x.lineWidth = 3 * dpr;
          x.beginPath(); x.arc(p.x, p.y, 20 * dpr, -Math.PI / 2, -Math.PI / 2 + TAU * G.scan.progress); x.stroke();
        }
      } else if (['planet', 'station', 'elevator'].includes(b.kind)) {
        let dx = p.x - W / 2, dy = p.y - H / 2;
        if (p.behind) { dx = -dx; dy = -dy; }
        const ang = Math.atan2(dy, dx);
        const k = Math.min((W / 2 - pad * 0.6) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - pad * 0.6) / Math.abs(Math.sin(ang) || 1e-6));
        x.save();
        x.translate(W / 2 + Math.cos(ang) * k, H / 2 + Math.sin(ang) * k);
        x.rotate(ang);
        x.fillStyle = isT ? amber : b.kind === 'elevator' || (b.ref && b.ref.civ >= 2) ? 'rgba(123,227,160,0.75)' : 'rgba(220,228,242,0.45)';
        const z = isT ? 1 : 0.6;
        x.beginPath(); x.moveTo(14 * dpr * z, 0); x.lineTo(-6 * dpr * z, -9 * dpr * z); x.lineTo(-2 * dpr * z, 0); x.lineTo(-6 * dpr * z, 9 * dpr * z); x.closePath(); x.fill();
        x.restore();
      } else if (isT) {
        let dx = p.x - W / 2, dy = p.y - H / 2;
        if (p.behind) { dx = -dx; dy = -dy; }
        const ang = Math.atan2(dy, dx);
        const k = Math.min((W / 2 - pad) / Math.abs(Math.cos(ang) || 1e-6), (H / 2 - pad) / Math.abs(Math.sin(ang) || 1e-6));
        x.save();
        x.translate(W / 2 + Math.cos(ang) * k, H / 2 + Math.sin(ang) * k);
        x.rotate(ang);
        x.fillStyle = amber;
        x.beginPath(); x.moveTo(14 * dpr, 0); x.lineTo(-6 * dpr, -9 * dpr); x.lineTo(-2 * dpr, 0); x.lineTo(-6 * dpr, 9 * dpr); x.closePath(); x.fill();
        x.restore();
      }
    }

    // Mira e vetor de velocidade
    const bp = proj(this.f.x * 1000, this.f.y * 1000, this.f.z * 1000);
    if (!bp.behind) {
      x.strokeStyle = amber; x.lineWidth = 1.5 * dpr;
      x.beginPath();
      x.moveTo(bp.x - 16 * dpr, bp.y); x.lineTo(bp.x - 6 * dpr, bp.y); x.lineTo(bp.x - 3 * dpr, bp.y + 5 * dpr);
      x.lineTo(bp.x, bp.y); x.lineTo(bp.x + 3 * dpr, bp.y + 5 * dpr); x.lineTo(bp.x + 6 * dpr, bp.y); x.lineTo(bp.x + 16 * dpr, bp.y);
      x.stroke();
    }
    const spd = s.warp.on ? s.warp.speed : s.V.length();
    if (spd > 2 && !s.warp.on) {
      const vd = this.v2.copy(s.V).normalize();
      const fp = proj(vd.x * 1000, vd.y * 1000, vd.z * 1000);
      if (!fp.behind) {
        x.strokeStyle = cyan;
        x.beginPath(); x.arc(fp.x, fp.y, 6 * dpr, 0, TAU); x.stroke();
        x.beginPath(); x.moveTo(fp.x - 14 * dpr, fp.y); x.lineTo(fp.x - 6 * dpr, fp.y); x.moveTo(fp.x + 6 * dpr, fp.y); x.lineTo(fp.x + 14 * dpr, fp.y); x.stroke();
      }
    }
    if (document.pointerLockElement && (Math.abs(Flight.mouse.x) > 0.02 || Math.abs(Flight.mouse.y) > 0.02)) {
      x.strokeStyle = 'rgba(255,255,255,0.3)';
      x.beginPath(); x.arc(W / 2, H / 2, 70 * dpr, 0, TAU); x.stroke();
      x.fillStyle = 'rgba(255,255,255,0.75)';
      x.beginPath(); x.arc(W / 2 + Flight.mouse.x * 70 * dpr, H / 2 + Flight.mouse.y * 70 * dpr, 4 * dpr, 0, TAU); x.fill();
    }

    // Leituras: velocidade e massa mais próxima
    const nm = this.nearestMass();
    const box = (cx, label, val, sub, color, align) => {
      x.textAlign = align;
      x.textBaseline = 'middle';
      const w = 150 * dpr, hh = 54 * dpr, x0 = align === 'right' ? cx - w : cx;
      x.fillStyle = 'rgba(5,8,16,0.55)'; x.fillRect(x0, H / 2 - hh / 2, w, hh);
      x.strokeStyle = color; x.strokeRect(x0, H / 2 - hh / 2, w, hh);
      x.fillStyle = color;
      const tx = align === 'right' ? cx - 10 * dpr : cx + 10 * dpr;
      x.font = `500 ${10 * dpr}px "IBM Plex Mono", monospace`; x.fillText(label, tx, H / 2 - 15 * dpr);
      x.font = `700 ${17 * dpr}px Oxanium, sans-serif`; x.fillText(val, tx, H / 2 + 3 * dpr);
      x.font = `500 ${10 * dpr}px "IBM Plex Mono", monospace`; x.fillText(sub, tx, H / 2 + 19 * dpr);
    };
    box(W * 0.26, s.warp.on ? 'DOBRA' : 'VELOCIDADE', fmtSpeed(spd), s.warp.on ? `potência ${Math.round(s.warp.thr * 100)}%` : `${s.gload.toFixed(1)} G`, s.warp.on ? violet : cyan, 'right');
    const tg = s.target;
    if (tg) {
      const d = O.distanceTo(tg.pos);
      const close = s.warp.on ? spd : s.V.dot(this.v2.subVectors(tg.pos, O).normalize());
      // em dobra a velocidade cresce e cai com a distância das massas: a chegada é quase logarítmica
      const eta = s.warp.on || (Nav.auto && Nav.auto.b === tg && d > 60000) ? Math.log(Math.max(1, d / Nav.dropFor(tg))) / (1.15 * Math.max(0.05, s.warp.thr)) + 4 : d / close;
      box(W * 0.74, `ALVO · ${Nav.bodyName(tg).toUpperCase().slice(0, 16)}`, fmtDist(d), close > 1 ? `chegada ~${fmtTime(eta)}` : 'parado em relação ao alvo', amber, 'left');
    } else if (nm.b) {
      box(W * 0.74, `MAIS PERTO · ${nm.b.name.toUpperCase().slice(0, 14)}`, fmtDist(nm.d), 'T escolhe um alvo', amber, 'left');
    }

    // Estado dos motores
    x.textAlign = 'center';
    x.textBaseline = 'alphabetic';
    x.font = `600 ${11 * dpr}px Oxanium, sans-serif`;
    const yb = H - 96 * dpr;
    const tags = [[Flight.assist ? 'ASSISTENTE ON' : 'ASSISTENTE OFF', Flight.assist ? 'rgba(123,227,160,0.95)' : amber]];
    const ap = Nav.status();
    if (ap) tags.unshift([ap, 'rgba(123,227,160,0.95)']);
    if (s.warp.spool > 0) tags.push([`DOBRA EM ${s.warp.spool.toFixed(1)} s`, violet]);
    else if (s.warp.on) tags.push([`MOTOR DE DOBRA · ${fmtSpeed(spd)}`, violet]);
    const jt = this.jumpTarget();
    if (s.jump) tags.push([s.jump.tunnel ? 'TÚNEL DE DOBRA' : `SALTO EM ${Math.max(0, 5 - s.jump.t).toFixed(1)} s`, violet]);
    else if (jt) tags.push([`B SALTO → ${jt.sx} · ${jt.sy}`, 'rgba(200,210,230,0.85)']);
    if (ap) { x.fillStyle = tags[0][1]; x.font = `700 ${13 * dpr}px Oxanium, sans-serif`; x.fillText(ap, W / 2, H * 0.2); x.font = `600 ${11 * dpr}px Oxanium, sans-serif`; tags.shift(); }
    let tx0 = W / 2 - (tags.length - 1) * 95 * dpr;
    for (const [t, c] of tags) { x.fillStyle = c; x.fillText(t, tx0, yb); tx0 += 190 * dpr; }

    if (s.jump && s.jump.tunnel) {
      const g = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.05, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, 'rgba(255,255,255,0.0)');
      g.addColorStop(0.5, `rgba(120,160,255,${0.25 * Math.min(1, s.jump.tunnel)})`);
      g.addColorStop(1, `rgba(40,20,120,${0.6 * Math.min(1, s.jump.tunnel)})`);
      x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
    if (G.warpFx > 0) { x.fillStyle = `rgba(200,230,255,${Math.min(0.8, G.warpFx * 0.6)})`; x.fillRect(0, 0, W, H); }
    if (G.flash > 0) { x.fillStyle = `rgba(255,60,40,${G.flash * 0.5})`; x.fillRect(0, 0, W, H); }
  },

  prompt(T) {
    const s = this.s;
    if (G.canRescue) return `${T ? '<kbd>Ação</kbd>' : '<kbd>R</kbd>'} Sem combustível: chamar o reboque da Guilda (custa metade dos créditos)`;
    if (s.jump) return s.jump.tunnel ? 'Atravessando o túnel de dobra…' : 'Carregando o salto de dobra… mantenha o rumo';
    if (s.elev) return s.elev.dir < 0 ? 'Descendo pelo cabo do elevador… segure <kbd>W</kbd> para acelerar a cabine' : 'Subindo pelo cabo do elevador… segure <kbd>W</kbd> para acelerar a cabine';
    if (this.nearElev) return `${T ? '<kbd>Ação</kbd>' : '<kbd>F</kbd>'} Atracar no ${escapeHtml(this.nearElev.name)}`;
    if (G.nearStation) {
      const rel = s.V.length();
      return rel < 160 ? `${T ? '<kbd>Ação</kbd>' : '<kbd>F</kbd>'} Atracar em ${escapeHtml(G.nearStation.name)}` : `Reduza a velocidade para atracar em ${escapeHtml(G.nearStation.name)}`;
    }
    if (G.scan.target && !G.S.scanned[G.scan.target.id]) {
      const verb = G.scan.target.kind === 'wreck' ? 'vasculhar os destroços' : G.scan.target.kind === 'monolith' ? 'decifrar o monólito' : 'escanear';
      return G.scanning ? `Escaneando… ${Math.floor(G.scan.progress * 100)}%` : `${T ? 'Segure <kbd>Scan</kbd>' : 'Segure <kbd>E</kbd>'} para ${verb}`;
    }
    if (Nav.auto) return `Piloto automático a caminho de ${escapeHtml(Nav.auto.b ? Nav.bodyName(Nav.auto.b) : Nav.auto.name)} · mexa no manche ou aperte ${T ? '<kbd>Auto</kbd>' : '<kbd>Z</kbd>'} para assumir`;
    if (s.warp.on) return '<kbd>W</kbd>/<kbd>S</kbd> potência da dobra · <kbd>V</kbd> sair da dobra';
    if (!this.hintDone) {
      return T ? '<kbd>Navegar</kbd> escolha um destino e o piloto automático leva você'
        : '<kbd>Tab</kbd> navegação: escolha um destino e o piloto automático leva você · <kbd>Z</kbd> piloto automático até o alvo · <kbd>T</kbd> trocar alvo';
    }
    return null;
  },

  act() {
    const s = this.s;
    if (G.canRescue) return rescue();
    if (this.nearElev && !s.elev) return this.elevatorDialog(this.nearElev);
    if (G.nearStation) {
      if (s.V.length() > 160) return UI.toast('Velocidade alta demais para atracar. Use os retrofoguetes.', 'bad');
      const st = G.nearStation;
      G.S.lastStation = { sx: this.sec.sx, sy: this.sec.sy };
      writeSave();
      Fade.request(() => {
        this.stop();
        Deck.enter(st);
      });
    }
  },
};

function fmtDist(m) {
  if (m < 1000) return `${Math.round(m)} m`;
  if (m < 1e6) return `${(m / 1000).toFixed(m < 1e4 ? 1 : 0)} km`;
  if (m < 1e9) return `${(m / 1e6).toFixed(m < 1e7 ? 2 : 1)} mil km`.replace('.', ',');
  if (m < 1.496e11 * 0.05) return `${(m / 1e9).toFixed(1)} mi km`.replace('.', ',');
  if (m < LY * 0.05) return `${(m / 1.496e11).toFixed(2)} UA`.replace('.', ',');
  return `${(m / LY).toFixed(1)} a.l.`.replace('.', ',');
}

function fmtSpeed(v) {
  if (v < 1000) return `${Math.round(v)} m/s`;
  if (v < C_LIGHT * 0.05) return `${(v / 1000).toFixed(1)} km/s`.replace('.', ',');
  return `${(v / C_LIGHT).toFixed(v < C_LIGHT * 10 ? 2 : 0)} c`.replace('.', ',');
}

function fmtTime(sec) {
  if (!isFinite(sec)) return '—';
  if (sec < 60) return `${Math.round(sec)} s`;
  if (sec < 3600) return `${Math.floor(sec / 60)} min ${Math.round(sec % 60)} s`;
  return `${(sec / 3600).toFixed(1)} h`.replace('.', ',');
}

// Vetor unitário aleatório (o Three.js r128 ainda não tem Vector3.randomDirection)
function randDir(v) {
  const u = Math.random() * 2 - 1, t = Math.random() * TAU, r = Math.sqrt(1 - u * u);
  return v.set(r * Math.cos(t), u, r * Math.sin(t));
}
