// Crumble Isle block textures.
//
// Every texture is painted pixel by pixel on a 16x16 canvas from a fixed seed, so the
// island looks the same on every load. No image files, no network, no external assets.
// createBlockMaterials() returns the THREE material array that world.js indexes into.
(function () {
  'use strict';

  var Crumble = (window.Crumble = window.Crumble || {});
  var SIZE = 16;

  // Solid block ids. 0 is air.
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

  // Material slots, in the order createBlockMaterials() returns them.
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

  // mulberry32: a tiny deterministic PRNG so the textures never change between loads.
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

  function pick(rng, list) {
    return list[Math.floor(rng() * list.length) % list.length];
  }

  // A base colour with scattered darker/lighter pixels: the grain every block shares.
  function speckle(ctx, rng, base, shades, baseChance) {
    for (var y = 0; y < SIZE; y++) {
      for (var x = 0; x < SIZE; x++) {
        ctx.fillStyle = rng() < baseChance ? base : pick(rng, shades);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  function grassTop(ctx, rng) {
    speckle(ctx, rng, '#6fd67f', ['#58c76b', '#86e794', '#52bd63', '#95efa1'], 0.7);
    for (var i = 0; i < 16; i++) {
      ctx.fillStyle = rng() < 0.5 ? '#a9f4b4' : '#4fb761';
      ctx.fillRect(Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), 1, 1);
    }
  }

  // Dirt with a ragged grass fringe hanging over the top edge.
  function grassSide(ctx, rng) {
    speckle(ctx, rng, '#a9774c', ['#9a6a42', '#bd8c5c', '#8b5c39', '#b98657'], 0.62);
    for (var x = 0; x < SIZE; x++) {
      var depth = 3 + Math.floor(rng() * 3);
      for (var y = 0; y < depth; y++) {
        ctx.fillStyle = pick(rng, ['#58c76b', '#6fd67f', '#86e794', '#4fb761']);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }

  function dirt(ctx, rng) {
    speckle(ctx, rng, '#a9774c', ['#96663f', '#c08f5f', '#8a5b37', '#b98657'], 0.66);
    for (var i = 0; i < 9; i++) {
      ctx.fillStyle = '#7d5033';
      ctx.fillRect(Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), 1, 1);
    }
  }

  function stone(ctx, rng) {
    speckle(ctx, rng, '#93a7ba', ['#8195a8', '#a8bccd', '#71859a', '#9fb3c4'], 0.62);
    var cx = 4;
    for (var y = 2; y < 14; y++) {
      ctx.fillStyle = '#68798c';
      ctx.fillRect(cx, y, 1, 1);
      if (rng() < 0.45) cx += 1;
    }
  }

  function sand(ctx, rng) {
    speckle(ctx, rng, '#f6e3a3', ['#e9d189', '#fff1c2', '#dfc478', '#f0d998'], 0.7);
    for (var i = 0; i < 12; i++) {
      ctx.fillStyle = '#cbb069';
      ctx.fillRect(Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), 1, 1);
    }
  }

  function logBark(ctx, rng) {
    speckle(ctx, rng, '#7f5538', ['#6c472d', '#946849', '#5c3b25'], 0.55);
    for (var x = 0; x < SIZE; x++) {
      if (rng() < 0.4) {
        ctx.fillStyle = pick(rng, ['#5f3f28', '#8d6244', '#4f3320']);
        for (var y = 0; y < SIZE; y++) {
          if (rng() < 0.78) ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  }

  function logRings(ctx, rng) {
    for (var y = 0; y < SIZE; y++) {
      for (var x = 0; x < SIZE; x++) {
        var ring = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        if (Math.floor(ring) % 2 === 0) {
          ctx.fillStyle = '#a87b4a';
        } else {
          ctx.fillStyle = rng() < 0.16 ? '#b98a55' : '#c99a63';
        }
        ctx.fillRect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = '#8e6338';
    ctx.fillRect(7, 7, 2, 2);
  }

  function planks(ctx, rng) {
    speckle(ctx, rng, '#d8a970', ['#c99a63', '#e6b982', '#b9894f'], 0.64);
    for (var y = 3; y < SIZE; y += 4) {
      for (var x = 0; x < SIZE; x++) {
        ctx.fillStyle = '#a87c47';
        ctx.fillRect(x, y, 1, 1);
      }
    }
    var joints = [3, 11, 6, 13];
    for (var b = 0; b < 4; b++) {
      var jx = joints[b];
      var top = b * 4;
      for (var yy = top; yy < Math.min(SIZE, top + 3); yy++) {
        ctx.fillStyle = '#a87c47';
        ctx.fillRect(jx, yy, 1, 1);
      }
    }
    for (var i = 0; i < 10; i++) {
      ctx.fillStyle = rng() < 0.5 ? '#b9894f' : '#e6b982';
      ctx.fillRect(Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), 2, 1);
    }
  }

  function leaves(ctx, rng) {
    speckle(ctx, rng, '#4cbb6b', ['#3faa5d', '#68d385', '#2f9350', '#57c878'], 0.55);
    for (var i = 0; i < 26; i++) {
      ctx.fillStyle = rng() < 0.45 ? '#2b7d45' : '#7ce09a';
      ctx.fillRect(Math.floor(rng() * SIZE), Math.floor(rng() * SIZE), 1, 1);
    }
  }

  function paintTexture(seed, draw) {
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

  // Returns the material array indexed by Crumble.TEX.
  Crumble.createBlockMaterials = function createBlockMaterials() {
    var maps = [
      paintTexture(1101, grassTop),
      paintTexture(2203, grassSide),
      paintTexture(3307, dirt),
      paintTexture(4409, stone),
      paintTexture(5501, sand),
      paintTexture(6607, logBark),
      paintTexture(7703, logRings),
      paintTexture(8809, planks),
      paintTexture(9901, leaves),
    ];
    return maps.map(function (map) {
      return new THREE.MeshLambertMaterial({ map: map });
    });
  };
})();
