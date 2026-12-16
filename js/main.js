'use strict';
// Entrada (teclado, mouse, toque), tela de título e laço principal.

const KEYMAP = {
  KeyW: 'thrust', ArrowUp: 'thrust',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  KeyS: 'brake', ArrowDown: 'brake',
  ShiftLeft: 'boost', ShiftRight: 'boost',
  Space: 'laser',
  KeyE: 'scan',
  KeyQ: 'down',   // em voo atmosférico: descer
};

let canvas;

function zoomBy(f) {
  G.cam.targetZoom = clamp(G.cam.targetZoom * f, 0.3, 1.6);
}

function toggleCamera() {
  if (Space3D.active) {
    Flight.view = Flight.view === 'cockpit' ? 'chase' : 'cockpit';
    return UI.toast(Flight.view === 'cockpit' ? 'Visão da cabine.' : 'Câmera atrás da nave.', 'info');
  }
  if (G.surface) return Surface.toggleView();
  if (G.deck) return Deck.toggleView();
  R3.camMode = R3.camMode === 'orbit' ? 'chase' : 'orbit';
  try { localStorage.setItem('deriva-estelar-cam', R3.camMode); } catch { /* armazenamento indisponível */ }
  UI.toast(R3.camMode === 'chase' ? 'Câmera de perseguição: a vista acompanha a nave.' : 'Câmera orbital: norte sempre para cima.', 'info');
}

function act() {
  if (G.mode !== 'play' || G.modal || G.transit) return;
  if (G.surface) return Surface.act();
  if (G.deck) return Deck.act();
  if (Space3D.active) return Space3D.act();
  if (G.canRescue) return rescue();
  const sp = Math.hypot(G.S.ship.vx, G.S.ship.vy);
  const st = G.nearStation;
  if (st) {
    if (sp < 170) dock(st);
    else UI.toast('Velocidade alta demais para atracar. Use os retrofoguetes.', 'bad');
    return;
  }
  const pl = G.nearPlanet;
  if (!pl) return;
  if (!canLand(pl)) UI.toast('Gigantes gasosos não têm superfície onde pousar.', 'bad');
  else if (!G.S.scanned[pl.id]) UI.toast('Catalogue o planeta antes de pousar: segure E para escanear.', 'bad');
  else if (sp < 170) land(pl);
  else UI.toast('Velocidade alta demais para pousar. Use os retrofoguetes.', 'bad');
}

function resetInput() {
  for (const k in G.input) if (typeof G.input[k] === 'boolean') G.input[k] = false;
  G.input.stickAngle = null;
  G.input.stickMag = 0;
}

function newGame() {
  const prev = G.S?.seed ?? G.lastSeed ?? 0;
  const seed = randomWorldSeed(prev);
  G.lastSeed = seed;
  clearSave();
  startGame(newSave(seed), true);
}

function showTitle() {
  Space3D.stop();
  Surface.leave();
  Deck.leave();
  G.transit = null;
  G.veil = 0;
  G.mode = 'title';
  G.S = null;
  G.modal = null;
  G.particles.length = G.bolts.length = G.pickups.length = 0;
  resetInput();
  Sfx.setEngine(0);
  Sfx.setLaser(false);
  Sfx.setScan(false, 0);
  document.querySelectorAll('.modal').forEach(m => { m.hidden = true; });
  $('#hud').hidden = true;
  $('#touch').hidden = true;
  $('#title').hidden = false;
  const save = readSave();
  $('#btn-continue').hidden = !save;
  if (save) {
    const n = save.log.filter(e => e.kind === 'planet').length;
    $('#btn-continue').querySelector('small').textContent = `${n} ${n === 1 ? 'mundo catalogado' : 'mundos catalogados'} · ${save.frags.filter(Boolean).length} de ${FRAGMENT_COUNT} fragmentos`;
  }
  $('#btn-new').querySelector('span').textContent = 'Nova expedição';
  delete $('#btn-new').dataset.confirm;

  // Fundo: sobrevoo lento por um sistema gerado na hora
  G.titleSeed = randomWorldSeed(G.titleSeed);
  G.world = new World(G.titleSeed);
  Tex.clear();
  G.cam.x = -1600;
  G.cam.y = -500;
  G.cam.zoom = G.cam.targetZoom = 0.5;
}

