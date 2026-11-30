// Crumble Isle - the floating island itself.
//
// A 48x48 grid, 48 blocks tall, filled by fixed-seed value noise: a grassy dome that thins to sandy
// shores and tapers into a rocky point below. Every exposed face is merged into one BufferGeometry
// (one material group per texture), so the island is a single mesh however often it changes. Blocks
// outside the dense grid - built bridges and the five shard islets - live in a sparse map that merges
// into the same mesh. getBlock/setBlock/rebuild are the whole public surface.
(function () {
  'use strict';

  var Crumble = (window.Crumble = window.Crumble || {});
  var B = Crumble.BLOCK;
  var T = Crumble.TEX;

  var SX = 48;
  var SY = 48;
  var SZ = 48;
  var MID_X = SX / 2;
  var MID_Z = SZ / 2;
  var RADIUS = 23.2;

  // Safe bounds for sparse blocks: far enough for bridges to reach the islets, never unbounded.
  var SPARSE = { minXZ: -96, maxXZ: 144, minY: 0, maxY: 96 };

  // The five outlying islets: compass bearing in degrees, distance from the island centre, the y of
  // their grassy top layer, and a seed so their ragged edges stay put.
  var ISLETS = [
    { bearing: 18, distance: 32, top: 26, seed: 11 },
    { bearing: 88, distance: 36, top: 22, seed: 23 },
    { bearing: 160, distance: 33, top: 27, seed: 37 },
    { bearing: 232, distance: 37, top: 23, seed: 41 },
    { bearing: 310, distance: 34, top: 25, seed: 53 },
  ];

  // Cube faces wound counter-clockwise from outside: +X, -X, +Y, -Y, +Z, -Z.
  var FACES = [
    { normal: [1, 0, 0], corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], part: 'side' },
    { normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], part: 'side' },
    { normal: [0, 1, 0], corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], part: 'top' },
    { normal: [0, -1, 0], corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], part: 'bottom' },
    { normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], part: 'side' },
    { normal: [0, 0, -1], corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], part: 'side' },
  ];
  var CORNER_UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
  var TRIANGLES = [0, 1, 2, 0, 2, 3];
  var TEXTURE_SLOTS = 9;

  function indexOf(x, y, z) {
    return (y * SZ + z) * SX + x;
  }

  function sparseKey(x, y, z) {
    return x + ',' + y + ',' + z;
  }

  function mulberry32(seed) {
    var state = seed >>> 0;
    return function random() {
      state = (state + 0x6d2b79f5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- deterministic value noise ------------------------------------------------

  function latticeHash(seed, x, z) {
    var h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }

  function ease(t) {
    return t * t * (3 - 2 * t);
  }

  function valueNoise(seed, x, z) {
    var x0 = Math.floor(x);
    var z0 = Math.floor(z);
    var fx = ease(x - x0);
    var fz = ease(z - z0);
    var a = latticeHash(seed, x0, z0);
    var b = latticeHash(seed, x0 + 1, z0);
    var c = latticeHash(seed, x0, z0 + 1);
    var d = latticeHash(seed, x0 + 1, z0 + 1);
    var left = a + (b - a) * fx;
    var right = c + (d - c) * fx;
    return (left + (right - left) * fz) * 2 - 1;
  }

  function fbm(seed, x, z, octaves) {
    var total = 0;
    var weight = 0;
    var amplitude = 1;
    var frequency = 1;
    for (var i = 0; i < octaves; i++) {
      total += valueNoise(seed + i * 7919, x * frequency, z * frequency) * amplitude;
      weight += amplitude;
      amplitude *= 0.5;
      frequency *= 2.07;
    }
    return total / weight;
  }

  // ---- the world ------------------------------------------------------------------

  function World(seed) {
    this.seed = seed >>> 0;
    this.data = new Uint8Array(SX * SY * SZ);
    this.extra = new Map();
    this.islets = [];
    this.dims = { x: SX, y: SY, z: SZ };
    this.center = { x: MID_X, z: MID_Z };
    this.islandRadius = RADIUS;
    this.materials = Crumble.createBlockMaterials();
    this.generate();
    this.buildIslets();
    // Rim crumbling draws from this stream, so a given seed always loses the same blocks.
    this.crumbleRng = mulberry32(this.seed ^ 0x51ed270b);
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.materials);
    this.mesh.frustumCulled = false;
    this.rebuild();
    this.spawnPoint = new THREE.Vector3(MID_X + 0.5, this.surfaceY(MID_X, MID_Z) + 1, MID_Z + 0.5);
  }

  World.prototype.generate = function generate() {
    var seed = this.seed;
    for (var z = 0; z < SZ; z++) {
      for (var x = 0; x < SX; x++) {
        var dx = x + 0.5 - MID_X;
        var dz = z + 0.5 - MID_Z;
        var distance = Math.sqrt(dx * dx + dz * dz) / RADIUS;
        if (distance > 1) continue;

        // A dome with rolling noise on top: tall in the middle, dropping away to the coast.
        var dome = 1 - distance * distance;
        var rolling = fbm(seed, x * 0.085, z * 0.085, 3);
        var surface = Math.round(23 + dome * 5.5 + rolling * 2.2);
        if (surface > SY - 8) surface = SY - 8;

        // A lens of land: thick through the middle, a thin rocky point at the rim.
        var thickness = 2 + Math.pow(dome, 0.8) * 27;
        var bottom = Math.round(surface - thickness);
        if (bottom < 0) bottom = 0;

        // Sandy shore near the coast, nudged by noise so the beach is not a circle.
        var shore = distance > 0.68 + rolling * 0.05;

        for (var y = bottom; y <= surface; y++) {
          var depth = surface - y;
          var type;
          if (shore) {
            type = depth < 2 ? B.SAND : B.STONE;
          } else if (depth === 0) {
            type = B.GRASS;
          } else if (depth < 3) {
            type = B.DIRT;
          } else {
            type = B.STONE;
          }
          this.data[indexOf(x, y, z)] = type;
        }
      }
    }

    this.plantTrees(mulberry32(seed ^ 0x9e3779b9));
  };

  World.prototype.plantTrees = function plantTrees(random) {
    var trees = [];
    var attempts = 0;
    while (trees.length < 6 && attempts < 500) {
      attempts++;
      var tx = 7 + Math.floor(random() * 34);
      var tz = 7 + Math.floor(random() * 34);
      var dx = tx + 0.5 - MID_X;
      var dz = tz + 0.5 - MID_Z;
      if (Math.sqrt(dx * dx + dz * dz) / RADIUS > 0.62) continue;
      // Leave the spawn clearing open.
      if (Math.hypot(tx - MID_X, tz - MID_Z) < 4.5) continue;
      if (this.getBlock(tx, this.surfaceY(tx, tz), tz) !== B.GRASS) continue;

      var roomy = true;
      for (var i = 0; i < trees.length; i++) {
        if (Math.abs(trees[i][0] - tx) < 5 && Math.abs(trees[i][1] - tz) < 5) roomy = false;
      }
      if (!roomy) continue;

      this.growTree(tx, this.surfaceY(tx, tz) + 1, tz, random);
      trees.push([tx, tz]);
    }
  };

  World.prototype.growTree = function growTree(x, baseY, z, random) {
    var trunk = 4 + Math.floor(random() * 3);
    for (var i = 0; i < trunk; i++) this.setRaw(x, baseY + i, z, B.LOG);
    var crown = baseY + trunk - 1;

    for (var ly = crown - 2; ly <= crown + 1; ly++) {
      var spread = ly <= crown - 1 ? 2 : 1;
      for (var ox = -spread; ox <= spread; ox++) {
        for (var oz = -spread; oz <= spread; oz++) {
          var atCorner = Math.abs(ox) === spread && Math.abs(oz) === spread;
          if (atCorner && random() < 0.65) continue;
          if (ly === crown + 1 && Math.abs(ox) + Math.abs(oz) > 1) continue;
          if (this.getBlock(x + ox, ly, z + oz) === B.AIR) this.setRaw(x + ox, ly, z + oz, B.LEAVES);
        }
      }
    }
  };

  // Five tiny floating islets, each carrying one Sun Shard. They are sparse blocks, yet still part of
  // the one merged mesh. Nothing on them ever crumbles.
  World.prototype.buildIslets = function buildIslets() {
    for (var i = 0; i < ISLETS.length; i++) {
      var spec = ISLETS[i];
      var angle = (spec.bearing * Math.PI) / 180;
      var cx = Math.round(MID_X + Math.cos(angle) * spec.distance);
      var cz = Math.round(MID_Z + Math.sin(angle) * spec.distance);
      var random = mulberry32(this.seed ^ Math.imul(spec.seed, 2246822519));
      var top = spec.top;

      for (var dx = -2; dx <= 2; dx++) {
        for (var dz = -2; dz <= 2; dz++) {
          var edge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          var corner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
          if (corner && random() < 0.7) continue;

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

  // Exposed top-layer blocks along the main island's coast: the only blocks the crumbling rim may
  // take. Shard islets live in the sparse map, so they cannot appear here and are never at risk.
  World.prototype.rimBlocks = function rimBlocks() {
    var blocks = [];
    for (var z = 1; z < SZ - 1; z++) {
      for (var x = 1; x < SX - 1; x++) {
        var dx = x + 0.5 - MID_X;
        var dz = z + 0.5 - MID_Z;
        var distance = Math.sqrt(dx * dx + dz * dz) / RADIUS;
        if (distance < 0.64 || distance > 1) continue;
        var y = this.surfaceY(x, z);
        if (y < 1) continue;
        if (this.solid(x, y + 1, z)) continue;
        var onEdge =
          !this.solid(x + 1, y, z) ||
          !this.solid(x - 1, y, z) ||
          !this.solid(x, y, z + 1) ||
          !this.solid(x, y, z - 1);
        if (onEdge) blocks.push({ x: x, y: y, z: z });
      }
    }
    return blocks;
  };

  World.prototype.getBlock = function getBlock(x, y, z) {
    if (x < 0 || y < 0 || z < 0 || x >= SX || y >= SY || z >= SZ) {
      var stored = this.extra.get(sparseKey(x, y, z));
      return stored === undefined ? B.AIR : stored;
    }
    return this.data[indexOf(x, y, z)];
  };

  World.prototype.solid = function solid(x, y, z) {
    return this.getBlock(x, y, z) !== B.AIR;
  };

  World.prototype.setRaw = function setRaw(x, y, z, type) {
    if (x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ) {
      this.data[indexOf(x, y, z)] = type;
      return true;
    }
    if (y < SPARSE.minY || y > SPARSE.maxY) return false;
    if (x < SPARSE.minXZ || x > SPARSE.maxXZ) return false;
    if (z < SPARSE.minXZ || z > SPARSE.maxXZ) return false;
    var key = sparseKey(x, y, z);
    if (type === B.AIR) this.extra.delete(key);
    else this.extra.set(key, type);
    return true;
  };

  World.prototype.setBlock = function setBlock(x, y, z, type) {
    if (!this.setRaw(x, y, z, type)) return false;
    this.rebuild();
    return true;
  };

  // Highest solid block in a column, or -1 when the column is empty.
  World.prototype.surfaceY = function surfaceY(x, z) {
    for (var y = SY - 1; y >= 0; y--) {
      if (this.solid(x, y, z)) return y;
    }
    return -1;
  };

  function textureFor(type, part) {
    switch (type) {
      case B.GRASS:
        return part === 'top' ? T.GRASS_TOP : part === 'bottom' ? T.DIRT : T.GRASS_SIDE;
      case B.DIRT:
        return T.DIRT;
      case B.SAND:
        return T.SAND;
      case B.LOG:
        return part === 'side' ? T.LOG_BARK : T.LOG_RINGS;
      case B.PLANKS:
        return T.PLANKS;
      case B.LEAVES:
        return T.LEAVES;
      case B.STONE:
      default:
        return T.STONE;
    }
  }

  function addFace(buckets, texture, normal, ox, oy, oz, face) {
    var bucket = buckets[texture];
    for (var v = 0; v < 4; v++) {
      var corner = face.corners[v];
      bucket.positions.push(ox + corner[0], oy + corner[1], oz + corner[2]);
      bucket.normals.push(normal[0], normal[1], normal[2]);
      bucket.uvs.push(CORNER_UV[v][0], CORNER_UV[v][1]);
    }
    for (var k = 0; k < TRIANGLES.length; k++) bucket.indices.push(bucket.vertices + TRIANGLES[k]);
    bucket.vertices += 4;
  }

  // Rebuild the merged mesh; only faces with air on the far side make it in.
  World.prototype.rebuild = function rebuild() {
    var self = this;
    var i;
    var f;
    var buckets = [];
    for (i = 0; i < TEXTURE_SLOTS; i++) buckets.push({ positions: [], normals: [], uvs: [], indices: [], vertices: 0 });

    for (var y = 0; y < SY; y++) {
      for (var z = 0; z < SZ; z++) {
        for (var x = 0; x < SX; x++) {
          var type = this.data[indexOf(x, y, z)];
          if (type === B.AIR) continue;

          for (f = 0; f < FACES.length; f++) {
            var face = FACES[f];
            if (this.solid(x + face.normal[0], y + face.normal[1], z + face.normal[2])) continue;
            addFace(buckets, textureFor(type, face.part), face.normal, x, y, z, face);
          }
        }
      }
    }

    // Sparse blocks - bridges past the grid and the shard islets - join the same buckets.
    this.extra.forEach(function (type, key) {
      var parts = key.split(',');
      var bx = Number(parts[0]);
      var by = Number(parts[1]);
      var bz = Number(parts[2]);
      for (var f = 0; f < FACES.length; f++) {
        var face = FACES[f];
        if (self.solid(bx + face.normal[0], by + face.normal[1], bz + face.normal[2])) continue;
        addFace(buckets, textureFor(type, face.part), face.normal, bx, by, bz, face);
      }
    });

    var positions = [];
    var normals = [];
    var uvs = [];
    var indices = [];
    var groups = [];
    var vertexOffset = 0;

    for (i = 0; i < buckets.length; i++) {
      var bucket = buckets[i];
      if (bucket.vertices === 0) continue;
      var start = indices.length;
      var p;
      for (p = 0; p < bucket.positions.length; p++) positions.push(bucket.positions[p]);
      for (p = 0; p < bucket.normals.length; p++) normals.push(bucket.normals[p]);
      for (p = 0; p < bucket.uvs.length; p++) uvs.push(bucket.uvs[p]);
      for (p = 0; p < bucket.indices.length; p++) indices.push(bucket.indices[p] + vertexOffset);
      groups.push([start, bucket.indices.length, i]);
      vertexOffset += bucket.vertices;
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

    var previous = this.mesh.geometry;
    this.mesh.geometry = geometry;
    if (previous) previous.dispose();
  };

  Crumble.World = World;
  Crumble.WORLD_SIZE = { x: SX, y: SY, z: SZ };
})();
