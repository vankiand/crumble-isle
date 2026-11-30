// Crumble Isle - the entry point.
//
// Sets up the renderer, sky and clouds, then runs the whole game: pointer-lock look, walking and
// jumping, DDA block breaking and placing with a five-slot hotbar, the five glowing Sun Shards, the
// crumbling rim, the HUD, the win/lose flow and the staged screenshot scenes.
(function () {
  'use strict';

  var C = window.Crumble;
  var B = C.BLOCK;
  var T = C.TEX;

  // ?seed=N reproduces a run; the default is fixed, so the island is the same every load.
  // ?shot=start|play|end stages a screenshot and sets window.__shotReady once a frame has rendered.
  var query = new URLSearchParams(window.location.search);
  var SHOT = query.get('shot');
  var seedValue = parseInt(query.get('seed'), 10);
  var SEED = isFinite(seedValue) ? seedValue >>> 0 : 20261129;

  var SKY = 0x8ed7f7;
  var REACH = 6.5;
  var SHARD_TOTAL = 5;
  var SHARD_PICKUP = 1.5;
  var CRUMBLE_EVERY = 25;
  var CRUMBLE_WARNING = 3;

  var host = document.getElementById('game');
  var titleScreen = document.getElementById('title-screen');
  var playHint = document.getElementById('play-hint');
  var hotbarEl = document.getElementById('hotbar');
  var crosshairEl = document.getElementById('crosshair');
  var hudEl = document.getElementById('hud');
  var shardsEl = document.getElementById('shards');
  var timerEl = document.getElementById('timer');
  var warningEl = document.getElementById('warning');
  var winEl = document.getElementById('win-screen');
  var winTimeEl = document.getElementById('win-time');
  var loseEl = document.getElementById('lose-screen');

  // 'title' before a run, 'playing' during one, 'won' or 'lost' after it.
  var state = 'title';
  var runStart = 0;
  var elapsed = 0;
  var locked = false;
  var shotReady = false;
  var shotFrames = 0;

  // ---- renderer, scene, lighting ----------------------------------------------------

  var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY);
  scene.fog = new THREE.Fog(SKY, 58, 145);

  var camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.08, 500);
  camera.rotation.order = 'YXZ';

  scene.add(new THREE.HemisphereLight(0xdff4ff, 0x7a9a62, 0.78));
  var sun = new THREE.DirectionalLight(0xfff3d6, 0.95);
  sun.position.set(60, 90, 30);
  scene.add(sun);
  scene.add(new THREE.AmbientLight(0xffffff, 0.18));

  // ---- world and player -----------------------------------------------------------------

  var world = new C.World(SEED);
  scene.add(world.mesh);

  var player = new C.Player(world, camera);
  player.respawn();

  // ---- clouds -----------------------------------------------------------------------------

  var cloudMaterial = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.32,
    fog: false,
  });
  var clouds = [];
  var cloudLayout = [
    { at: [-46, 44, -30], puffs: [[16, 2.2, 10], [9, 1.8, 8], [-7, 1.6, 5]] },
    { at: [18, 49, -52], puffs: [[13, 2, 9], [8, 1.6, 7]] },
    { at: [52, 42, 14], puffs: [[18, 2.4, 11], [10, 1.8, 8], [9, 1.5, 6]] },
    { at: [-24, 47, 44], puffs: [[12, 2, 9], [7, 1.5, 6]] },
    { at: [4, 52, 26], puffs: [[20, 2.6, 13], [11, 2, 9]] },
  ];

  cloudLayout.forEach(function (layout, index) {
    var group = new THREE.Group();
    layout.puffs.forEach(function (size, i) {
      var puff = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), cloudMaterial);
      puff.position.set(i * 4 - 4, i * 0.6, i * 2 - 2);
      group.add(puff);
    });
    group.position.set(layout.at[0], layout.at[1], layout.at[2]);
    scene.add(group);
    clouds.push({ group: group, speed: 0.35 + index * 0.08 });
  });

  // ---- sound: synthesised with WebAudio, no audio files ------------------------------------

  var audio = null;
  var crackBuffer = null;

  function ensureAudio() {
    if (!audio) {
      var AudioCtor = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        audio = new AudioCtor();
      } catch (err) {
        return null;
      }
    }
    if (audio.state === 'suspended' && audio.resume) audio.resume();
    return audio;
  }

  function rngFor(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // A rising three-note arpeggio when a Sun Shard is collected.
  function playChime() {
    var ctx = ensureAudio();
    if (!ctx) return;
    var now = ctx.currentTime;
    var notes = [880, 1174.7, 1568];
    for (var i = 0; i < notes.length; i++) {
      var at = now + i * 0.06;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = i === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(notes[i], at);
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.14, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, at + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.6);
    }
  }

  // A short band-passed noise burst: the warning crack of stone about to give way.
  function playCrack() {
    var ctx = ensureAudio();
    if (!ctx) return;
    if (!crackBuffer) {
      var length = Math.floor(ctx.sampleRate * 0.45);
      crackBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      var data = crackBuffer.getChannelData(0);
      var random = rngFor(7331);
      for (var i = 0; i < length; i++) {
        var t = i / length;
        data[i] = (random() * 2 - 1) * Math.pow(1 - t, 2.2);
      }
    }
    var now = ctx.currentTime;
    var source = ctx.createBufferSource();
    source.buffer = crackBuffer;
    var band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.setValueAtTime(1100, now);
    band.frequency.exponentialRampToValueAtTime(320, now + 0.4);
    band.Q.value = 0.9;
    var gain = ctx.createGain();
    gain.gain.setValueAtTime(0.4, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    source.connect(band);
    band.connect(gain);
    gain.connect(ctx.destination);
    source.start(now);
  }

  // ---- Sun Shards ----------------------------------------------------------------------------

  var shards = [];
  var shardsCollected = 0;
  var glowTexture = makeGlowTexture();

  function makeGlowTexture() {
    var size = 128;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    var grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 246, 205, 1)');
    grad.addColorStop(0.32, 'rgba(255, 208, 96, 0.55)');
    grad.addColorStop(1, 'rgba(255, 190, 60, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    var texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  function buildShards() {
    for (var i = 0; i < world.islets.length; i++) {
      var islet = world.islets[i];
      var group = new THREE.Group();

      var core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.36, 0),
        new THREE.MeshLambertMaterial({ color: 0xffe08a, emissive: 0xffb02e, emissiveIntensity: 1 })
      );
      core.scale.set(1, 1.9, 1);
      group.add(core);

      var halo = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: glowTexture,
          color: 0xffe4a0,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          fog: false,
        })
      );
      halo.scale.set(2.8, 2.8, 1);
      group.add(halo);

      group.add(new THREE.PointLight(0xffc447, 1.7, 14, 1.6));
      group.position.set(islet.x, islet.y + 0.95, islet.z);
      scene.add(group);

      shards.push({
        group: group,
        core: core,
        halo: halo,
        baseY: islet.y + 0.95,
        phase: i * 1.7,
        alive: true,
      });
    }
    shardsCollected = 0;
    updateShardHud();
  }

  function updateShardHud() {
    shardsEl.textContent = 'Shards ' + shardsCollected + '/' + SHARD_TOTAL;
  }

  function collectShard(shard) {
    shard.alive = false;
    scene.remove(shard.group);
    shard.core.geometry.dispose();
    shard.core.material.dispose();
    shard.halo.material.dispose();
    shardsCollected++;
    updateShardHud();
    playChime();
    if (shardsCollected >= SHARD_TOTAL) winRun();
  }

  function updateShards(dt, time) {
    for (var i = 0; i < shards.length; i++) {
      var shard = shards[i];
      if (!shard.alive) continue;
      shard.group.rotation.y += dt * 1.9;
      shard.core.rotation.y += dt * 0.7;
      shard.group.position.y = shard.baseY + Math.sin(time * 2 + shard.phase) * 0.13;
      shard.halo.material.opacity = 0.72 + Math.sin(time * 3 + shard.phase) * 0.18;
    }
  }

  function tryCollectShards() {
    if (state !== 'playing') return;
    var px = player.position.x;
    var py = player.position.y + 0.9;
    var pz = player.position.z;
    for (var i = 0; i < shards.length; i++) {
      var shard = shards[i];
      if (!shard.alive) continue;
      var at = shard.group.position;
      var dx = at.x - px;
      var dy = at.y - py;
      var dz = at.z - pz;
      if (dx * dx + dy * dy + dz * dz <= SHARD_PICKUP * SHARD_PICKUP) collectShard(shard);
    }
  }

  // ---- the crumbling rim -----------------------------------------------------------------------

  var crumble = null;
  var crumbleTimer = 0;

  function beginCrumble() {
    var blocks = world.rimBlocks();
    var spawn = world.spawnPoint;
    var candidates = [];
    for (var i = 0; i < blocks.length; i++) {
      var b = blocks[i];
      // Never right where the player stands, nor within 2 blocks of them.
      var px = b.x + 0.5 - player.position.x;
      var pz = b.z + 0.5 - player.position.z;
      if (px * px + pz * pz <= 4) continue;
      // Never within 3 blocks of spawn.
      var sx = b.x + 0.5 - spawn.x;
      var sz = b.z + 0.5 - spawn.z;
      if (sx * sx + sz * sz <= 9) continue;
      candidates.push(b);
    }
    if (candidates.length === 0) return;

    var pick = Math.min(candidates.length - 1, Math.floor(world.crumbleRng() * candidates.length));
    var chosen = candidates[pick];
    var mesh = new THREE.Mesh(
      new THREE.BoxGeometry(1.06, 1.06, 1.06),
      new THREE.MeshLambertMaterial({
        color: 0xffd27a,
        emissive: 0xff7a2e,
        emissiveIntensity: 0.8,
        transparent: true,
        opacity: 0.96,
      })
    );
    mesh.position.set(chosen.x + 0.5, chosen.y + 0.5, chosen.z + 0.5);
    scene.add(mesh);
    crumble = { x: chosen.x, y: chosen.y, z: chosen.z, mesh: mesh, t: 0, phase: 'shake', vy: 0 };
    warningEl.classList.remove('hidden');
    playCrack();
  }

  function stopCrumble() {
    if (crumble) {
      scene.remove(crumble.mesh);
      crumble.mesh.geometry.dispose();
      crumble.mesh.material.dispose();
      crumble = null;
    }
    crumbleTimer = 0;
    warningEl.classList.add('hidden');
  }

  function updateCrumble(dt) {
    if (state !== 'playing') return;
    if (!crumble) {
      crumbleTimer += dt;
      if (crumbleTimer >= CRUMBLE_EVERY) {
        crumbleTimer = 0;
        beginCrumble();
      }
      return;
    }

    var c = crumble;
    c.t += dt;

    if (c.phase === 'shake') {
      // Three seconds of warning: the block jitters and flashes hot orange in place.
      var jitter = 0.055;
      c.mesh.position.set(
        c.x + 0.5 + Math.sin(c.t * 58) * jitter,
        c.y + 0.5 + Math.sin(c.t * 44 + 1.3) * jitter * 0.7,
        c.z + 0.5 + Math.cos(c.t * 63) * jitter
      );
      var flash = 0.5 + 0.5 * Math.sin(c.t * 14);
      c.mesh.material.emissiveIntensity = 0.35 + flash * 1.2;
      c.mesh.material.color.setRGB(1, 0.82 - flash * 0.28, 0.48 - flash * 0.3);
      if (c.t >= CRUMBLE_WARNING) {
        c.phase = 'fall';
        c.t = 0;
        world.setBlock(c.x, c.y, c.z, B.AIR);
        c.mesh.position.set(c.x + 0.5, c.y + 0.5, c.z + 0.5);
        warningEl.classList.add('hidden');
      }
      return;
    }

    // Gone over the edge, tumbling into the sky.
    c.vy -= 22 * dt;
    c.mesh.position.y += c.vy * dt;
    c.mesh.rotation.x += dt * 2.6;
    c.mesh.rotation.z += dt * 1.9;
    c.mesh.material.opacity = Math.max(0, 1 - c.t / 1.6);
    if (c.t >= 1.6) {
      scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      c.mesh.material.dispose();
      crumble = null;
    }
  }

  // ---- win, lose, fresh run ----------------------------------------------------------------------

  function elapsedSeconds() {
    return runStart ? (performance.now() - runStart) / 1000 : 0;
  }

  function formatTime(seconds) {
    var whole = Math.max(0, Math.floor(seconds));
    var minutes = Math.floor(whole / 60);
    var secs = whole % 60;
    return minutes + ':' + (secs < 10 ? '0' : '') + secs;
  }

  function winRun() {
    if (state === 'won') return;
    state = 'won';
    stopCrumble();
    updateShardHud();
    winTimeEl.textContent = formatTime(elapsedSeconds());
    syncOverlays();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function loseRun() {
    if (state !== 'playing') return;
    state = 'lost';
    stopCrumble();
    syncOverlays();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // A staged screenshot that shows the game itself rather than the title card.
  var stagedScene = SHOT === 'play' || SHOT === 'end';

  function syncOverlays() {
    titleScreen.classList.toggle('hidden', stagedScene || locked || state === 'won' || state === 'lost');
    winEl.classList.toggle('hidden', state !== 'won');
    loseEl.classList.toggle('hidden', state !== 'lost');
    var playing = state === 'playing' && (locked || SHOT === 'play');
    hudEl.classList.toggle('hidden', !playing);
    hotbarEl.classList.toggle('hidden', !playing);
    crosshairEl.classList.toggle('hidden', !playing);
    if (state !== 'playing') warningEl.classList.add('hidden');
  }

  function disposeShards() {
    for (var i = 0; i < shards.length; i++) {
      scene.remove(shards[i].group);
      if (shards[i].alive) {
        shards[i].core.geometry.dispose();
        shards[i].core.material.dispose();
        shards[i].halo.material.dispose();
      }
    }
    shards = [];
  }

  // Start over: new island, shards back in place, clock at zero.
  function resetRun() {
    stopCrumble();
    disposeShards();

    scene.remove(world.mesh);
    world.mesh.geometry.dispose();
    for (var i = 0; i < world.materials.length; i++) {
      if (world.materials[i].map) world.materials[i].map.dispose();
      world.materials[i].dispose();
    }
    world = new C.World(SEED);
    scene.add(world.mesh);
    player.world = world;
    player.respawn();

    buildShards();
    crumbleTimer = 0;
    runStart = performance.now();
    state = 'playing';
    timerEl.textContent = '0:00';
    syncOverlays();
  }

  // ---- screenshot staging: ?shot=start|play|end ---------------------------------------------------

  function stageShot() {
    if (SHOT === 'start') {
      state = 'title';
      syncOverlays();
      return;
    }
    if (SHOT === 'play') {
      state = 'playing';
      runStart = performance.now();
      // Stand out near the coast and look across the gap at the first shard islet: the glowing Sun
      // Shard, the island's edge and the sky all sit inside the frame, well clear of the trees.
      var bearing = (20 * Math.PI) / 180;
      var px = Math.floor(world.center.x + Math.cos(bearing) * 17) + 0.5;
      var pz = Math.floor(world.center.z + Math.sin(bearing) * 17) + 0.5;
      var ground = world.surfaceY(Math.floor(px), Math.floor(pz));
      player.position.set(px, ground >= 0 ? ground + 1 : 28, pz);
      player.velocity.set(0, 0, 0);
      var islet = world.islets[0];
      player.yaw = Math.atan2(-(islet.x - px), -(islet.z - pz));
      player.pitch = -0.12;
      player.syncCamera();
      syncOverlays();
      return;
    }
    if (SHOT === 'end') {
      state = 'playing';
      runStart = performance.now() - 143000;
      shardsCollected = SHARD_TOTAL;
      updateShardHud();
      winRun();
    }
  }

  // ---- hotbar --------------------------------------------------------------------------------------

  var HOTBAR = [
    { id: B.GRASS, name: 'Grass', tex: T.GRASS_TOP, colour: '#6fd67f' },
    { id: B.DIRT, name: 'Dirt', tex: T.DIRT, colour: '#a9774c' },
    { id: B.STONE, name: 'Stone', tex: T.STONE, colour: '#93a7ba' },
    { id: B.SAND, name: 'Sand', tex: T.SAND, colour: '#f6e3a3' },
    { id: B.PLANKS, name: 'Planks', tex: T.PLANKS, colour: '#d8a970' },
  ];
  var selected = 0;
  var slots = [];

  function textureUrl(slotIndex) {
    var material = world.materials[slotIndex];
    if (!material || !material.map || !material.map.image) return null;
    try {
      return material.map.image.toDataURL();
    } catch (err) {
      return null;
    }
  }

  HOTBAR.forEach(function (item, index) {
    var slot = document.createElement('div');
    slot.className = 'slot';
    slot.title = item.name;

    var number = document.createElement('span');
    number.className = 'index';
    number.textContent = String(index + 1);

    var swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = item.colour;
    var url = textureUrl(item.tex);
    if (url) {
      swatch.style.backgroundImage = 'url(' + url + ')';
      swatch.style.backgroundSize = 'cover';
      swatch.style.imageRendering = 'pixelated';
    }

    var name = document.createElement('span');
    name.className = 'name';
    name.textContent = item.name;

    slot.appendChild(number);
    slot.appendChild(swatch);
    slot.appendChild(name);
    hotbarEl.appendChild(slot);
    slots.push(slot);
  });

  function selectSlot(index) {
    selected = (index + HOTBAR.length) % HOTBAR.length;
    slots.forEach(function (slot, i) {
      slot.classList.toggle('selected', i === selected);
    });
  }
  selectSlot(0);

  // ---- pointer lock ---------------------------------------------------------------------------------

  function requestLock() {
    var pending = renderer.domElement.requestPointerLock();
    if (pending && typeof pending.catch === 'function') pending.catch(function () {});
  }

  titleScreen.addEventListener('click', function () {
    ensureAudio();
    requestLock();
  });

  winEl.addEventListener('click', function () {
    ensureAudio();
    resetRun();
    requestLock();
  });

  document.addEventListener('pointerlockchange', function () {
    locked = document.pointerLockElement === renderer.domElement;
    if (locked && state === 'title') {
      state = 'playing';
      runStart = performance.now();
    }
    if (!locked) playHint.textContent = state === 'title' ? 'Click to play' : 'Click to resume';
    keys = Object.create(null);
    syncOverlays();
  });

  document.addEventListener('mousemove', function (event) {
    if (!locked) return;
    player.look(event.movementX || 0, event.movementY || 0);
  });

  // ---- keyboard and mouse -----------------------------------------------------------------------------

  var keys = Object.create(null);

  window.addEventListener('keydown', function (event) {
    if (event.code === 'Space') event.preventDefault();
    keys[event.code] = true;

    if (event.code === 'KeyR') {
      ensureAudio();
      if (state === 'lost') {
        resetRun();
        requestLock();
      } else if (state === 'playing') {
        player.respawn();
      }
      return;
    }
    if (event.code.indexOf('Digit') === 0) {
      var n = Number(event.code.slice(5));
      if (n >= 1 && n <= HOTBAR.length) selectSlot(n - 1);
    }
  });

  window.addEventListener('keyup', function (event) {
    keys[event.code] = false;
  });

  window.addEventListener('blur', function () {
    keys = Object.create(null);
  });

  window.addEventListener(
    'wheel',
    function (event) {
      if (!locked) return;
      selectSlot(selected + (event.deltaY > 0 ? 1 : -1));
    },
    { passive: true }
  );

  document.addEventListener('contextmenu', function (event) {
    event.preventDefault();
  });

  function readInput() {
    return {
      forward: (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0),
      right: (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0),
      jump: !!keys.Space,
      sprint: !!(keys.ShiftLeft || keys.ShiftRight),
    };
  }

  // ---- voxel raycast and target highlight ---------------------------------------------------------------

  // Amanatides-Woo grid traversal: step cell to cell and report the first solid block with the
  // normal of the face the ray entered.
  function raycastVoxel(origin, direction, maxDistance) {
    var x = Math.floor(origin.x);
    var y = Math.floor(origin.y);
    var z = Math.floor(origin.z);

    var stepX = direction.x > 0 ? 1 : direction.x < 0 ? -1 : 0;
    var stepY = direction.y > 0 ? 1 : direction.y < 0 ? -1 : 0;
    var stepZ = direction.z > 0 ? 1 : direction.z < 0 ? -1 : 0;

    var deltaX = stepX !== 0 ? Math.abs(1 / direction.x) : Infinity;
    var deltaY = stepY !== 0 ? Math.abs(1 / direction.y) : Infinity;
    var deltaZ = stepZ !== 0 ? Math.abs(1 / direction.z) : Infinity;

    var nextX = stepX !== 0 ? ((stepX > 0 ? x + 1 : x) - origin.x) / direction.x : Infinity;
    var nextY = stepY !== 0 ? ((stepY > 0 ? y + 1 : y) - origin.y) / direction.y : Infinity;
    var nextZ = stepZ !== 0 ? ((stepZ > 0 ? z + 1 : z) - origin.z) / direction.z : Infinity;

    var normal = [0, 0, 0];
    var travelled = 0;

    while (travelled <= maxDistance) {
      if (world.solid(x, y, z)) {
        return { x: x, y: y, z: z, nx: normal[0], ny: normal[1], nz: normal[2] };
      }
      if (nextX < nextY && nextX < nextZ) {
        x += stepX;
        travelled = nextX;
        nextX += deltaX;
        normal = [-stepX, 0, 0];
      } else if (nextY < nextZ) {
        y += stepY;
        travelled = nextY;
        nextY += deltaY;
        normal = [0, -stepY, 0];
      } else {
        z += stepZ;
        travelled = nextZ;
        nextZ += deltaZ;
        normal = [0, 0, -stepZ];
      }
    }
    return null;
  }

  var highlight = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006)),
    new THREE.LineBasicMaterial({ color: 0x16303f, transparent: true, opacity: 0.85 })
  );
  highlight.visible = false;
  scene.add(highlight);

  var target = null;
  var lookDirection = new THREE.Vector3();

  function updateTarget() {
    if (!locked) {
      target = null;
      highlight.visible = false;
      return;
    }
    camera.getWorldDirection(lookDirection);
    target = raycastVoxel(camera.position, lookDirection, REACH);
    if (target) {
      highlight.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
      highlight.visible = true;
    } else {
      highlight.visible = false;
    }
  }

  function breakBlock() {
    if (!target) return;
    world.setBlock(target.x, target.y, target.z, B.AIR);
  }

  function placeBlock() {
    if (!target) return;
    var x = target.x + target.nx;
    var y = target.y + target.ny;
    var z = target.z + target.nz;
    if (y < 0 || y >= world.dims.y) return;
    if (world.solid(x, y, z)) return;
    if (player.overlapsBlock(x, y, z)) return;
    world.setBlock(x, y, z, HOTBAR[selected].id);
  }

  document.addEventListener('mousedown', function (event) {
    if (!locked) return;
    if (event.button === 0) breakBlock();
    else if (event.button === 2) placeBlock();
  });

  // ---- resize and the main loop --------------------------------------------------------------------------

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  var clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);
    elapsed += dt;

    if (locked && state === 'playing') {
      player.update(dt, readInput());
      if (player.position.y < -20) loseRun();
    } else {
      player.syncCamera();
    }

    for (var i = 0; i < clouds.length; i++) {
      var cloud = clouds[i];
      cloud.group.position.x += cloud.speed * dt;
      if (cloud.group.position.x > 110) cloud.group.position.x = -110;
    }

    updateShards(dt, elapsed);
    tryCollectShards();
    updateCrumble(dt);
    updateTarget();
    if (state === 'playing') timerEl.textContent = formatTime(elapsedSeconds());
    renderer.render(scene, camera);

    if (SHOT && !shotReady) {
      shotFrames++;
      if (shotFrames >= 2) {
        shotReady = true;
        window.__shotReady = true;
      }
    }
  }

  buildShards();
  syncOverlays();
  if (SHOT) stageShot();

  animate();
})();
