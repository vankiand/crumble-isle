// Crumble Isle - the floating voxel island.
//
// The main island is a 48x48 block footprint whose height comes from fixed-seed value noise, so the
// same island appears on every load. Every visible face of the island is merged into one
// BufferGeometry with a material group per texture, and a face is only emitted when the block beside
// it is air - there is never a mesh per block. getBlock/setBlock plus rebuild() are the only doors
// the rest of the game uses.
(function () {
  'use strict';

  var Crumble = (window.Crumble = window.Crumble || {});
  var B = Crumble.BLOCK;
  var T = Crumble.TEX;

  var SX = 48; // footprint, x
  var SZ = 48; // footprint, z
  var SY = 48; // vertical room; the island sits in the lower half

  var CENTER_X = SX / 2;
  var CENTER_Z = SZ / 2;
  var ISLAND_RADIUS = 23.2;

  // Anything outside the dense 48x48x48 array lives in a sparse map: player-built bridges can run
  // past the island's data, and the shard islets sit well outside it, without growing the array.
  // Air is never stored there; clearing a sparse block deletes its key.
  var EXTRA_LIMIT = { min: -96, max: 144, minY: 0, maxY: 96 };

  function blockKey(x, y, z) {
    return x + ',' + y + ',' + z;
  }

  // The five small, stable islets that each carry one Sun Shard: bearing in degrees, distance from
  // the island centre, top layer height, and a per-islet seed. Fixed, so they never move.
  var ISLET_SPECS = [
    { angle: 18, dist: 32, top: 26, seed: 11 },
    { angle: 88, dist: 36, top: 22, seed: 23 },
    { angle: 160, dist: 33, top: 27, seed: 37 },
    { angle: 232, dist: 37, top: 23, seed: 41 },
    { angle: 310, dist: 34, top: 25, seed: 53 },
  ];

  // The six cube faces, counter-clockwise as seen from outside: +X, -X, +Y, -Y, +Z, -Z.
  var FACES = [
    { n: [1, 0, 0], v: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], side: 'side' },
    { n: [-1, 0, 0], v: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], side: 'side' },
    { n: [0, 1, 0], v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], side: 'top' },
    { n: [0, -1, 0], v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], side: 'bottom' },
    { n: [0, 0, 1], v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], side: 'side' },
    { n: [0, 0, -1], v: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], side: 'side' },
  ];
  var QUAD_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
  var QUAD_INDEX = [0, 1, 2, 0, 2, 3];
  var TEX_COUNT = 9;

  function idx(x, y, z) {
    return (y * SZ + z) * SX + x;
  }

  // ---- deterministic value noise -------------------------------------------------

  function hash(seed, x, z) {
    var h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }

  function smooth(t) {
    return t * t * (3 - 2 * t);
  }

  function noise2(seed, x, z) {
    var x0 = Math.floor(x);
    var z0 = Math.floor(z);
    var fx = smooth(x - x0);
    var fz = smooth(z - z0);
    var a = hash(seed, x0, z0);
    var b = hash(seed, x0 + 1, z0);
    var c = hash(seed, x0, z0 + 1);
    var d = hash(seed, x0 + 1, z0 + 1);
    var north = a + (b - a) * fx;
    var south = c + (d - c) * fx;
    return (north + (south - north) * fz) * 2 - 1;
  }

  function fbm(seed, x, z, octaves) {
    var sum = 0;
    var norm = 0;
    var amp = 1;
    var freq = 1;
    for (var i = 0; i < octaves; i++) {
      sum += noise2(seed + i * 7919, x * freq, z * freq) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.07;
    }
    return sum / norm;
  }

  function makeRng(seed) {
    var state = seed >>> 0;
    return function next() {
      state = (state + 0x6d2b79f5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- the island -----------------------------------------------------------------

  function World(seed) {
    this.seed = seed >>> 0;
    this.data = new Uint8Array(SX * SY * SZ);
    this.extra = new Map();
    this.islets = [];
    this.dims = { x: SX, y: SY, z: SZ };
    this.center = { x: CENTER_X, z: CENTER_Z };
    this.islandRadius = ISLAND_RADIUS;
    this.materials = Crumble.createBlockMaterials();
    this.generate();
    this.buildIslets();
    // Rim crumbling draws from this PRNG, so a seed always crumbles the same blocks.
    this.crumbleRng = makeRng(this.seed ^ 0x51ed270b);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.materials);
    this.mesh.frustumCulled = false;
    this.rebuild();
    this.spawnPoint = new THREE.Vector3(
      CENTER_X + 0.5,
      this.surfaceY(CENTER_X, CENTER_Z) + 1,
      CENTER_Z + 0.5
    );
  }

  World.prototype.generate = function () {
    var seed = this.seed;
    for (var z = 0; z < SZ; z++) {
      for (var x = 0; x < SX; x++) {
        var dx = x + 0.5 - CENTER_X;
        var dz = z + 0.5 - CENTER_Z;
        var r = Math.sqrt(dx * dx + dz * dz) / ISLAND_RADIUS;
        if (r > 1) continue;

        // A soft dome with rolling noise on top: high in the middle, tapering to the coast.
        var dome = 1 - r * r;
        var rolling = fbm(seed, x * 0.085, z * 0.085, 3);
        var surface = Math.round(23 + dome * 5.5 + rolling * 2.2);
        if (surface > SY - 8) surface = SY - 8;

        // Thick in the middle, thin at the rim: a lens with a rocky point underneath.
        var thickness = 2 + Math.pow(dome, 0.8) * 27;
        var bottom = Math.round(surface - thickness);
        if (bottom < 0) bottom = 0;

        // The sandy shore follows the coastline, with a little noise so it is not a circle.
        var rim = r > 0.68 + rolling * 0.05;

        for (var y = bottom; y <= surface; y++) {
          var depth = surface - y;
          var type;
          if (rim) {
            type = depth < 2 ? B.SAND : B.STONE;
          } else if (depth === 0) {
            type = B.GRASS;
          } else if (depth < 3) {
            type = B.DIRT;
          } else {
            type = B.STONE;
          }
          this.data[idx(x, y, z)] = type;
        }
      }
    }

    this.plantTrees(makeRng(seed ^ 0x9e3779b9));
  };

  World.prototype.plantTrees = function (rng) {
    var planted = [];
    var tries = 0;
    while (planted.length < 6 && tries < 500) {
      tries++;
      var tx = 7 + Math.floor(rng() * 34);
      var tz = 7 + Math.floor(rng() * 34);
      var dx = tx + 0.5 - CENTER_X;
      var dz = tz + 0.5 - CENTER_Z;
      if (Math.sqrt(dx * dx + dz * dz) / ISLAND_RADIUS > 0.62) continue;
      // Keep the middle clear, so the player always spawns on open grass.
      if (Math.hypot(tx - CENTER_X, tz - CENTER_Z) < 4.5) continue;
      if (this.getBlock(tx, this.surfaceY(tx, tz), tz) !== B.GRASS) continue;

      var clear = true;
      for (var i = 0; i < planted.length; i++) {
        if (Math.abs(planted[i][0] - tx) < 5 && Math.abs(planted[i][1] - tz) < 5) clear = false;
      }
      if (!clear) continue;

      this.plantTree(tx, this.surfaceY(tx, tz) + 1, tz, rng);
      planted.push([tx, tz]);
    }
  };

  World.prototype.plantTree = function (x, baseY, z, rng) {
    var trunk = 4 + Math.floor(rng() * 3); // 4..6 logs tall
    for (var i = 0; i < trunk; i++) this.setRaw(x, baseY + i, z, B.LOG);
    var top = baseY + trunk - 1;

    for (var ly = top - 2; ly <= top + 1; ly++) {
      var radius = ly <= top - 1 ? 2 : 1;
      for (var ox = -radius; ox <= radius; ox++) {
        for (var oz = -radius; oz <= radius; oz++) {
          var edge = Math.abs(ox) === radius && Math.abs(oz) === radius;
          if (edge && rng() < 0.65) continue;
          if (ly === top + 1 && Math.abs(ox) + Math.abs(oz) > 1) continue;
          if (this.getBlock(x + ox, ly, z + oz) === B.AIR) this.setRaw(x + ox, ly, z + oz, B.LEAVES);
        }
      }
    }
  };

  // Five tiny floating islets, one Sun Shard each, at different bearings and heights. They are
  // sparse blocks but merge into the same single mesh, so there is still never a mesh per block.
  // Nothing on an islet ever crumbles.
  World.prototype.buildIslets = function () {
    for (var i = 0; i < ISLET_SPECS.length; i++) {
      var spec = ISLET_SPECS[i];
      var rad = (spec.angle * Math.PI) / 180;
      var cx = Math.round(CENTER_X + Math.cos(rad) * spec.dist);
      var cz = Math.round(CENTER_Z + Math.sin(rad) * spec.dist);
      var rng = makeRng(this.seed ^ Math.imul(spec.seed, 2246822519));
      var top = spec.top;

      for (var dx = -2; dx <= 2; dx++) {
        for (var dz = -2; dz <= 2; dz++) {
          var edge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          var corner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
          if (corner && rng() < 0.7) continue;

          this.setRaw(cx + dx, top, cz + dz, edge ? B.SAND : B.GRASS);
          this.setRaw(cx + dx, top - 1, cz + dz, B.DIRT);
          if (!edge) this.setRaw(cx + dx, top - 2, cz + dz, B.STONE);
        }
      }
      this.setRaw(cx, top - 3, cz, B.STONE);
      this.setRaw(cx, top - 4, cz, B.STONE);

      this.islets.push({ x: cx + 0.5, y: top + 1, z: cz + 0.5, top: top });
    }
  };

  // Top-layer blocks near the main island's coastline: the only blocks the crumbling rim may take.
  // The shard islets live in the sparse map and never appear here, so nothing on them is ever at
  // risk, and the returned list is also bounded to the main island's own grid.
  World.prototype.rimBlocks = function () {
    var blocks = [];
    for (var z = 1; z < SZ - 1; z++) {
      for (var x = 1; x < SX - 1; x++) {
        var dx = x + 0.5 - CENTER_X;
        var dz = z + 0.5 - CENTER_Z;
        var r = Math.sqrt(dx * dx + dz * dz) / ISLAND_RADIUS;
        if (r < 0.64 || r > 1) continue;
        var y = this.surfaceY(x, z);
        if (y < 1) continue;
        if (this.solid(x, y + 1, z)) continue;
        var edge =
          !this.solid(x + 1, y, z) ||
          !this.solid(x - 1, y, z) ||
          !this.solid(x, y, z + 1) ||
          !this.solid(x, y, z - 1);
        if (edge) blocks.push({ x: x, y: y, z: z });
      }
    }
    return blocks;
  };

  World.prototype.getBlock = function (x, y, z) {
    if (x < 0 || y < 0 || z < 0 || x >= SX || y >= SY || z >= SZ) {
      var sparse = this.extra.get(blockKey(x, y, z));
      return sparse === undefined ? B.AIR : sparse;
    }
    return this.data[idx(x, y, z)];
  };

  World.prototype.solid = function (x, y, z) {
    return this.getBlock(x, y, z) !== B.AIR;
  };

  World.prototype.setRaw = function (x, y, z, type) {
    if (x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ) {
      this.data[idx(x, y, z)] = type;
      return true;
    }
    if (y < EXTRA_LIMIT.minY || y > EXTRA_LIMIT.maxY) return false;
    if (x < EXTRA_LIMIT.min || x > EXTRA_LIMIT.max) return false;
    if (z < EXTRA_LIMIT.min || z > EXTRA_LIMIT.max) return false;
    var key = blockKey(x, y, z);
    if (type === B.AIR) this.extra.delete(key);
    else this.extra.set(key, type);
    return true;
  };

  World.prototype.setBlock = function (x, y, z, type) {
    if (!this.setRaw(x, y, z, type)) return false;
    this.rebuild();
    return true;
  };

  // Topmost solid block in a column, or -1 for an empty column.
  World.prototype.surfaceY = function (x, z) {
    for (var y = SY - 1; y >= 0; y--) {
      if (this.solid(x, y, z)) return y;
    }
    return -1;
  };

  function textureFor(type, side) {
    switch (type) {
      case B.GRASS:
        return side === 'top' ? T.GRASS_TOP : side === 'bottom' ? T.DIRT : T.GRASS_SIDE;
      case B.DIRT:
        return T.DIRT;
      case B.SAND:
        return T.SAND;
      case B.LOG:
        return side === 'side' ? T.LOG_BARK : T.LOG_RINGS;
      case B.PLANKS:
        return T.PLANKS;
      case B.LEAVES:
        return T.LEAVES;
      case B.STONE:
      default:
        return T.STONE;
    }
  }

  // Push one visible face into its texture's bucket.
  function emitFace(buckets, texture, nx, ny, nz, ox, oy, oz, face) {
    var bucket = buckets[texture];
    for (var v = 0; v < 4; v++) {
      var corner = face.v[v];
      bucket.pos.push(ox + corner[0], oy + corner[1], oz + corner[2]);
      bucket.nor.push(nx, ny, nz);
      bucket.uv.push(QUAD_UV[v][0], QUAD_UV[v][1]);
    }
    for (var k = 0; k < 6; k++) bucket.idx.push(bucket.verts + QUAD_INDEX[k]);
    bucket.verts += 4;
  }

  // Rebuild the single merged mesh; only faces that touch air are emitted.
  World.prototype.rebuild = function () {
    var self = this;
    var i;
    var f;
    var buckets = [];
    for (i = 0; i < TEX_COUNT; i++) buckets.push({ pos: [], nor: [], uv: [], idx: [], verts: 0 });

    for (var y = 0; y < SY; y++) {
      for (var z = 0; z < SZ; z++) {
        for (var x = 0; x < SX; x++) {
          var type = this.data[idx(x, y, z)];
          if (type === B.AIR) continue;

          for (f = 0; f < FACES.length; f++) {
            var face = FACES[f];
            if (this.solid(x + face.n[0], y + face.n[1], z + face.n[2])) continue;
            emitFace(buckets, textureFor(type, face.side), face.n[0], face.n[1], face.n[2], x, y, z, face);
          }
        }
      }
    }

    // Sparse blocks (bridges past the grid, and the shard islets) merge into the same buckets.
    this.extra.forEach(function (type, key) {
      var parts = key.split(',');
      var bx = Number(parts[0]);
      var by = Number(parts[1]);
      var bz = Number(parts[2]);
      for (var f = 0; f < FACES.length; f++) {
        var face = FACES[f];
        if (self.solid(bx + face.n[0], by + face.n[1], bz + face.n[2])) continue;
        emitFace(buckets, textureFor(type, face.side), face.n[0], face.n[1], face.n[2], bx, by, bz, face);
      }
    });

    var positions = [];
    var normals = [];
    var uvs = [];
    var indices = [];
    var groups = [];
    var offset = 0;

    for (i = 0; i < buckets.length; i++) {
      var bucket = buckets[i];
      if (bucket.verts === 0) continue;
      var start = indices.length;
      var p;
      for (p = 0; p < bucket.pos.length; p++) positions.push(bucket.pos[p]);
      for (p = 0; p < bucket.nor.length; p++) normals.push(bucket.nor[p]);
      for (p = 0; p < bucket.uv.length; p++) uvs.push(bucket.uv[p]);
      for (p = 0; p < bucket.idx.length; p++) indices.push(bucket.idx[p] + offset);
      groups.push([start, bucket.idx.length, i]);
      offset += bucket.verts;
    }

    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    for (i = 0; i < groups.length; i++) {
      geometry.addGroup(groups[i][0], groups[i][1], groups[i][2]);
    }
    geometry.computeBoundingSphere();

    var old = this.mesh.geometry;
    this.mesh.geometry = geometry;
    if (old) old.dispose();
  };

  Crumble.World = World;
  Crumble.WORLD_SIZE = { x: SX, y: SY, z: SZ };
})();
