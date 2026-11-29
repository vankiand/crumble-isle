// Crumble Isle entry point: scene, sky, clouds, pointer-lock look, hotbar and editing.
(function () {
  'use strict';

  var C = window.Crumble;
  var B = C.BLOCK;
  var T = C.TEX;
  var SEED = 20261129;
  var SKY_COLOR = 0x8ed7f7;
  var REACH = 6.5;

  var host = document.getElementById('game');
  var overlay = document.getElementById('title-screen');
  var playHint = document.getElementById('play-hint');
  var hotbarEl = document.getElementById('hotbar');
  var crosshairEl = document.getElementById('crosshair');

  // ---- renderer, camera, sky ----------------------------------------------------

  var renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  host.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(SKY_COLOR);
  scene.fog = new THREE.Fog(SKY_COLOR, 58, 145);

  var camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.08, 500);
  camera.rotation.order = 'YXZ';

  var hemi = new THREE.HemisphereLight(0xdff4ff, 0x7a9a62, 0.78);
  scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xfff3d6, 0.95);
  sun.position.set(60, 90, 30);
  scene.add(sun);
  scene.add(new THREE.AmbientLight(0xffffff, 0.18));

  // ---- world and player ---------------------------------------------------------

  var world = new C.World(SEED);
  scene.add(world.mesh);

  var player = new C.Player(world, camera);
  player.respawn();

  // ---- clouds --------------------------------------------------------------------

  var cloudMaterial = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    emissive: 0xffffff,
    emissiveIntensity: 0.32,
    fog: false,
  });
  var clouds = [];
  var cloudSpecs = [
    { p: [-46, 44, -30], s: [[16, 2.2, 10], [9, 1.8, 8], [-7, 1.6, 5]] },
    { p: [18, 49, -52], s: [[13, 2, 9], [8, 1.6, 7]] },
    { p: [52, 42, 14], s: [[18, 2.4, 11], [10, 1.8, 8], [9, 1.5, 6]] },
    { p: [-24, 47, 44], s: [[12, 2, 9], [7, 1.5, 6]] },
    { p: [4, 52, 26], s: [[20, 2.6, 13], [11, 2, 9]] },
  ];

  cloudSpecs.forEach(function (spec, index) {
    var group = new THREE.Group();
    spec.s.forEach(function (box, i) {
      var mesh = new THREE.Mesh(new THREE.BoxGeometry(box[0], box[1], box[2]), cloudMaterial);
      mesh.position.set(i * 4 - 4, i * 0.6, i * 2 - 2);
      group.add(mesh);
    });
    group.position.set(spec.p[0], spec.p[1], spec.p[2]);
    scene.add(group);
    clouds.push({ group: group, speed: 0.35 + index * 0.08 });
  });

  // ---- hotbar --------------------------------------------------------------------

  var HOTBAR = [
    { id: B.GRASS, name: 'Grass', tex: T.GRASS_TOP, color: '#6fd67f' },
    { id: B.DIRT, name: 'Dirt', tex: T.DIRT, color: '#a9774c' },
    { id: B.STONE, name: 'Stone', tex: T.STONE, color: '#93a7ba' },
    { id: B.SAND, name: 'Sand', tex: T.SAND, color: '#f6e3a3' },
    { id: B.PLANKS, name: 'Planks', tex: T.PLANKS, color: '#d8a970' },
  ];
  var selected = 0;
  var slots = [];

  function textureUrl(index) {
    var material = world.materials[index];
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
    swatch.style.background = item.color;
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

  // ---- pointer lock ----------------------------------------------------------------

  var locked = false;

  function requestLock() {
    var pending = renderer.domElement.requestPointerLock();
    if (pending && typeof pending.catch === 'function') pending.catch(function () {});
  }

  overlay.addEventListener('click', requestLock);

  document.addEventListener('pointerlockchange', function () {
    locked = document.pointerLockElement === renderer.domElement;
    overlay.classList.toggle('hidden', locked);
    hotbarEl.classList.toggle('hidden', !locked);
    crosshairEl.classList.toggle('hidden', !locked);
    if (!locked) playHint.textContent = 'Click to resume';
    keys = Object.create(null);
  });

  document.addEventListener('mousemove', function (event) {
    if (!locked) return;
    player.look(event.movementX || 0, event.movementY || 0);
  });

  // ---- keyboard and mouse input ------------------------------------------------------

  var keys = Object.create(null);

  window.addEventListener('keydown', function (event) {
    if (event.code === 'Space') event.preventDefault();
    keys[event.code] = true;

    if (event.code === 'KeyR') {
      player.respawn();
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

  window.addEventListener('wheel', function (event) {
    if (!locked) return;
    selectSlot(selected + (event.deltaY > 0 ? 1 : -1));
  }, { passive: true });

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

  // ---- voxel raycast and highlight ----------------------------------------------------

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

  // ---- resize and loop -----------------------------------------------------------------

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  var clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.05);

    if (locked) {
      player.update(dt, readInput());
      if (player.position.y < -30) player.respawn();
    } else {
      player.syncCamera();
    }

    for (var i = 0; i < clouds.length; i++) {
      var cloud = clouds[i];
      cloud.group.position.x += cloud.speed * dt;
      if (cloud.group.position.x > 110) cloud.group.position.x = -110;
    }

    updateTarget();
    renderer.render(scene, camera);
  }

  animate();
})();
