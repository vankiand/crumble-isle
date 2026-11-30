// Crumble Isle - block textures, painted at load time.
//
// Nothing is fetched: every face is a 16x16 canvas filled pixel by pixel from a fixed-seed PRNG, so
// the island's look never drifts. createBlockMaterials() hands back the Lambert material array that
// Crumble.TEX indexes.
(function () {
  'use strict';

  var Crumble = (window.Crumble = window.Crumble || {});
  var PIXELS = 16;

  // Block ids. Air is 0.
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

  // Slots in the material array, in the order createBlockMaterials() returns them.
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

  // mulberry32, so one seed always paints one texture.
  function seedRandom(seed) {
    var state = seed >>> 0;
    return function random() {
      state = (state + 0x6d2b79f5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function choose(random, colours) {
    return colours[Math.floor(random() * colours.length) % colours.length];
  }

  function pixel(ctx, x, y, colour) {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, 1, 1);
  }

  function spot(ctx, x, y, width, height, colour) {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, width, height);
  }

  // Cover the face with a base colour plus scattered light and dark speckles.
  function speckle(ctx, random, base, shades, baseChance) {
    for (var y = 0; y < PIXELS; y++) {
      for (var x = 0; x < PIXELS; x++) {
        pixel(ctx, x, y, random() < baseChance ? base : choose(random, shades));
      }
    }
  }

  function dots(ctx, random, colour, count) {
    for (var i = 0; i < count; i++) {
      pixel(ctx, Math.floor(random() * PIXELS), Math.floor(random() * PIXELS), colour);
    }
  }

  function paintGrassTop(ctx, random) {
    speckle(ctx, random, '#6fd67f', ['#58c76b', '#86e794', '#52bd63', '#95efa1'], 0.7);
    for (var i = 0; i < 16; i++) {
      pixel(ctx, Math.floor(random() * PIXELS), Math.floor(random() * PIXELS), random() < 0.5 ? '#a9f4b4' : '#4fb761');
    }
  }

  // Brown dirt with a ragged row of grass hanging over its top edge.
  function paintGrassSide(ctx, random) {
    speckle(ctx, random, '#a9774c', ['#9a6a42', '#bd8c5c', '#8b5c39', '#b98657'], 0.62);
    var greens = ['#58c76b', '#6fd67f', '#86e794', '#4fb761'];
    for (var x = 0; x < PIXELS; x++) {
      var fringe = 3 + Math.floor(random() * 3);
      for (var y = 0; y < fringe; y++) pixel(ctx, x, y, choose(random, greens));
    }
  }

  function paintDirt(ctx, random) {
    speckle(ctx, random, '#a9774c', ['#96663f', '#c08f5f', '#8a5b37', '#b98657'], 0.66);
    dots(ctx, random, '#7d5033', 9);
  }

  function paintStone(ctx, random) {
    speckle(ctx, random, '#93a7ba', ['#8195a8', '#a8bccd', '#71859a', '#9fb3c4'], 0.62);
    // A single crack wandering down the face.
    var crackX = 4;
    for (var y = 2; y < 14; y++) {
      pixel(ctx, crackX, y, '#68798c');
      if (random() < 0.45) crackX += 1;
    }
  }

  function paintSand(ctx, random) {
    speckle(ctx, random, '#f6e3a3', ['#e9d189', '#fff1c2', '#dfc478', '#f0d998'], 0.7);
    dots(ctx, random, '#cbb069', 12);
  }

  function paintLogBark(ctx, random) {
    speckle(ctx, random, '#7f5538', ['#6c472d', '#946849', '#5c3b25'], 0.55);
    var bark = ['#5f3f28', '#8d6244', '#4f3320'];
    for (var x = 0; x < PIXELS; x++) {
      if (random() >= 0.4) continue;
      var colour = choose(random, bark);
      for (var y = 0; y < PIXELS; y++) {
        if (random() < 0.78) pixel(ctx, x, y, colour);
      }
    }
  }

  // The cut end of a log: square rings stepping out from the middle.
  function paintLogRings(ctx, random) {
    for (var y = 0; y < PIXELS; y++) {
      for (var x = 0; x < PIXELS; x++) {
        var ring = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
        if (Math.floor(ring) % 2 === 0) {
          pixel(ctx, x, y, '#a87b4a');
        } else {
          pixel(ctx, x, y, random() < 0.16 ? '#b98a55' : '#c99a63');
        }
      }
    }
    spot(ctx, 7, 7, 2, 2, '#8e6338');
  }

  function paintPlanks(ctx, random) {
    speckle(ctx, random, '#d8a970', ['#c99a63', '#e6b982', '#b9894f'], 0.64);
    // Board seams every four rows, with staggered end joints.
    for (var y = 3; y < PIXELS; y += 4) {
      for (var x = 0; x < PIXELS; x++) pixel(ctx, x, y, '#a87c47');
    }
    var joints = [3, 11, 6, 13];
    for (var board = 0; board < 4; board++) {
      var top = board * 4;
      for (var row = top; row < Math.min(PIXELS, top + 3); row++) pixel(ctx, joints[board], row, '#a87c47');
    }
    for (var i = 0; i < 10; i++) {
      spot(ctx, Math.floor(random() * PIXELS), Math.floor(random() * PIXELS), 2, 1, random() < 0.5 ? '#b9894f' : '#e6b982');
    }
  }

  function paintLeaves(ctx, random) {
    speckle(ctx, random, '#4cbb6b', ['#3faa5d', '#68d385', '#2f9350', '#57c878'], 0.55);
    for (var i = 0; i < 26; i++) {
      pixel(ctx, Math.floor(random() * PIXELS), Math.floor(random() * PIXELS), random() < 0.45 ? '#2b7d45' : '#7ce09a');
    }
  }

  function makeTexture(seed, painter) {
    var canvas = document.createElement('canvas');
    canvas.width = PIXELS;
    canvas.height = PIXELS;
    var ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    painter(ctx, seedRandom(seed));

    var texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  // One opaque, unlit-textured Lambert material per TEX slot.
  Crumble.createBlockMaterials = function createBlockMaterials() {
    var painters = [
      [1101, paintGrassTop],
      [2203, paintGrassSide],
      [3307, paintDirt],
      [4409, paintStone],
      [5501, paintSand],
      [6607, paintLogBark],
      [7703, paintLogRings],
      [8809, paintPlanks],
      [9901, paintLeaves],
    ];
    return painters.map(function (entry) {
      return new THREE.MeshLambertMaterial({ map: makeTexture(entry[0], entry[1]) });
    });
  };
})();
