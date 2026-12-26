(() => {
  const canvas = document.getElementById('scene');
  const ctx = canvas.getContext('2d');
  const frame = document.getElementById('canvasFrame');
  const elasticityInput = document.getElementById('elasticity');
  const wobbleInput = document.getElementById('wobble');
  const gravityButton = document.getElementById('gravityToggle');
  const soundButton = document.getElementById('soundToggle');
  const blobs = [];
  const TAU = Math.PI * 2;
  const N = 32;
  let width = 800, height = 440, dpr = 1, gravityOn = true, soundOn = false;
  let dragged = null, pointer = { x: 0, y: 0 }, startedAt = performance.now(), lastPoke = 0;
  let audioContext = null;

  const presets = [
    { name: '01', color: '#c9956a', dark: '#8a5e43', glow: 'rgba(201,149,106,.24)', x: .37, phase: 0.16 },
    { name: '02', color: '#c9956a', dark: '#8a5e43', glow: 'rgba(201,149,106,.22)', x: .65, phase: 1.0 }
  ];

  function makeBlob(p, i) {
    const rx = Math.min(75, width * (width < 560 ? .13 : .19)), ry = Math.min(91, height * .23);
    const xRatio = width < 560 ? (i === 0 ? .35 : .65) : p.x;
    const blob = { ...p, i, x: width * xRatio, y: height - 79 - ry, vx: 0, vy: 0, rx, ry, nodes: [], rest: [], links: [], pulse: 0, stretch: 1 };
    for (let j = 0; j < N; j++) {
      const a = j / N * TAU;
      const r = 1 + .025 * Math.sin(a * 3 + p.phase) + .018 * Math.sin(a * 5 + p.phase);
      const x = Math.cos(a) * rx * r, y = Math.sin(a) * ry * r;
      blob.rest.push({ x, y, a });
      blob.nodes.push({ x: blob.x + x, y: blob.y + y, vx: 0, vy: 0 });
    }
    for (let j = 0; j < N; j++) {
      const a = blob.rest[j], b = blob.rest[(j + 1) % N];
      blob.links.push(Math.hypot(a.x - b.x, a.y - b.y));
    }
    return blob;
  }

  function initBlobs() { blobs.splice(0, blobs.length, ...presets.map(makeBlob)); }
  function resize() {
    const rect = frame.getBoundingClientRect();
    width = Math.max(280, rect.width); height = Math.max(280, rect.height); dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initBlobs();
  }

  function update(dt) {
    const e = Number(elasticityInput.value) / 100;
    const wobble = Number(wobbleInput.value) / 100;
    const stiffness = .045 + e * .145;
    const damping = .975 - wobble * .035;
    const g = gravityOn ? 660 : 0;
    const floor = height - 47;
    for (const b of blobs) {
      b.pulse *= .94;
      // A softly damped center gives the whole specimen a little weight.
      b.vy += (g * dt) + (-b.vy * .85 * dt);
      b.y += b.vy * dt;
      if (b.y + b.ry > floor) { b.y = floor - b.ry; b.vy *= b.vy > 22 ? -.32 : 0; }
      if (b.y - b.ry < 40) { b.y = 40 + b.ry; b.vy = Math.max(0, b.vy); }
      const neighborStiff = .045 + e * .06;
      let energy = 0, stretchMax = 1;
      for (let j = 0; j < N; j++) {
        const n = b.nodes[j], r = b.rest[j];
        const desiredX = b.x + r.x, desiredY = b.y + r.y;
        let fx = (desiredX - n.x) * stiffness;
        let fy = (desiredY - n.y) * stiffness;
        const prev = b.nodes[(j + N - 1) % N], next = b.nodes[(j + 1) % N];
        for (const other of [prev, next]) {
          const dx = other.x - n.x, dy = other.y - n.y, len = Math.hypot(dx, dy) || 1;
          const restLen = j === (b.nodes.indexOf(other) + 1) % N ? b.links[(j + N - 1) % N] : b.links[j];
          const force = (len - restLen) * neighborStiff;
          fx += dx / len * force; fy += dy / len * force;
        }
        if (dragged && dragged.blob === b && dragged.index === j) {
          n.x = pointer.x; n.y = pointer.y; n.vx = 0; n.vy = 0;
        } else {
          const frameDamping = Math.pow(damping, dt * 60);
          n.vx = (n.vx + fx * 360 * dt) * frameDamping;
          n.vy = (n.vy + (fy * 360 + g * .35) * dt) * frameDamping;
          n.x += n.vx * dt; n.y += n.vy * dt;
        }
        // Keep the membrane inside the tabletop while letting it slap and rebound.
        if (n.y > floor) { n.y = floor; if (n.vy > 0) n.vy *= -.22; }
        if (n.y < 34) { n.y = 34; n.vy = Math.max(0, n.vy); }
        if (n.x < 14) { n.x = 14; n.vx = Math.max(0, n.vx); }
        if (n.x > width - 14) { n.x = width - 14; n.vx = Math.min(0, n.vx); }
        const stretch = Math.hypot(n.x - b.x, n.y - b.y) / Math.hypot(r.x, r.y);
        stretchMax = Math.max(stretchMax, stretch);
        energy += n.vx * n.vx + n.vy * n.vy;
      }
      b.stretch = Math.min(2.5, stretchMax);
      b.energy = Math.sqrt(energy / N);
    }
  }

  function smoothPath(b, scale = 1) {
    const pts = b.nodes.map(n => ({ x: b.x + (n.x - b.x) * scale, y: b.y + (n.y - b.y) * scale }));
    ctx.beginPath();
    const firstMid = { x: (pts[0].x + pts[N - 1].x) / 2, y: (pts[0].y + pts[N - 1].y) / 2 };
    ctx.moveTo(firstMid.x, firstMid.y);
    for (let j = 0; j < N; j++) {
      const p = pts[j], next = pts[(j + 1) % N];
      ctx.quadraticCurveTo(p.x, p.y, (p.x + next.x) / 2, (p.y + next.y) / 2);
    }
    ctx.closePath();
  }

  function drawFloor() {
    const y = height - 42;
    const glow = ctx.createLinearGradient(0, y - 28, 0, y + 10);
    glow.addColorStop(0, 'rgba(129,149,186,0)'); glow.addColorStop(.7, 'rgba(119,140,174,.08)'); glow.addColorStop(1, 'rgba(119,140,174,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, y - 28, width, 38);
    ctx.strokeStyle = 'rgba(141,157,189,.13)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(width, y); ctx.stroke();
    for (const b of blobs) {
      const rx = b.rx * (1 + Math.min(.25, Math.abs(b.stretch - 1) * .5));
      ctx.save(); ctx.translate(b.x, y + 2); ctx.scale(1, .14);
      const shadow = ctx.createRadialGradient(0, 0, 7, 0, 0, rx * 1.5);
      shadow.addColorStop(0, b.i === 0 ? 'rgba(67,205,187,.2)' : 'rgba(158,127,244,.19)'); shadow.addColorStop(1, 'rgba(6,8,14,0)');
      ctx.fillStyle = shadow; ctx.beginPath(); ctx.arc(0, 0, rx * 1.5, 0, TAU); ctx.fill(); ctx.restore();
    }
  }

  function drawBlob(b, t) {
    // Ambient bloom below the specimen.
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    const bloom = ctx.createRadialGradient(b.x, b.y, 10, b.x, b.y, b.rx * 1.65);
    bloom.addColorStop(0, b.glow); bloom.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bloom; ctx.beginPath(); ctx.ellipse(b.x, b.y + 4, b.rx * 1.65, b.ry * 1.3, 0, 0, TAU); ctx.fill(); ctx.restore();

    smoothPath(b, 1);
    const body = ctx.createRadialGradient(b.x - b.rx * .37, b.y - b.ry * .47, 5, b.x + b.rx * .06, b.y + b.ry * .18, b.ry * 1.45);
    body.addColorStop(0, '#edc7a4');
    body.addColorStop(.18, b.color); body.addColorStop(.65, '#b47f58'); body.addColorStop(1, b.dark);
    ctx.fillStyle = body; ctx.shadowColor = b.glow; ctx.shadowBlur = 20; ctx.fill(); ctx.shadowBlur = 0;
    ctx.save(); smoothPath(b, 1); ctx.clip();
    // Soft inner depth and a shifting studio reflection.
    const lowerShade = ctx.createLinearGradient(b.x, b.y - b.ry, b.x, b.y + b.ry);
    lowerShade.addColorStop(0, 'rgba(255,255,255,.04)'); lowerShade.addColorStop(.56, 'rgba(255,255,255,0)'); lowerShade.addColorStop(1, 'rgba(20,25,48,.26)');
    ctx.fillStyle = lowerShade; ctx.fillRect(b.x - b.rx * 2, b.y - b.ry * 2, b.rx * 4, b.ry * 4);
    const reflectX = b.x - b.rx * .26 + Math.sin(t * .7 + b.phase) * 5;
    const shine = ctx.createRadialGradient(reflectX, b.y - b.ry * .55, 2, reflectX, b.y - b.ry * .45, b.rx * .8);
    shine.addColorStop(0, 'rgba(255,255,255,.33)'); shine.addColorStop(.22, 'rgba(255,255,255,.1)'); shine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = shine; ctx.fillRect(b.x - b.rx * 2, b.y - b.ry * 2, b.rx * 4, b.ry * 4);
    // Fine, understated material contour.
    ctx.save(); ctx.globalAlpha = .13; ctx.strokeStyle = '#f2fffc'; ctx.lineWidth = 1;
    smoothPath(b, .74); ctx.stroke(); ctx.restore();
    ctx.restore();
    smoothPath(b, 1); ctx.strokeStyle = 'rgba(242,203,168,.58)'; ctx.lineWidth = 1.25; ctx.stroke();

    // Subtle areola and nipple details follow the specimen as it stretches.
    ctx.save(); smoothPath(b, 1); ctx.clip();
    const nippleX = b.x + b.rx * .08;
    const nippleY = b.y - b.ry * .12;
    ctx.fillStyle = 'rgba(145,94,68,.46)';
    ctx.beginPath(); ctx.ellipse(nippleX, nippleY, b.rx * .14, b.rx * .12, -.08, 0, TAU); ctx.fill();
    ctx.fillStyle = '#96694f';
    ctx.beginPath(); ctx.ellipse(nippleX, nippleY - b.ry * .008, b.rx * .055, b.rx * .048, -.08, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(74,42,31,.55)';
    ctx.beginPath(); ctx.arc(nippleX + b.rx * .008, nippleY - b.ry * .01, b.rx * .018, 0, TAU); ctx.fill();
    ctx.restore();

    // Tiny specular glints imply a translucent, polished gel material.
    ctx.fillStyle = 'rgba(255,255,255,.68)'; ctx.beginPath(); ctx.ellipse(b.x - b.rx * .38, b.y - b.ry * .53, 8, 3.2, -.55, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.38)'; ctx.beginPath(); ctx.ellipse(b.x - b.rx * .49, b.y - b.ry * .43, 2.2, 1.2, -.55, 0, TAU); ctx.fill();
    // Pull nodes, subtle until the pointer gets close.
    for (let j = 0; j < N; j += 4) {
      const n = b.nodes[j], near = dragged && dragged.blob === b && dragged.index === j;
      if (near) { ctx.fillStyle = '#effffb'; ctx.beginPath(); ctx.arc(n.x, n.y, 4, 0, TAU); ctx.fill(); }
    }
  }

  function draw(t) {
    ctx.clearRect(0, 0, width, height);
    drawFloor();
    for (const b of blobs) drawBlob(b, t);
    const maxStretch = Math.max(...blobs.map(b => b.stretch));
    const speed = Math.max(...blobs.map(b => b.energy));
    const stretchValue = Math.max(1, maxStretch);
    document.getElementById('stretchReadout').innerHTML = `${stretchValue.toFixed(2)}<span>×</span>`;
    document.getElementById('stretchMeter').style.width = `${Math.min(100, (stretchValue - 1) * 65 + 12)}%`;
    const energyLevel = speed < 1.5 ? 0 : speed < 8 ? 1 : speed < 19 ? 2 : speed < 34 ? 3 : 4;
    document.getElementById('energyReadout').textContent = ['LOW', 'SOFT', 'ACTIVE', 'HIGH', 'MAX'][energyLevel];
    document.querySelectorAll('.energy-bars i').forEach((el, i) => el.classList.toggle('on', i < energyLevel + (speed > .5 ? 1 : 0)));
  }

  function soundPop(amount = 1) {
    if (!soundOn) return;
    try {
      audioContext ||= new (window.AudioContext || window.webkitAudioContext)();
      const osc = audioContext.createOscillator(), gain = audioContext.createGain();
      osc.type = 'sine'; osc.frequency.setValueAtTime(190 + amount * 70, audioContext.currentTime);
      osc.frequency.exponentialRampToValueAtTime(75, audioContext.currentTime + .16);
      gain.gain.setValueAtTime(.055, audioContext.currentTime); gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + .18);
      osc.connect(gain); gain.connect(audioContext.destination); osc.start(); osc.stop(audioContext.currentTime + .19);
    } catch (_) { /* Audio is optional. */ }
  }

  function poke(x = width / 2, y = height * .47, strength = 1) {
    const now = performance.now(); if (now - lastPoke < 120) return; lastPoke = now;
    for (const b of blobs) {
      const dx = b.x - x, dy = b.y - y;
      const d = Math.max(18, Math.hypot(dx, dy));
      const px = x === width / 2 && y === height * .47 ? b.x + Math.cos(b.phase) * b.rx * .2 : x;
      const py = x === width / 2 && y === height * .47 ? b.y - b.ry * .2 : y;
      for (const n of b.nodes) {
        const nx = n.x - px, ny = n.y - py, dist = Math.max(12, Math.hypot(nx, ny));
        const force = Math.max(0, 1 - dist / 190) * 13 * strength;
        n.vx += nx / dist * force + (Math.random() - .5) * 2;
        n.vy += ny / dist * force - 4 * strength;
      }
      b.vy -= 40 * strength;
      b.pulse = 1;
    }
    soundPop(strength);
  }

  function pointerPosition(event) {
    const r = canvas.getBoundingClientRect(); return { x: event.clientX - r.left, y: event.clientY - r.top };
  }
  canvas.addEventListener('pointerdown', e => {
    const p = pointerPosition(e); pointer = p;
    let nearest = null, distance = 55;
    for (const b of blobs) for (let i = 0; i < N; i++) {
      const n = b.nodes[i], d = Math.hypot(n.x - p.x, n.y - p.y);
      if (d < distance) { distance = d; nearest = { blob: b, index: i }; }
    }
    if (nearest) {
      dragged = nearest; canvas.classList.add('is-grabbing'); canvas.setPointerCapture(e.pointerId);
      document.getElementById('stretchTip').classList.add('hidden');
      soundPop(.35);
    } else {
      poke(p.x, p.y, .7);
      document.getElementById('stretchTip').classList.add('hidden');
    }
  });
  canvas.addEventListener('pointermove', e => { pointer = pointerPosition(e); });
  function release() {
    if (!dragged) return;
    const b = dragged.blob, n = b.nodes[dragged.index];
    n.vx = (pointer.x - n.x) * .14; n.vy = (pointer.y - n.y) * .14;
    b.pulse = 1; dragged = null; canvas.classList.remove('is-grabbing'); soundPop(.9);
  }
  canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release); canvas.addEventListener('lostpointercapture', release);

  function updateRange(input, output) {
    const value = Number(input.value); input.style.setProperty('--progress', `${(value - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100}%`);
    output.innerHTML = `${value}<span>%</span>`;
  }
  elasticityInput.addEventListener('input', () => updateRange(elasticityInput, document.getElementById('elasticityValue')));
  wobbleInput.addEventListener('input', () => updateRange(wobbleInput, document.getElementById('wobbleValue')));
  gravityButton.addEventListener('click', () => {
    gravityOn = !gravityOn; gravityButton.classList.toggle('is-on', gravityOn); gravityButton.setAttribute('aria-pressed', String(gravityOn));
    document.getElementById('gravityState').innerHTML = `${gravityOn ? 'ON' : 'OFF'} <i></i>`;
  });
  soundButton.addEventListener('click', () => {
    soundOn = !soundOn; document.getElementById('soundLabel').textContent = soundOn ? 'On' : 'Off';
    soundButton.classList.toggle('sound-on', soundOn);
    if (soundOn) soundPop(.25);
  });
  document.getElementById('pokeButton').addEventListener('click', () => poke(width * .5, height * .47, 1.4));
  function reset() { dragged = null; gravityOn = true; gravityButton.classList.add('is-on'); gravityButton.setAttribute('aria-pressed', 'true'); document.getElementById('gravityState').innerHTML = 'ON <i></i>'; initBlobs(); }
  document.getElementById('resetButton').addEventListener('click', reset);
  window.addEventListener('keydown', e => {
    if (e.code === 'Space' && !/INPUT|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); poke(width * .5, height * .47, 1.4); }
    if (e.key.toLowerCase() === 'r') reset();
  });

  let previous = performance.now();
  function animate(now) {
    const dt = Math.min(.025, (now - previous) / 1000); previous = now;
    update(dt); draw(now / 1000);
    const elapsed = Math.floor((now - startedAt) / 1000);
    document.getElementById('sessionTime').textContent = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
    requestAnimationFrame(animate);
  }
  new ResizeObserver(resize).observe(frame);
  resize(); requestAnimationFrame(animate);
})();
