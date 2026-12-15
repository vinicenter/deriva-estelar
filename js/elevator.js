'use strict';
// Elevador espacial visto do planeta: cabo de nanotubos, torre de ancoragem treliçada, plataforma
// hexagonal, pórtico de acoplamento, terminais e a cabine (climber). Tudo procedural e leve:
// as treliças são um único InstancedMesh de vigas, as luzes são pontos que piscam.

const ElevatorArt = {
  // ---- Texturas ----
  panelTex() {
    if (this._panel) return this._panel;
    const S = 256, c = makeCanvas(S, S), x = c.getContext('2d');
    const rng = makeRng(0x51a8);
    x.fillStyle = '#8a8780'; x.fillRect(0, 0, S, S);
    for (let i = 0; i < 2600; i++) {
      const v = rng.range(-14, 14) | 0;
      x.fillStyle = `rgba(${128 + v},${126 + v},${120 + v},0.35)`;
      x.fillRect(rng.range(0, S), rng.range(0, S), rng.range(1, 4), rng.range(1, 4));
    }
    // placas de 4 x 4 com juntas escuras e algumas manchas de uso
    for (let p = 0; p < 16; p++) {
      const px = (p % 4) * 64, py = Math.floor(p / 4) * 64, t = rng.range(-10, 10) | 0;
      x.fillStyle = `rgba(${120 + t},${118 + t},${112 + t},0.25)`; x.fillRect(px + 2, py + 2, 60, 60);
    }
    x.strokeStyle = 'rgba(40,40,44,0.55)'; x.lineWidth = 2;
    for (let k = 0; k <= S; k += 64) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k, S); x.stroke(); x.beginPath(); x.moveTo(0, k); x.lineTo(S, k); x.stroke(); }
    for (let i = 0; i < 6; i++) {
      const g = x.createRadialGradient(rng.range(0, S), rng.range(0, S), 2, rng.range(0, S), rng.range(0, S), rng.range(20, 60));
      g.addColorStop(0, 'rgba(50,46,40,0.18)'); g.addColorStop(1, 'rgba(50,46,40,0)');
      x.fillStyle = g; x.fillRect(0, 0, S, S);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return (this._panel = t);
  },

  stripeTex() {
    if (this._stripe) return this._stripe;
    const c = makeCanvas(128, 16), x = c.getContext('2d');
    x.fillStyle = '#16171a'; x.fillRect(0, 0, 128, 16);
    x.fillStyle = '#e0a526';
    for (let i = -16; i < 128; i += 16) { x.beginPath(); x.moveTo(i, 16); x.lineTo(i + 8, 0); x.lineTo(i + 16, 0); x.lineTo(i + 8, 16); x.fill(); }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return (this._stripe = t);
  },

  padTex() {
    if (this._pad) return this._pad;
    const S = 256, c = makeCanvas(S, S), x = c.getContext('2d');
    x.fillStyle = '#3a3d42'; x.fillRect(0, 0, S, S);
    x.strokeStyle = '#e8e4da'; x.lineWidth = 8; x.beginPath(); x.arc(128, 128, 112, 0, TAU); x.stroke();
    x.lineWidth = 3; x.setLineDash([14, 10]); x.beginPath(); x.arc(128, 128, 94, 0, TAU); x.stroke(); x.setLineDash([]);
    x.fillStyle = '#e0a526'; x.font = 'bold 120px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('H', 128, 134);
    const t = new THREE.CanvasTexture(c);
    return (this._pad = t);
  },

  // ---- Vigas instanciadas (treliças) ----
  beams() {
    const list = [];
    const T = THREE, up = new T.Vector3(0, 1, 0), q = new T.Quaternion(), m = new T.Matrix4(), s = new T.Vector3(), d = new T.Vector3(), c = new T.Vector3();
    return {
      add(a, b, w) { list.push([a.clone(), b.clone(), w]); },
      mesh(mat) {
        const im = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), mat, list.length);
        list.forEach(([a, b, w], i) => {
          d.subVectors(b, a); const L = d.length(); d.normalize();
          q.setFromUnitVectors(up, d);
          c.addVectors(a, b).multiplyScalar(0.5);
          m.compose(c, q, s.set(w, L, w));
          im.setMatrixAt(i, m);
        });
        im.castShadow = true; im.receiveShadow = true;
        return im;
      },
    };
  },

  mats() {
    const T = THREE;
    return {
      steel: new T.MeshStandardMaterial({ color: 0x7f8792, metalness: 0.75, roughness: 0.36 }),
      dark: new T.MeshStandardMaterial({ color: 0x2b313b, metalness: 0.6, roughness: 0.45 }),
      deck: new T.MeshStandardMaterial({ color: 0x9a9a9a, map: this.panelTex(), roughness: 0.88, metalness: 0.05 }),
      stripe: new T.MeshStandardMaterial({ color: 0xffffff, map: this.stripeTex(), roughness: 0.7 }),
      white: new T.MeshStandardMaterial({ color: 0xd9dde3, metalness: 0.3, roughness: 0.42 }),
      cyan: new T.MeshStandardMaterial({ color: 0x0b1820, emissive: 0x7fd8ff, emissiveIntensity: 0.9 }),
      warm: new T.MeshStandardMaterial({ color: 0x1a1408, emissive: 0xffd8a0, emissiveIntensity: 1.4 }),
      red: new T.MeshStandardMaterial({ color: 0x200404, emissive: 0xff3a2a, emissiveIntensity: 2.2 }),
    };
  },

  // Pontos de sinalização que piscam (mesmo shader das luzes do cabo no espaço)
  beacons(pts, cols, phases) {
    const T = THREE, g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pts, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(cols, 3));
    g.setAttribute('phase', new T.Float32BufferAttribute(phases, 1));
    const m = new T.ShaderMaterial({
      uniforms: { time: { value: 0 }, dpr: { value: R3.dpr || 1 } },
      vertexShader: BEACON_VERT, fragmentShader: BEACON_FRAG,
      transparent: true, depthWrite: false, blending: T.AdditiveBlending,
    });
    m.userData.lin = true;
    const p = new T.Points(g, m);
    p.frustumCulled = false;
    return p;
  },

  // ---- Cabo: quatro fitas de nanotubos, colares espaçadores, luzes e a linha de longe ----
  tether(len) {
    const T = THREE, M = this.mats(), g = new T.Group();
    const cm = new T.MeshStandardMaterial({ color: 0x8e98a6, metalness: 0.85, roughness: 0.3, emissive: 0x1c3446, emissiveIntensity: 0.4 });
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const geo = new T.CylinderGeometry(0.45, 0.6, len, 6, 1, true);
      geo.translate(Math.cos(a) * 2.4, len / 2, Math.sin(a) * 2.4);
      g.add(new T.Mesh(geo, cm));
    }
    // colares: densos perto do chão, depois a cada 400 m
    const ys = [];
    for (let y = 40; y < 2000; y += 30) ys.push(y);
    for (let y = 2000; y < len; y += 400) ys.push(y);
    const col = new T.InstancedMesh(new T.TorusGeometry(2.9, 0.32, 4, 12).rotateX(Math.PI / 2), M.dark, ys.length);
    const m4 = new T.Matrix4();
    ys.forEach((y, i) => col.setMatrixAt(i, m4.makeTranslation(0, y, 0)));
    col.frustumCulled = false;
    g.add(col);
    // linha fina: de longe o cabo continua visível como um fio contra o céu
    const lg = new T.BufferGeometry().setFromPoints([new T.Vector3(0, 0, 0), new T.Vector3(0, len, 0)]);
    const line = new T.Line(lg, new T.LineBasicMaterial({ color: 0xa9bccd, transparent: true, opacity: 0.55 }));
    line.frustumCulled = false;
    g.add(line);
    // sinalização: vermelho e branco alternados, mais denso perto do chão
    const pts = [], cols = [], ph = [];
    const put = (y, red, phase) => { pts.push(3.4, y, 0, -3.4, y, 0); for (let k = 0; k < 2; k++) { cols.push(red ? 1 : 0.9, red ? 0.16 : 0.95, red ? 0.1 : 1); ph.push(phase); } };
    for (let y = 60; y < 1500; y += 60) put(y, (y / 60) % 2 < 1, 0);
    for (let y = 1500; y < len; y += 300) put(y, Math.round(y / 300) % 3 === 0, (y / 300) % 2 * 0.5);
    const b = this.beacons(pts, cols, ph);
    g.add(b);
    g.userData.beaconMat = b.material;
    g.traverse(o => { o.frustumCulled = false; });
    return g;
  },

  // ---- Cabine (climber): luva no cabo, rodas de tração, braço treliçado e módulo de passageiros ----
  climber() {
    const T = THREE, M = this.mats(), g = new T.Group();
    if (!this._hullTex) { this._hullTex = this.panelTex().clone(); this._hullTex.needsUpdate = true; this._hullTex.repeat.set(2, 1); }
    const hull = new T.MeshStandardMaterial({ color: 0xe6e9ee, map: this._hullTex, metalness: 0.35, roughness: 0.4 });
    // luva: corpo escuro com cintas claras
    const sleeve = new T.Mesh(new T.CylinderGeometry(3.6, 3.6, 22, 16), M.dark);
    sleeve.position.y = 13;
    g.add(sleeve);
    for (const y of [5, 13, 21]) {
      const band = new T.Mesh(new T.CylinderGeometry(3.75, 3.75, 1.2, 16), M.steel);
      band.position.y = y;
      g.add(band);
    }
    // conjuntos de tração em cima e embaixo: carenagem + rodas que apertam o cabo
    const wheel = new T.CylinderGeometry(1.5, 1.5, 0.9, 14).rotateZ(Math.PI / 2);
    for (const y of [1.5, 24.5]) {
      const fair = new T.Mesh(new T.CylinderGeometry(y > 10 ? 2.5 : 5.2, y > 10 ? 5.2 : 2.5, 3.2, 16), hull);
      fair.position.y = y;
      g.add(fair);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI / 4, w = new T.Mesh(wheel, M.steel);
        w.position.set(Math.cos(a) * 3.9, y + (y > 10 ? -2.2 : 2.2), Math.sin(a) * 3.9);
        w.rotation.y = -a;
        g.add(w);
      }
    }
    const glowRing = new T.Mesh(new T.TorusGeometry(3.8, 0.18, 4, 32).rotateX(Math.PI / 2), M.cyan);
    glowRing.position.y = 17;
    g.add(glowRing);
    // módulo de passageiros do lado oposto ao braço, com faixa de janelas e cúpula
    const pod = new T.Mesh(new T.CylinderGeometry(5.6, 6, 12, 20), hull);
    pod.position.set(0, 12, 9.5);
    g.add(pod);
    const win = new T.Mesh(new T.CylinderGeometry(5.75, 5.85, 1.4, 20, 1, true), M.warm);
    win.position.set(0, 14.2, 9.5);
    g.add(win);
    const dome = new T.Mesh(new T.SphereGeometry(5.6, 20, 8, 0, TAU, 0, Math.PI / 2), hull);
    dome.position.set(0, 18, 9.5);
    g.add(dome);
    const keel = new T.Mesh(new T.CylinderGeometry(6, 3, 3, 20), M.dark);
    keel.position.set(0, 4.5, 9.5);
    g.add(keel);
    const neck = new T.Mesh(new T.BoxGeometry(3, 4, 4), M.steel);
    neck.position.set(0, 13, 5);
    g.add(neck);
    // braço treliçado: a Andorinha fica presa embaixo dele, 20 m do cabo
    const B = this.beams(), V = T.Vector3;
    for (const x of [-1.4, 1.4]) {
      B.add(new V(x, 24, -3.2), new V(x, 24, -21), 0.75);
      B.add(new V(x, 18.5, -3.2), new V(x, 23.6, -14), 0.55);
    }
    for (let z = -5; z >= -20; z -= 3) B.add(new V(-1.4, 24, z), new V(1.4, 24, z), 0.4);
    for (let z = -5; z > -19; z -= 3) B.add(new V(-1.4, 24, z), new V(1.4, 24, z - 3), 0.3);
    g.add(B.mesh(M.steel));
    const clamp = new T.Mesh(new T.CylinderGeometry(2.2, 2.6, 1.6, 12), M.dark);
    clamp.position.set(0, 23, -20);
    g.add(clamp);
    const lamps = this.beacons([0, 27, 0, 0, 23.8, 9.5, 0, 22, -20], [1, 0.16, 0.1, 0.9, 0.95, 1, 1, 0.16, 0.1], [0, 0.5, 0.25]);
    g.add(lamps);
    g.userData.beaconMat = lamps.material;
    g.traverse(o => { if (o.isMesh) o.castShadow = true; o.frustumCulled = false; });
    return g;
  },

  // ---- Cidade: quadras em grade com avenidas, prédios de vários tipos e fachada desenhada no shader ----
  // (janelas pelo mundo: o tamanho do andar é o mesmo em qualquer prédio; à noite acendem algumas)
  city(hb, p, H, lv, opts) {
    const T = THREE, rng = makeRng(p.seed ^ 0xc17);
    const civ = p.civ || 1;
    const nMax = civ >= 3 ? 520 : civ === 2 ? 300 : 120;
    const boxes = [], cyls = [];
    const pal = [[168, 164, 156], [140, 146, 154], [104, 113, 125], [186, 180, 168], [82, 90, 100], [158, 134, 108], [122, 114, 104]];
    const cell = 72, R0 = 300, R1 = civ >= 3 ? 2900 : 2200;
    const lots = [];
    for (let gy = -42; gy <= 42; gy++) for (let gx = -42; gx <= 42; gx++) {
      if (gx % 5 === 0 || gy % 5 === 0) continue; // avenidas
      const x = gx * cell, y = gy * cell, r = Math.hypot(x, y);
      if (r < R0 || r > R1) continue;
      if (opts.skip && opts.skip(x, y)) continue;
      lots.push([x, y, r]);
    }
    // mais perto da base, mais denso e mais alto
    lots.sort((a, b) => a[2] - b[2]);
    let n = 0;
    for (const [x, y, r] of lots) {
      if (n >= nMax) break;
      const k = 1 - (r - R0) / (R1 - R0);
      if (!rng.chance(0.45 + 0.5 * k)) continue;
      const h0 = H(x, y);
      if (isFinite(lv) && h0 < lv + 2) continue;
      // o prédio senta no ponto mais baixo do lote, com fundação enterrada
      const g = Math.min(h0, H(x + 20, y + 20), H(x - 20, y - 20), H(x + 20, y - 20), H(x - 20, y + 20)) - 3;
      // poucos arranha-céus no núcleo, o resto é cidade baixa e média
      const sky = rng.chance(0.08 + 0.3 * k * k);
      const top = sky ? (civ >= 3 ? 260 : 150) * (0.45 + 0.55 * k) * rng.range(0.6, 1.1) : rng.range(12, 30) + 40 * k * rng.next();
      const c = rng.pick(pal), w = rng.range(sky ? 26 : 34, sky ? 44 : 56), d = rng.range(sky ? 26 : 34, sky ? 44 : 56);
      const ox = rng.range(-6, 6), oy = rng.range(-6, 6);
      const t = rng.next();
      if (t < 0.5 && top > 50) {
        const ph = rng.range(10, 18);
        boxes.push([x + ox, g, y + oy, Math.min(cell - 14, w * 1.35), ph + 3, Math.min(cell - 14, d * 1.35), rng.pick(pal)]);
        boxes.push([x + ox, g, y + oy, w, top + 3, d, c]);
        boxes.push([x + ox, g + top + 3, y + oy, w * 0.62, rng.range(5, 14), d * 0.62, [70, 76, 84]]);
      } else if (t < 0.7 && top > 40) {
        const rr = Math.min(w, d) * 0.55;
        cyls.push([x + ox, g, y + oy, rr, top + 3, c]);
        cyls.push([x + ox, g + top + 3, y + oy, rr * 0.7, rng.range(4, 10), [70, 76, 84]]);
      } else {
        boxes.push([x + ox, g, y + oy, Math.min(cell - 12, w * 1.2), Math.max(12, top) + 3, Math.min(cell - 12, d), c]);
        if (rng.chance(0.5)) boxes.push([x + ox, g + Math.max(12, top) + 3, y + oy, w * 0.35, rng.range(2, 4), d * 0.3, [70, 76, 84]]);
      }
      n++;
    }
    const mat = this.cityMaterial(opts.groundU);
    const g = new T.Group();
    const put = (geo, list, cyl) => {
      if (!list.length) return;
      const im = new T.InstancedMesh(geo, mat, list.length);
      const m4 = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), pos = new T.Vector3(), col = new T.Color();
      list.forEach((b, i) => {
        if (cyl) { m4.compose(pos.set(b[0], b[1], b[2]), q, sc.set(b[3] * 2, b[4], b[3] * 2)); col.setRGB(b[5][0] / 255, b[5][1] / 255, b[5][2] / 255); }
        else { m4.compose(pos.set(b[0], b[1], b[2]), q, sc.set(b[3], b[4], b[5])); col.setRGB(b[6][0] / 255, b[6][1] / 255, b[6][2] / 255); }
        im.setMatrixAt(i, m4);
        im.setColorAt(i, col);
      });
      im.castShadow = im.receiveShadow = true;
      g.add(im);
    };
    put(new T.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), boxes, false);
    put(new T.CylinderGeometry(0.5, 0.5, 1, 20).translate(0, 0.5, 0), cyls, true);
    return { group: g, mat, count: n, radius: R1 + 60 };
  },

  cityMaterial(GU) {
    const T = THREE;
    const m = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.08 });
    const U = { uNight: { value: 0 } };
    m.userData.uNight = U.uNight;
    m.extensions = { derivatives: true };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, U, GU ? { uSky: GU.uSky } : { uSky: { value: new T.Color(0.2, 0.3, 0.5) } });
      sh.vertexShader = 'varying vec3 vBW; varying vec3 vBN; varying float vBid;\n' + sh.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>
        vec4 bW = vec4(transformed, 1.0);
        vec3 bN = objectNormal;
        #ifdef USE_INSTANCING
          bW = instanceMatrix * bW; bN = mat3(instanceMatrix) * bN;
          vBid = dot(instanceMatrix[3].xyz, vec3(0.131, 0.717, 0.373));
        #else
          vBid = 0.0;
        #endif
        vBW = (modelMatrix * bW).xyz;
        vBN = normalize(mat3(modelMatrix) * bN);`);
      sh.fragmentShader = `varying vec3 vBW; varying vec3 vBN; varying float vBid; uniform float uNight; uniform vec3 uSky;
