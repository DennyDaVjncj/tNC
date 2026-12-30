(() => {
  const canvas = document.querySelector('#game-canvas');
  const ctx = canvas.getContext('2d');
  const overlay = document.querySelector('#overlay');
  const startButton = document.querySelector('#start-button');
  const pauseButton = document.querySelector('#pause-button');
  const keys = new Set();
  const controls = { left: false, right: false, drill: false };
  const shipScale = 0.8;
  const shipBottomMargin = 0.05;
  const shipHeight = 27 * shipScale;
  const crystalReserveCapacity = 12;
  function getShipY() {
    return height * (1 - shipBottomMargin) - shipHeight;
  }

  const layers = [
    { name: 'CRUST', start: 0, end: 35, note: 'The journey begins beneath your feet.', color: '#28201a', accent: '#c8875b', threat: 'MODERATE', field: 'Loose shale and fractured stone. A straightforward start, if you keep your bearings.' },
    { name: 'UPPER MANTLE', start: 35, end: 660, note: 'The rock begins to breathe.', color: '#382019', accent: '#db7049', threat: 'ELEVATED', field: 'The mantle is alive with shifting rock. Watch for sudden fractures.' },
    { name: 'LOWER MANTLE', start: 660, end: 2890, note: 'Pressure presses in from every side.', color: '#421d18', accent: '#e65f3f', threat: 'HIGH', field: 'Crushing pressure, superheated stone. Your drill will run hot down here.' },
    { name: 'OUTER CORE', start: 2890, end: 5150, note: 'An ocean of iron, churning.', color: '#4d1e16', accent: '#f0653c', threat: 'SEVERE', field: 'A turbulent sea of liquid iron. Thermal vents are active. Keep moving.' },
    { name: 'INNER CORE', start: 5150, end: 6371, note: 'The very heart of our world.', color: '#552418', accent: '#ff9a48', threat: 'EXTREME', field: 'Solid iron. Temperatures beyond imagination. The center is close.' }
  ];

  const game = {
    mode: 'ready',
    depth: 0,
    x: 0.5,
    hull: 3,
    heat: 0,
    power: 100,
    crystals: 0,
    distance: 0,
    objects: [],
    particles: [],
    worldScroll: 0,
    spawnDistance: 0,
    lastTime: 0,
    invulnerable: 0,
    shake: 0,
    toastTimer: 0,
    layerIndex: 0,
    milestone616Reached: false,
    boostDrainAccumulator: 0
  };

  let width = 900;
  let height = 620;
  let dpr = 1;
  let audioContext;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  function currentLayerIndex(depth = game.depth) {
    return Math.min(layers.length - 1, layers.findIndex((layer) => depth < layer.end) < 0 ? layers.length - 1 : layers.findIndex((layer) => depth < layer.end));
  }

  function layerProgress(depth = game.depth) {
    const layer = layers[currentLayerIndex(depth)];
    return Math.max(0, Math.min(1, (depth - layer.start) / (layer.end - layer.start)));
  }

  function setOverlay(title, copy, buttonText) {
    document.querySelector('#overlay-title').innerHTML = title;
    document.querySelector('#overlay-copy').textContent = copy;
    startButton.querySelector('span:first-child').textContent = buttonText;
    overlay.classList.remove('hidden');
  }

  function begin() {
    if (game.mode === 'playing') return;
    if (game.mode === 'ready' || game.mode === 'over' || game.mode === 'won') resetGame();
    game.mode = 'playing';
    game.lastTime = performance.now();
    overlay.classList.add('hidden');
    canvas.parentElement.classList.add('playing');
    pauseButton.innerHTML = 'Ⅱ <span>PAUSE</span>';
    pauseButton.setAttribute('aria-label', 'Pause game');
    updateHud();
    wakeAudio();
  }

  function resetGame() {
    Object.assign(game, {
      mode: 'ready', depth: 0, x: .5, hull: 3, heat: 0, power: 100,
      crystals: 0, distance: 0, objects: [], particles: [], worldScroll: 0,
      spawnDistance: 0, lastTime: 0, invulnerable: 0, shake: 0,
      toastTimer: 0, layerIndex: 0, milestone616Reached: false,
      boostDrainAccumulator: 0
    });
    canvas.parentElement.classList.remove('playing');
    controls.left = controls.right = controls.drill = false;
    updateHud();
  }

  function pause() {
    if (game.mode === 'playing') {
      game.mode = 'paused';
      setOverlay('A moment<br />to <em>breathe.</em>', 'The deep can wait. Your expedition is safe for now.', 'RESUME DESCENT');
      canvas.parentElement.classList.remove('playing');
      pauseButton.innerHTML = '▶ <span>RESUME</span>';
      pauseButton.setAttribute('aria-label', 'Resume game');
      updateHud();
    } else if (game.mode === 'paused') {
      begin();
    }
  }

  function wakeAudio() {
    if (!audioContext) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) audioContext = new AudioContext();
    }
    if (audioContext?.state === 'suspended') audioContext.resume();
  }

  function beep(frequency, duration = .08, type = 'sine', volume = .035) {
    if (!audioContext) return;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + duration);
  }

  function spawnObject() {
    const layer = currentLayerIndex();
    const roll = Math.random();
    let type = roll < .49 ? 'rock' : roll < .66 ? 'crystal' : roll < .9 ? 'rock' : 'vent';
    if (game.hull < 3 && roll < .035) type = 'repair';
    if (game.depth > 2890 && roll > .78) type = 'vent';
    const lane = Math.floor(Math.random() * 7);
    game.objects.push({
      type, x: .13 + lane * .123 + (Math.random() - .5) * .035,
      y: -35, radius: type === 'rock' ? 13 + Math.random() * 12 : type === 'vent' ? 18 : 8,
      phase: Math.random() * Math.PI * 2,
      color: layers[layer].accent,
      passed: false,
      breaking: false,
      breakAge: 0
    });
  }

  function spawnBurst(x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 25 + Math.random() * 100;
      game.particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, life: .35 + Math.random() * .45, maxLife: .8, color, size: 1 + Math.random() * 2.5 });
    }
  }

  function spawnRockBreak(object) {
    const x = object.x * width;
    for (let i = 0; i < 22; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const angle = (side < 0 ? Math.PI : 0) + (Math.random() - .5) * 1.2;
      const speed = 35 + Math.random() * 95;
      game.particles.push({
        x: x + side * object.radius * .18,
        y: object.y,
        vx: Math.cos(angle) * speed + side * 18,
        vy: Math.sin(angle) * speed - 20,
        life: .65 + Math.random() * .55,
        maxLife: 1.2,
        color: i % 3 === 0 ? '#b69a78' : object.color,
        size: 1.5 + Math.random() * 4
      });
    }
  }

  function showToast(message) {
    const toast = document.querySelector('#toast');
    toast.textContent = message;
    toast.classList.add('visible');
    game.toastTimer = 1.6;
  }

  function update(dt) {
    if (game.mode !== 'playing') return;
    const layerIndex = currentLayerIndex();
    const boostHeld = keys.has(' ') && game.crystals > 0;
    const drilling = boostHeld || controls.drill || keys.has('ArrowDown') || keys.has('s');
    if (boostHeld) {
      game.boostDrainAccumulator += dt * (crystalReserveCapacity / 3);
      while (game.boostDrainAccumulator >= 1 && game.crystals > 0) {
        game.crystals--;
        game.boostDrainAccumulator--;
      }
    } else {
      game.boostDrainAccumulator = 0;
    }
    const steer = (keys.has('ArrowRight') || keys.has('d') || controls.right ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') || controls.left ? 1 : 0);
    const velocityMultiplier = game.milestone616Reached ? 1.05 : 1;
    const obstacleDifficulty = game.milestone616Reached ? 1.05 : 1;
    const speed = (drilling ? 99 : 66) * velocityMultiplier;

    game.distance += speed * dt;
    game.worldScroll = (game.worldScroll + speed * dt) % 80;
    game.depth = game.distance * .22;
    if (!game.milestone616Reached && game.depth >= 616) {
      game.milestone616Reached = true;
      showToast('616 KM MILESTONE  +5% VELOCITY  +5% OBSTACLE DIFFICULTY');
      beep(392, .18, 'triangle', .06);
    }

    const difficulty = (1 + layerIndex * .2 + Math.min(1.3, game.depth / 4500)) * obstacleDifficulty;
    game.x = Math.max(.095, Math.min(.905, game.x + steer * dt * 0.805));
    game.heat = Math.max(0, game.heat + (drilling ? (11 + layerIndex * 1.8) : -14) * dt);
    game.power = Math.max(0, game.power - (drilling ? .8 : .17) * dt);
    game.invulnerable = Math.max(0, game.invulnerable - dt);
    game.shake = Math.max(0, game.shake - dt * 20);
    game.toastTimer = Math.max(0, game.toastTimer - dt);
    if (game.toastTimer === 0) document.querySelector('#toast').classList.remove('visible');

    game.spawnDistance += dt * (1.1 + difficulty * .3);
    while (game.spawnDistance >= 1) {
      game.spawnDistance -= 1;
      spawnObject();
    }

    const playerX = game.x * width;
    const playerY = getShipY();
    for (const object of game.objects) {
      object.y += speed * dt * 1.45;
      object.phase += dt * 2;
      if (object.breaking) {
        object.breakAge += dt;
        if (object.breakAge >= .8) object.passed = true;
        continue;
      }
      const objectX = object.x * width;
      if (object.type === 'vent' && object.y > playerY - 44 && object.y < playerY + 36 && Math.abs(objectX - playerX) < 44 && Math.sin(object.phase * .75) > -.2 && game.invulnerable <= 0) {
        hitPlayer();
        object.passed = true;
      }
      const radius = object.type === 'rock' ? object.radius + 9 : object.type === 'vent' ? 14 : 12;
      if (object.type !== 'vent' && object.y > playerY - radius && object.y < playerY + radius && Math.abs(objectX - playerX) < radius + 9.6 && !object.passed) {
        if (object.type === 'repair') {
          game.hull = Math.min(3, game.hull + 1);
          spawnBurst(objectX, object.y, '#80c69a', 16);
          beep(620, .14, 'sine', .06);
          showToast('HULL INTEGRITY RESTORED');
        } else if (object.type === 'crystal') {
          game.crystals = Math.min(crystalReserveCapacity, game.crystals + 1);
          game.power = Math.min(100, game.power + 12);
          spawnBurst(objectX, object.y, '#f4d28b', 14);
          beep(760, .11, 'sine', .05);
          showToast('CRYSTAL SECURED  +12% POWER');
        } else if (drilling && game.heat < 80) {
          game.heat += 18;
          object.breaking = true;
          object.breakAge = 0;
          spawnRockBreak(object);
          beep(135, .12, 'sawtooth', .025);
        } else {
          hitPlayer();
        }
        object.passed = true;
      }
      if (object.y > height + 40) object.passed = true;
    }
    game.objects = game.objects.filter((object) => !object.passed || object.y < height + 40);

    for (const particle of game.particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 30 * dt;
      particle.life -= dt;
    }
    game.particles = game.particles.filter((particle) => particle.life > 0);

    if (game.heat >= 100) {
      game.heat = 65;
      hitPlayer();
      showToast('DRILL OVERHEAT — SYSTEMS DAMAGED');
    }
    if (game.power <= 0) {
      game.mode = 'over';
      canvas.parentElement.classList.remove('playing');
      setOverlay('Power<br /><em>exhausted.</em>', 'Your cell is empty and the center is still out of reach. Gather crystals to keep the expedition alive.', 'TRY AGAIN');
      pauseButton.innerHTML = '↻ <span>RESTART</span>';
    }
    if (game.depth >= 6371) {
      game.depth = 6371;
      game.mode = 'won';
      canvas.parentElement.classList.remove('playing');
      setOverlay('You found<br /><em>the center.</em>', `Earth's heart, ${game.crystals} crystals, and one extraordinary journey.`, 'DESCEND AGAIN');
      pauseButton.innerHTML = '↻ <span>RESTART</span>';
      beep(523, .35, 'sine', .07);
    }
    const nextLayer = currentLayerIndex();
    if (nextLayer !== game.layerIndex) {
      game.layerIndex = nextLayer;
      showToast(`ENTERING ${layers[nextLayer].name}`);
      beep(240, .24, 'triangle', .05);
    }
    updateHud();
  }

  function hitPlayer() {
    if (game.invulnerable > 0) return;
    game.hull--;
    game.invulnerable = 1.5;
    game.shake = 8;
    spawnBurst(game.x * width, getShipY(), '#f08057', 18);
    beep(90, .22, 'sawtooth', .06);
    showToast('IMPACT — HULL INTEGRITY LOST');
    if (game.hull <= 0) {
      game.mode = 'over';
      canvas.parentElement.classList.remove('playing');
      setOverlay('The deep<br /><em>prevails.</em>', `Expedition ended at ${Math.floor(game.depth).toLocaleString()} km. The center is still waiting.`, 'TRY AGAIN');
      pauseButton.innerHTML = '↻ <span>RESTART</span>';
    }
  }

  function updateHud() {
    const layerIndex = currentLayerIndex();
    const layer = layers[layerIndex];
    document.querySelector('#depth-value').textContent = Math.floor(game.depth).toLocaleString('en-US', { minimumIntegerDigits: 3 });
    document.querySelector('#depth-track-fill').style.width = `${Math.min(100, game.depth / 6371 * 100)}%`;
    document.querySelector('#layer-name').textContent = layer.name;
    document.querySelector('#layer-note').textContent = layer.note;
    document.querySelector('#layer-index').innerHTML = `${String(layerIndex + 1).padStart(2, '0')} <span>/ 05</span>`;
    document.querySelector('#field-note').textContent = layer.field;
    document.querySelector('#vent-status').textContent = layerIndex < 2 ? 'DORMANT' : layerIndex < 3 ? 'ACTIVE' : 'ERUPTING';
    document.querySelector('#integrity').setAttribute('aria-label', `${game.hull} of 3 hull points remaining`);
    [...document.querySelectorAll('#integrity i')].forEach((segment, index) => segment.classList.toggle('lost', index >= game.hull));
    document.querySelector('#crystal-count').textContent = String(game.crystals).padStart(2, '0');
    document.querySelector('#reserve-fill').style.width = `${Math.min(100, game.crystals / crystalReserveCapacity * 100)}%`;
    document.querySelector('#heat-fill').style.width = `${game.heat}%`;
    document.querySelector('#heat-value').textContent = game.heat > 80 ? 'CRITICAL' : game.heat > 55 ? 'HOT' : game.heat > 25 ? 'WARM' : 'COOL';
    document.querySelector('#power-fill').style.width = `${game.power}%`;
    document.querySelector('#power-value').textContent = `${Math.ceil(game.power)}%`;
    const boosting = (keys.has(' ') && game.crystals > 0) || controls.drill || keys.has('ArrowDown') || keys.has('s');
    const currentVelocity = (boosting ? 99 : 66) * (game.milestone616Reached ? 1.05 : 1);
    document.querySelector('#velocity').textContent = game.mode === 'playing' ? `${Math.round(currentVelocity)} M/S` : '—';
    document.querySelector('#status-label').textContent = game.mode === 'playing' ? 'DESCENT IN PROGRESS' : game.mode === 'paused' ? 'EXPEDITION PAUSED' : game.mode === 'over' ? 'SIGNAL LOST' : game.mode === 'won' ? 'MISSION COMPLETE' : 'AWAITING LAUNCH';
    const status = document.querySelector('.status-indicator');
    status.style.background = game.mode === 'playing' ? '#e39067' : game.mode === 'won' ? '#d4ae69' : '#77766d';
    status.style.boxShadow = game.mode === 'playing' ? '0 0 10px #e39067' : 'none';
  }

  function drawBackground() {
    const layer = layers[currentLayerIndex()];
    const gradient = ctx.createLinearGradient(0, 0, 0, height);
    gradient.addColorStop(0, '#171512');
    gradient.addColorStop(.4, layer.color);
    gradient.addColorStop(1, '#17120f');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    const center = width * .5;
    const shaftWidth = width * (.63 - currentLayerIndex() * .025);
    const left = center - shaftWidth / 2;
    ctx.fillStyle = '#100f0d99';
    ctx.fillRect(0, 0, left, height);
    ctx.fillRect(left + shaftWidth, 0, width - left - shaftWidth, height);
    ctx.strokeStyle = `${layer.accent}25`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, 0); ctx.lineTo(left, height);
    ctx.moveTo(left + shaftWidth, 0); ctx.lineTo(left + shaftWidth, height);
    ctx.stroke();

    for (let y = -80 + game.worldScroll; y < height; y += 80) {
      const seed = Math.floor((y + game.distance) / 80);
      ctx.strokeStyle = `${layer.accent}10`;
      ctx.beginPath();
      ctx.moveTo(left + 8, y);
      ctx.lineTo(left + 12 + Math.abs(Math.sin(seed * 3.1)) * (shaftWidth - 24), y + 20 + Math.abs(Math.cos(seed)) * 30);
      ctx.stroke();
      for (let side = 0; side < 2; side++) {
        const x = side === 0 ? left + 10 + Math.abs(Math.sin(seed * 1.3)) * 28 : left + shaftWidth - 10 - Math.abs(Math.cos(seed * 2)) * 28;
        ctx.fillStyle = `${layer.accent}${seed % 4 === 0 ? '32' : '18'}`;
        ctx.beginPath();
        ctx.ellipse(x, y + 25, 2 + (seed % 3), 10 + (seed % 8), seed * .3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.fillStyle = `rgba(255,132,73,${.035 + layerProgress() * .09})`;
    ctx.fillRect(left, 0, shaftWidth, height);
  }

  function drawRock(object) {
    const x = object.x * width;
    ctx.save();
    ctx.translate(x, object.y);
    ctx.rotate(object.phase * .1);
    ctx.fillStyle = '#292722';
    ctx.strokeStyle = `${object.color}98`;
    ctx.lineWidth = 1.2;
    const drawRockShape = () => {
      ctx.beginPath();
      for (let i = 0; i < 7; i++) {
        const angle = i / 7 * Math.PI * 2;
        const radius = object.radius * (.72 + .28 * Math.sin(i * 5 + object.phase));
        const px = Math.cos(angle) * radius;
        const py = Math.sin(angle) * radius * .75;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    if (!object.breaking) {
      drawRockShape();
      ctx.strokeStyle = '#ffffff10';
      ctx.beginPath(); ctx.moveTo(-object.radius * .3, -object.radius * .2); ctx.lineTo(object.radius * .16, -object.radius * .48); ctx.stroke();
    } else {
      const progress = Math.min(1, object.breakAge / .8);
      ctx.globalAlpha = 1 - progress * .9;
      ctx.save();
      ctx.translate(-object.radius * progress * 1.05, object.radius * progress * .18);
      ctx.rotate(-progress * .22);
      ctx.beginPath(); ctx.rect(-object.radius * 2, -object.radius * 2, object.radius * 2, object.radius * 4); ctx.clip();
      ctx.scale(1 - progress * .25, 1 - progress * .25);
      drawRockShape();
      ctx.restore();

      ctx.save();
      ctx.translate(object.radius * progress * 1.05, object.radius * progress * .18);
      ctx.rotate(progress * .22);
      ctx.beginPath(); ctx.rect(0, -object.radius * 2, object.radius * 2, object.radius * 4); ctx.clip();
      ctx.scale(1 - progress * .25, 1 - progress * .25);
      drawRockShape();
      ctx.restore();

      ctx.globalAlpha = 1 - progress * .7;
      ctx.strokeStyle = '#d0b18a';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-2, -object.radius * .7); ctx.lineTo(3, -object.radius * .1); ctx.lineTo(-1, object.radius * .55); ctx.stroke();
    }
    ctx.restore();
  }

  function drawObject(object) {
    const x = object.x * width;
    if (object.type === 'rock') {
      drawRock(object);
    } else if (object.type === 'crystal') {
      ctx.save();
      ctx.translate(x, object.y);
      ctx.rotate(Math.sin(object.phase) * .13);
      ctx.shadowColor = '#f2ce86';
      ctx.shadowBlur = 17;
      ctx.fillStyle = '#f1cc7d';
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 0); ctx.lineTo(0, 10); ctx.lineTo(-7, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff0bd';
      ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(2, 0); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill();
      ctx.restore();
    } else if (object.type === 'repair') {
      ctx.save();
      ctx.translate(x, object.y);
      ctx.rotate(Math.sin(object.phase) * .08);
      ctx.shadowColor = '#80c69a';
      ctx.shadowBlur = 14;
      ctx.fillStyle = '#80c69a';
      ctx.fillRect(-4, -10, 8, 20);
      ctx.fillRect(-10, -4, 20, 8);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#c9efd5';
      ctx.lineWidth = 1;
      ctx.strokeRect(-12, -12, 24, 24);
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(x, object.y);
      const active = Math.sin(object.phase * .75) > -.2;
      ctx.fillStyle = active ? '#f07845' : '#6a3826';
      ctx.shadowColor = '#f05b32';
      ctx.shadowBlur = active ? 16 : 3;
      ctx.beginPath(); ctx.ellipse(0, 0, 8, object.radius * .75, 0, 0, Math.PI * 2); ctx.fill();
      if (active) {
        ctx.strokeStyle = '#ffb16b';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(0, -object.radius * (.9 + Math.sin(object.phase) * .25)); ctx.lineTo(4, 0); ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawShip(time) {
    const x = game.x * width;
    const y = getShipY();
    const drilling = (keys.has(' ') && game.crystals > 0) || controls.drill || keys.has('ArrowDown') || keys.has('s');
    const wobble = Math.sin(time / 160) * 1.5;
    ctx.save();
    ctx.translate(x + (game.shake ? (Math.random() - .5) * game.shake : 0), y + wobble);
    ctx.scale(shipScale, shipScale);
    if (game.invulnerable > 0 && Math.floor(time / 90) % 2 === 0) ctx.globalAlpha = .45;
    ctx.shadowColor = '#f3945b';
    ctx.shadowBlur = drilling ? 18 : 8;
    ctx.fillStyle = '#db956b';
    ctx.beginPath(); ctx.moveTo(0, -19); ctx.lineTo(13, 6); ctx.lineTo(7, 13); ctx.lineTo(-7, 13); ctx.lineTo(-13, 6); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#372720';
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(5, 3); ctx.lineTo(-5, 3); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e8a878';
    ctx.fillRect(-18, 8, 8, 3); ctx.fillRect(10, 8, 8, 3);
    ctx.fillStyle = drilling ? '#ffe29a' : '#f08754';
    ctx.beginPath(); ctx.moveTo(-5, 13); ctx.lineTo(0, 21 + Math.random() * 6); ctx.lineTo(5, 13); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function render(time) {
    ctx.save();
    if (game.shake > 0) ctx.translate((Math.random() - .5) * game.shake, (Math.random() - .5) * game.shake);
    drawBackground();
    for (const object of game.objects) drawObject(object);
    for (const particle of game.particles) {
      ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
    }
    ctx.globalAlpha = 1;
    if (game.mode !== 'ready') drawShip(time);
    const vignette = ctx.createRadialGradient(width / 2, height * .45, height * .1, width / 2, height * .45, height * .75);
    vignette.addColorStop(.5, 'transparent');
    vignette.addColorStop(1, '#0b0a09b0');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  function frame(time) {
    const dt = Math.min(.04, (time - (game.lastTime || time)) / 1000);
    game.lastTime = time;
    update(dt);
    render(time);
    requestAnimationFrame(frame);
  }

  startButton.addEventListener('click', () => {
    if (game.mode === 'paused') {
      begin();
      return;
    }
    begin();
  });
  pauseButton.addEventListener('click', () => {
    if (game.mode === 'playing' || game.mode === 'paused') pause();
    else if (game.mode === 'over' || game.mode === 'won') {
      resetGame();
      begin();
    }
  });
  window.addEventListener('keydown', (event) => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowDown', ' '].includes(event.key)) event.preventDefault();
    if (event.key === 'Escape' || event.key.toLowerCase() === 'p') {
      pause();
      return;
    }
    keys.add(event.key === ' ' ? ' ' : event.key);
    if (game.mode === 'ready' && [' ', 'ArrowDown', 'Enter'].includes(event.key)) begin();
  });
  window.addEventListener('keyup', (event) => keys.delete(event.key === ' ' ? ' ' : event.key));
  window.addEventListener('blur', () => {
    keys.clear();
    controls.left = controls.right = controls.drill = false;
    if (game.mode === 'playing') pause();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (game.mode !== 'playing' || event.pointerType === 'touch') return;
    if (!window.matchMedia('(pointer: fine)').matches) return;

    const bounds = canvas.getBoundingClientRect();
    game.x = Math.max(0.095, Math.min(0.905, (event.clientX - bounds.left) / bounds.width));
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (game.mode !== 'playing' || event.pointerType === 'touch') return;
    if (!window.matchMedia('(pointer: fine)').matches) return;

    event.preventDefault();
    controls.drill = true;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointerup', (event) => {
    controls.drill = false;
    if (canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
  });
  canvas.addEventListener('pointercancel', () => {
    controls.drill = false;
  });
  document.querySelectorAll('[data-control]').forEach((button) => {
    const control = button.dataset.control;
    const press = (event) => { event.preventDefault(); controls[control] = true; if (game.mode === 'ready') begin(); };
    const release = (event) => { event.preventDefault(); controls[control] = false; };
    button.addEventListener('pointerdown', press);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('pointerleave', release);
  });

  setOverlay('The world<br />below <em>begins.</em>', 'One pilot. Six thousand kilometers of pressure, heat, and the unknown. Find a way to the center.', 'BEGIN DESCENT');
  updateHud();
  requestAnimationFrame(frame);
})();
