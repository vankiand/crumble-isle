// Crumble Isle - procedural block textures.
//
// There are no image files and no network requests here. Each of the nine block faces is painted
// one pixel at a time onto a 16x16 canvas using a fixed seed, so the island's look never changes
// between loads. createBlockMaterials() hands back the material array that world.js indexes with
// Crumble.TEX.
(function () {
  'use strict';

  var Crumble = (window.Crumble = window.Crumble || {});
  var SIZE = 16;

  // Solid block ids. 0 means air.
  Crumble.BLOCK = {
    AIR: 0,
    GRASS: 1,
    DIRT: 2,
    STONE: 3,
    SAND: 4,
    LOG: 5,
    PLANKS: 6,
    LEAVES: 7,
  };

  // Material slots, in the exact order createBlockMaterials() returns them.
  Crumble.TEX = {
    GRASS_TOP: 0,
    GRASS_SIDE: 1,
    DIRT: 2,
    STONE: 3,
    SAND: 4,
    LOG_BARK: 5,
    LOG_RINGS: 6,
    PLANKS: 7,
    LEAVES: 8,
  };

  // mulberry32, a tiny deterministic PRNG: a texture can never drift between loads.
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

  function choose(rng, list) {
    return list[Math.floor(rng() * list.length) % list.length];
  }

  function dot(ctx, x, y, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  }

  // The common grain: a base colour with darker and lighter pixels scattered through it.
  function grain(ctx, rng, base, shades, baseChance) {
    for (var y = 0; y < SIZE; y++) {
      for (var x = 0; x < SIZE; x++) {
        dot(ctx, x, y, rng() < baseChance ? base : choose(rng, shades));
      }
    }
  }

  function sprinkle(ctx, rng, color, count) {
    for (var i = 0; i < count; i++) {
      dot(ctx, Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), color);
    }
  }

  function grassTop(ctx, rng) {
    grain(ctx, rng, '#6fd67f', ['#58c76b', '#86e794', '#52bd63', '#95efa1'], 0.7);
    for (var i = 0; i < 16; i++) {
      dot(ctx, Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), rng() < 0.5 ? '#a9f4b4' : '#4fb761');
    }
  }

  // Dirt with a ragged fringe of grass clinging to its top edge.
  function grassSide(ctx, rng) {
    grain(ctx, rng, '#a9774c', ['#9a6a42', '#bd8c5c', '#8b5c39', '#b98657'], 0.62);
    var greens = ['#58c76b', '#6fd67f', '#86e794', '#4fb761'];
    for (var x = 0; x < SIZE; x++) {
      var depth = 3 + Math.floor(rng() * 3);
      for (var y = 0; y < depth; y++) dot(ctx, x, y, choose(rng, greens));
    }
  }

  function dirt(ctx, rng) {
    grain(ctx, rng, '#a9774c', ['#96663f', '#c08f5f', '#8a5b37', '#b98657'], 0.66);
    sprinkle(ctx, rng, '#7d5033', 9);
  }

  function stone(ctx, rng) {
    grain(ctx, rng, '#93a7ba', ['#8195a8', '#a8bccd', '#71859a', '#9fb3c4'], 0.62);
    // One wandering dark crack down the face.
    var cx = 4;
    for (var y = 2; y < 14; y++) {
      dot(ctx, cx, y, '#68798c');
      if (rng() < 0.45) cx += 1;
    }
  }

  function sand(ctx, rng) {
    grain(ctx, rng, '#f6e3a3', ['#e9d189', '#fff1c2', '#dfc478', '#f0d998'], 0.7);
    sprinkle(ctx, rng, '#cbb069', 12);
  }

  function logBark(ctx, rng) {
    grain(ctx, rng, '#7f5538', ['#6c472d', '#946849', '#5c3b25'], 0.55);
    var bark = ['#5f3f28', '#8d6244', '#4f3320'];
    for (var x = 0; x < SIZE; x++) {
      if (rng() >= 0.4) continue;
      var color = choose(rng, bark);
      for (var y = 0; y < SIZE; y++) {
        if (rng() < 0.78) dot(ctx, x, y, color);
      }
    }
  }

  // Concentric square rings around the trunk, like the cut end of a felled log.
  function logRings(ctx, rng) {
    for (var y = 0; y < SIZE; y++) {
      for (var x = 0; x < SIZE; x++) {
        var ring = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        if (Math.floor(ring) % 2 === 0) {
          dot(ctx, x, y, '#a87b4a');
        } else {
          dot(ctx, x, y, rng() < 0.16 ? '#b98a55' : '#c99a63');
        }
      }
    }
    ctx.fillStyle = '#8e6338';
    ctx.fillRect(7, 7, 2, 2);
  }

  function planks(ctx, rng) {
    grain(ctx, rng, '#d8a970', ['#c99a63', '#e6b982', '#b9894f'], 0.64);
    // A seam every four pixels, with the vertical joints staggered board to board.
    for (var y = 3; y < SIZE; y += 4) {
      for (var x = 0; x < SIZE; x++) dot(ctx, x, y, '#a87c47');
    }
    var joints = [3, 11, 6, 13];
    for (var board = 0; board < 4; board++) {
      var top = board * 4;
      for (var yy = top; yy < Math.min(SIZE, top + 3); yy++) dot(ctx, joints[board], yy, '#a87c47');
    }
    for (var i = 0; i < 10; i++) {
      ctx.fillStyle = rng() < 0.5 ? '#b9894f' : '#e6b982';
      ctx.fillRect(Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), 2, 1);
    }
  }

  function leaves(ctx, rng) {
    grain(ctx, rng, '#4cbb6b', ['#3faa5d', '#68d385', '#2f9350', '#57c878'], 0.55);
    for (var i = 0; i < 26; i++) {
      dot(ctx, Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), rng() < 0.45 ? '#2b7d45' : '#7ce09a');
    }
  }

  function paint(seed, draw) {
    var canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    draw(ctx, makeRng(seed));

    var map = new THREE.CanvasTexture(canvas);
    map.magFilter = THREE.NearestFilter;
    map.minFilter = THREE.NearestMipmapLinearFilter;
    map.generateMipmaps = true;
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  // The material array, indexed by Crumble.TEX.
  Crumble.createBlockMaterials = function createBlockMaterials() {
    var maps = [
      paint(1101, grassTop),
      paint(2203, grassSide),
      paint(3307, dirt),
      paint(4409, stone),
      paint(5501, sand),
      paint(6607, logBark),
      paint(7703, logRings),
      paint(8809, planks),
      paint(9901, leaves),
    ];
    return maps.map(function (map) {
      return new THREE.MeshLambertMaterial({ map: map });
    });
  };
})();