float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 gCell; float gWin;
float winMask() {
  vec3 n = normalize(vBN);
  if (abs(n.y) > 0.5) { gCell = vec2(0.0); return 0.0; }
  float hc = abs(n.x) > abs(n.z) ? vBW.z : vBW.x;
  vec2 uv = vec2(hc / 3.2, vBW.y / 3.6);
  gCell = floor(uv);
  vec2 c = fract(uv);
  float px = max(length(fwidth(uv)), 1e-3);
  // parte dos prédios é pele de vidro (faixas quase contínuas); os outros têm janelas recortadas
  float glassy = step(0.55, fract(vBid * 0.173));
  float mx = mix(0.12, 0.02, glassy), my = mix(0.26, 0.12, glassy);
  float m = smoothstep(mx, mx + px, c.x) * smoothstep(1.0 - mx, 1.0 - mx - px, c.x) * smoothstep(my, my + px, c.y) * smoothstep(0.94, 0.94 - px, c.y);
  return mix(m, mix(0.55, 0.8, glassy), smoothstep(0.25, 0.7, px));
}
` + sh.fragmentShader
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
  gWin = winMask();
  roughnessFactor = mix(roughnessFactor, 0.12, gWin);
  metalnessFactor = mix(metalnessFactor, 0.5, gWin);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
  {
    float shade = bHash(gCell + vBid);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025, 0.035, 0.05) + shade * 0.03, gWin);
    // cada prédio tem sua ocupação: uns quase apagados, outros bem acesos; luz quente e fraca
    float occ = 0.1 + 0.4 * fract(vBid * 0.371);
    float lit = step(1.0 - occ, bHash(gCell * 1.7 + vBid * 3.1));
    vec3 lc = mix(vec3(1.0, 0.7, 0.4), vec3(0.75, 0.85, 1.0), step(0.8, bHash(gCell + 7.0)));
    totalEmissiveRadiance += lc * lit * gWin * uNight * (0.1 + 0.12 * shade);
    float F = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0), 4.0);
    totalEmissiveRadiance += uSky * (0.15 + 0.85 * F) * gWin * 0.55;
  }`);
    };
    m.customProgramCacheKey = () => 'city4';
    return m;
  },

  // ---- Base: plataforma, torre de ancoragem, pórtico, terminais, mastros e plataforma de pouso ----
  // hb = altura do piso (a nave pousa e o jogador anda em hb); devolve { group, colliders, beaconMat }
  base(hb, p, GU) {
    const T = THREE, M = this.mats(), g = new T.Group(), rng = makeRng(p.seed ^ 0xe1e7);
    const colliders = [];
    // laje hexagonal com borda inclinada; o piso fica rente a hb
    const slab = new T.Mesh(new T.CylinderGeometry(178, 196, 14, 6), M.deck);
    slab.rotation.y = Math.PI / 6;
    slab.position.y = hb - 6.5;
    slab.receiveShadow = true;
    M.deck.map.repeat.set(26, 26);
    g.add(slab);
    const inner = new T.Mesh(new T.CylinderGeometry(96, 96, 0.6, 6), new T.MeshStandardMaterial({ color: 0x5d6168, roughness: 0.7, metalness: 0.2 }));
    inner.position.y = hb + 0.32;
    inner.receiveShadow = true;
    g.add(inner);
    const band = new T.Mesh(new T.CylinderGeometry(178.3, 178.3, 2.2, 6, 1, true), M.stripe);
    band.rotation.y = Math.PI / 6;
    band.position.y = hb - 0.6;
    M.stripe.map.repeat.set(140, 1);
    g.add(band);
    for (const [r, h, mat] of [[176, hb + 0.6, M.cyan], [97, hb + 0.75, M.cyan]]) {
      const e = new T.Mesh(new T.TorusGeometry(r, 0.35, 3, 6).rotateX(Math.PI / 2), mat);
      e.rotation.y = r > 120 ? Math.PI / 6 : 0;
      e.position.y = h;
      g.add(e);
    }
    // cubo de ancoragem com aletas
    const hub = new T.Mesh(new T.CylinderGeometry(8, 12, 18, 8), M.dark);
    hub.position.y = hb + 9;
    hub.castShadow = true;
    g.add(hub);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU, fin = new T.Mesh(new T.BoxGeometry(2, 14, 6), M.steel);
      fin.position.set(Math.cos(a) * 13, hb + 7, Math.sin(a) * 13);
      fin.rotation.y = -a;
      fin.castShadow = true;
      g.add(fin);
    }
    colliders.push({ x: 0, y: 0, r: 15 });

    // torre treliçada: quatro pernas que se fecham no cabo a 520 m
    const B = this.beams(), V = T.Vector3, H0 = hb + 18, H1 = hb + 520, R0 = 44, R1 = 4.5;
    const levels = 20;
    const corner = (k, t) => { const a = k * Math.PI / 2 + Math.PI / 4, r = lerp(R0, R1, Math.pow(t, 0.8)); return new V(Math.cos(a) * r, lerp(H0, H1, t), Math.sin(a) * r); };
    for (let l = 0; l < levels; l++) {
      const t0 = l / levels, t1 = (l + 1) / levels, w = lerp(2.6, 0.8, t0);
      for (let k = 0; k < 4; k++) {
        const a0 = corner(k, t0), a1 = corner(k, t1), b0 = corner((k + 1) % 4, t0), b1 = corner((k + 1) % 4, t1);
        B.add(a0, a1, w);
        B.add(a1, b1, w * 0.6);
        B.add(a0, b1, w * 0.45);
        B.add(b0, a1, w * 0.45);
      }
    }
    // pés das pernas em blocos de concreto
    for (let k = 0; k < 4; k++) {
      const c = corner(k, 0), foot = new T.Mesh(new T.BoxGeometry(12, 18, 12), M.deck);
      foot.position.set(c.x, hb + 9, c.z);
      foot.castShadow = true;
      g.add(foot);
      colliders.push({ x: c.x, y: c.z, r: 9 });
    }
    // pórtico de acoplamento em volta do cabo, onde a cabine encosta
    const GR = 30, GH = 92;
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2 + Math.PI / 4, x = Math.cos(a) * GR, z = Math.sin(a) * GR;
      B.add(new V(x, hb, z), new V(x, hb + GH, z), 3.2);
      B.add(new V(x, hb + GH, z), new V(Math.cos(a + Math.PI / 2) * GR, hb + GH, Math.sin(a + Math.PI / 2) * GR), 2.2);
      B.add(new V(x, hb + GH * 0.55, z), new V(Math.cos(a + Math.PI / 2) * GR, hb + GH * 0.55, Math.sin(a + Math.PI / 2) * GR), 1.6);
      colliders.push({ x, y: z, r: 3.5 });
    }
    g.add(B.mesh(M.steel));
    const gTop = new T.Mesh(new T.TorusGeometry(GR, 0.4, 3, 4).rotateX(Math.PI / 2), M.cyan);
    gTop.rotation.y = 0;
    gTop.position.y = hb + GH + 1.5;
    g.add(gTop);

    // cabine estacionada no pórtico
    const cab = this.climber();
    cab.position.y = hb + 20;
    g.add(cab);

    // terminais com janelas, telhado técnico e passarela até o pórtico
    const termM = this.cityMaterial(GU);
    termM.color.set(0x8c939c);
    for (const [a, w, d, h] of [[Math.PI * 0.75, 56, 30, 24], [Math.PI * 1.25, 44, 28, 32], [Math.PI * 1.75, 50, 26, 20]]) {
      const r = 128, x = Math.cos(a) * r, z = Math.sin(a) * r;
      const b = new T.Mesh(new T.BoxGeometry(w, h, d), termM);
      b.position.set(x, hb + h / 2, z);
      b.rotation.y = -a;
      b.castShadow = b.receiveShadow = true;
      g.add(b);
      const roof = new T.Mesh(new T.BoxGeometry(w * 0.4, 4, d * 0.5), M.dark);
      roof.position.set(x, hb + h + 2, z);
      roof.rotation.y = -a;
      g.add(roof);
      const bridge = new T.Mesh(new T.BoxGeometry(r - GR - Math.max(w, d) / 2, 3, 5), M.white);
      const mid = (GR + r - Math.max(w, d) / 2) / 2;
      bridge.position.set(Math.cos(a) * mid, hb + 14, Math.sin(a) * mid);
      bridge.rotation.y = -a;
      g.add(bridge);
      colliders.push({ x, y: z, r: Math.max(w, d) * 0.55 });
    }

    // plataforma de pouso pintada onde a Andorinha desce
    const pad = new T.Mesh(new T.CylinderGeometry(15, 15, 0.3, 32), new T.MeshStandardMaterial({ color: 0xffffff, map: this.padTex(), roughness: 0.8 }));
    pad.position.set(0, hb + 0.65, 60);
    pad.receiveShadow = true;
    g.add(pad);

    // mastros de sinalização nos cantos da laje
    const mastPts = [], mastCol = [], mastPh = [];
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 3, x = Math.cos(a) * 168, z = Math.sin(a) * 168;
      const mast = new T.Mesh(new T.CylinderGeometry(0.8, 1.6, 46, 6), M.steel);
      mast.position.set(x, hb + 23, z);
      mast.castShadow = true;
      g.add(mast);
      mastPts.push(x, hb + 47, z); mastCol.push(1, 0.16, 0.1); mastPh.push(k % 2 * 0.5);
    }
    // luzes da torre: vermelhas a cada 52 m nas quatro pernas
    for (let l = 2; l <= levels; l += 2) for (let k = 0; k < 4; k++) { const c = corner(k, l / levels); mastPts.push(c.x, c.y, c.z); mastCol.push(1, 0.16, 0.1); mastPh.push(0.25); }
    const bm = this.beacons(mastPts, mastCol, mastPh);
    g.add(bm);
    void rng;
    return { group: g, colliders, beaconMats: [bm.material, cab.userData.beaconMat], climber: cab, night: termM.userData.uNight };
  },
};