function bindInput() {
  window.addEventListener('keydown', e => {
    Sfx.init();
    G.keys.add(e.code);
    if (e.code === 'Escape') {
      if (G.modal) {
        if (!(G.modal === 'dialog' && G.mode === 'dead')) UI.closeModal();
      } else if (G.mode === 'play') UI.openPause();
      e.preventDefault();
      return;
    }
    if (e.code === 'Tab') e.preventDefault();
    if (G.modal) {
      if (Nav.isOpen && G.modal === 'dialog') {
        if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { Nav.move(e.code === 'ArrowDown' ? 1 : -1); e.preventDefault(); return; }
        if (e.code === 'Tab') { UI.closeModal(); return; }
      }
      if ((e.code === 'KeyM' && G.modal === 'map') || ((e.code === 'KeyJ' || e.code === 'KeyL' || e.code === 'KeyK') && G.modal === 'journal')) UI.closeModal();
      return;
    }
    if (e.code === 'KeyG' && !e.repeat) { Remote.openDialog(); return; }
    if (G.mode !== 'play') return;
    const k = KEYMAP[e.code];
    if (k) {
      G.input[k] = true;
      e.preventDefault();
      return;
    }
    if (e.repeat) return;
    switch (e.code) {
      case 'KeyF': act(); break;
      case 'KeyR': if (G.canRescue) rescue(); break;
      case 'KeyM': UI.openMap(); break;
      case 'KeyK': UI.openJournal('missions'); break;
      case 'KeyT': if (Space3D.active) Space3D.cycleTarget(); else if (!G.surface && !G.deck && typeof Missions !== 'undefined') Missions.cycleTrack(); break;
      case 'KeyV': if (Space3D.active) Space3D.toggleWarp(); break;
      case 'KeyB': if (Space3D.active) Space3D.startJump(); break;
      case 'Tab': Nav.open(); break;
      case 'KeyZ': Nav.toggle(); break;
      case 'KeyJ': case 'KeyL': UI.openJournal('all'); break;
      case 'KeyP': UI.openPause(); break;
      case 'KeyC': toggleCamera(); break;
      case 'KeyX': if (G.surface) Flight.toggleAssist(); break;
      case 'KeyN': Sfx.setMuted(!Sfx.muted); UI.toast(Sfx.muted ? 'Som desligado.' : 'Som ligado.', 'info'); break;
      case 'Equal': case 'NumpadAdd': zoomBy(1.2); break;
      case 'Minus': case 'NumpadSubtract': zoomBy(0.83); break;
    }
  });
  window.addEventListener('keyup', e => {
    G.keys.delete(e.code);
    const k = KEYMAP[e.code];
    if (k) G.input[k] = false;
  });
  window.addEventListener('blur', () => { resetInput(); G.keys.clear(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      resetInput();
      if (G.mode === 'play' && !G.modal) UI.openPause();
    }
  });
  canvas.addEventListener('wheel', e => {
    if (G.mode !== 'play') return;
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.1 : 0.9);
  }, { passive: false });
  window.addEventListener('resize', resize);

  // Toque: manche virtual
  const zone = $('#stick-zone'), base = $('#stick-base'), knob = $('#stick-knob');
  let stickId = null, bx = 0, by = 0;
  zone.addEventListener('pointerdown', e => {
    Sfx.init();
    stickId = e.pointerId;
    zone.setPointerCapture(e.pointerId);
    const r = zone.getBoundingClientRect();
    bx = e.clientX; by = e.clientY;
    base.style.left = `${bx - r.left}px`;
    base.style.top = `${by - r.top}px`;
    base.classList.add('on');
    knob.style.transform = 'translate(-50%, -50%)';
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId !== stickId) return;
    const dx = e.clientX - bx, dy = e.clientY - by;
    const len = Math.hypot(dx, dy);
    const mag = Math.min(1, len / 56);
    const k = len > 56 ? 56 / len : 1;
    knob.style.transform = `translate(calc(-50% + ${dx * k}px), calc(-50% + ${dy * k}px))`;
    // direção na tela → direção no plano, considerando para onde a câmera olha
    G.input.stickAngle = mag > 0.18 ? Math.atan2(dy, dx) + R3.camYaw + Math.PI / 2 : null;
    G.input.stickMag = mag;
    if (G.input.axes) { G.input.axes.lx = (dx * k) / 56; G.input.axes.ly = (dy * k) / 56; }
  });
  const endStick = e => {
    if (e.pointerId !== stickId) return;
    stickId = null;
    base.classList.remove('on');
    G.input.stickAngle = null;
    G.input.stickMag = 0;
    if (G.input.axes) { G.input.axes.lx = 0; G.input.axes.ly = 0; }
  };
  zone.addEventListener('pointerup', endStick);
  zone.addEventListener('pointercancel', endStick);

  document.querySelectorAll('#touch-btns [data-k]').forEach(b => {
    const k = b.dataset.k;
    b.addEventListener('pointerdown', e => {
      Sfx.init();
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      b.classList.add('on');
      if (k === 'act') act();
      else G.input[k] = true;
    });
    const up = () => {
      b.classList.remove('on');
      if (k !== 'act') G.input[k] = false;
    };
    b.addEventListener('pointerup', up);
    b.addEventListener('pointercancel', up);
  });

  // Título
  $('#btn-continue').addEventListener('click', () => {
    Sfx.init();
    const save = readSave();
    if (save) startGame(save, false);
    else showTitle();
  });
  $('#btn-new').addEventListener('click', () => {
    Sfx.init();
    const b = $('#btn-new');
    if (readSave() && !b.dataset.confirm) {
      b.dataset.confirm = '1';
      b.querySelector('span').textContent = 'Toque de novo para apagar o salvamento';
      setTimeout(() => {
        if (G.mode === 'title') {
          delete b.dataset.confirm;
          b.querySelector('span').textContent = 'Nova expedição';
        }
      }, 4000);
      return;
    }
    newGame();
  });
  $('#btn-phone').addEventListener('click', () => { Sfx.init(); Remote.openDialog(); });
  $('#btn-controls').addEventListener('click', () => {
    Sfx.init();
    UI.dialog({ kicker: 'Manual da Andorinha', title: 'Como pilotar', body: UI.controlsHtml() + `
      <div class="controls"><h4>O que fazer</h4><dl>
        <div><dt>Escanear</dt><dd>Planetas, estrelas e anomalias viram dados. Venda nos postos.</dd></div>
        <div><dt>Minerar</dt><dd>Quebre asteroides com o laser e recolha o minério.</dd></div>
        <div><dt>Pousar</dt><dd>Planetas catalogados (menos os gasosos) aceitam pouso. Ande pela superfície e colete amostras.</dd></div>
        <div><dt>Melhorar</dt><dd>Invista créditos na oficina dos postos.</dd></div>
        <div><dt>Seguir o sinal</dt><dd>A seta violeta aponta para o próximo monólito.</dd></div>
      </dl></div>` });
  });
}

let last = performance.now();
let frameN = 0;
function frame(now) {
  // Agenda o próximo quadro antes de tudo: um erro isolado não congela o jogo.
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.05);
  Quality.frame(now - last);
  last = Math.max(last, now);
  if (G.mode === 'title') {
    G.cam.x += 26 * dt;
    G.cam.y += 9 * dt;
    G.world.update(G.cam.x, G.cam.y);
  } else {
    update(dt);
  }
  Tex.pump(Quality.level >= 2 ? 5 : 3);
  // Com um painel aberto o jogo está pausado: desenha 1 de cada 3 quadros (poupa GPU e bateria)
  if (G.modal && G.modal !== 'map' && (frameN = (frameN + 1) % 3) !== 0) { UI.update(dt); return; }
  if (G.deck) Deck.render(dt, now / 1000);
  else if (G.surface) Surface.render(dt, now / 1000);
  else if (Space3D.active) Space3D.render(dt, now / 1000);
  else R3.render(dt, now / 1000);
  Fade.flush(canvas, $('#overlay'));
  Audio2.update(dt);
  Remote.update(dt);
  Story.tick(dt);
  UI.update(dt);
  if (G.modal === 'map') UI.drawMap();
}

function boot(data) {
  canvas = $('#game');
  G.titleSeed = randomWorldSeed();
  try { if (localStorage.getItem('deriva-estelar-cam') === 'chase') R3.camMode = 'chase'; } catch { /* armazenamento indisponível */ }
  if (!R3.init(canvas, $('#overlay'))) {
    $('#title').hidden = false;
    $('.title-actions').innerHTML = `<p class="no-gl">${typeof THREE === 'undefined'
      ? 'Não foi possível carregar o motor 3D (Three.js). Verifique a conexão com a internet e recarregue a página.'
      : 'Este navegador não conseguiu iniciar o WebGL, necessário para os gráficos 3D. Tente um navegador atualizado ou ative a aceleração de hardware.'}</p>`;
    return;
  }
  Post.init(R3.renderer);
  Quality.init();
  Flight.bind(canvas);
  UI.init();
  bindInput();
  Remote.init();
  Cloud.init(); // servidor no Cloudflare Workers: save, universo vivo e memória dos personagens
  Surface.bind(canvas);
  Hunter.bind(canvas);
  if (data && data.save) startGame(data.save, false);
  else showTitle();
  requestAnimationFrame(frame);
}

window.claude?.hot?.snapshot?.(() => ({ save: G.mode === 'play' && G.S ? G.S : null }));
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data ?? {});
