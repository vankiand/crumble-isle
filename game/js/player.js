// Crumble Isle - first-person movement and collision.
//
// The body is an AABB measuring 0.6 wide, 1.8 tall and 0.6 deep, anchored at the feet. Each axis
// is resolved separately against the voxel grid so the player slides cleanly along walls. The
// camera rides at eye height near the top of the box and is aimed by yaw/pitch from mouse deltas.
(function () {
  'use strict';

  var Crumble = (window.Crumble = window.Crumble || {});

  var HALF_WIDTH = 0.3;
  var HEIGHT = 1.8;
  var EYE_HEIGHT = 1.62;

  var GRAVITY = 30;
  var JUMP_SPEED = 9.6;
  var WALK_SPEED = 5.4;
  var SPRINT_SPEED = 8.6;
  var MAX_FALL = 48;
  var EPS = 1e-4;

  function Player(world, camera) {
    this.world = world;
    this.camera = camera;
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.spawn = new THREE.Vector3();
    this.respawn();
  }

  Player.prototype.setSpawn = function (point) {
    this.spawn.copy(point);
  };

  Player.prototype.respawn = function () {
    this.position.copy(this.world.spawnPoint);
    this.velocity.set(0, 0, 0);
    this.yaw = Math.PI * 0.25;
    this.pitch = -0.12;
    this.onGround = false;
    this.syncCamera();
  };

  Player.prototype.look = function (dx, dy) {
    var sensitivity = 0.0022;
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    var limit = Math.PI / 2 - 0.02;
    if (this.pitch > limit) this.pitch = limit;
    if (this.pitch < -limit) this.pitch = -limit;
  };

  Player.prototype.syncCamera = function () {
    this.camera.position.set(this.position.x, this.position.y + EYE_HEIGHT, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  };

  // Sweep the box against every solid voxel it touches, resolving only the given axis.
  Player.prototype.collide = function (axis) {
    var p = this.position;
    var minX = Math.floor(p.x - HALF_WIDTH);
    var maxX = Math.floor(p.x + HALF_WIDTH - EPS);
    var minY = Math.floor(p.y);
    var maxY = Math.floor(p.y + HEIGHT - EPS);
    var minZ = Math.floor(p.z - HALF_WIDTH);
    var maxZ = Math.floor(p.z + HALF_WIDTH - EPS);

    for (var y = minY; y <= maxY; y++) {
      for (var z = minZ; z <= maxZ; z++) {
        for (var x = minX; x <= maxX; x++) {
          if (!this.world.solid(x, y, z)) continue;

          if (axis === 'x') {
            if (this.velocity.x > 0) p.x = x - HALF_WIDTH - EPS;
            else if (this.velocity.x < 0) p.x = x + 1 + HALF_WIDTH + EPS;
            this.velocity.x = 0;
            return;
          }

          if (axis === 'z') {
            if (this.velocity.z > 0) p.z = z - HALF_WIDTH - EPS;
            else if (this.velocity.z < 0) p.z = z + 1 + HALF_WIDTH + EPS;
            this.velocity.z = 0;
            return;
          }

          // Vertical: stop under a ceiling, or land on top of a block.
          if (this.velocity.y > 0) {
            p.y = y - HEIGHT - EPS;
          } else {
            p.y = y + 1;
            this.onGround = true;
          }
          this.velocity.y = 0;
          return;
        }
      }
    }
  };

  Player.prototype.update = function (dt, input) {
    if (input.jump && this.onGround) {
      this.velocity.y = JUMP_SPEED;
      this.onGround = false;
    }

    // Movement follows the camera's facing, flattened onto the ground plane.
    var sin = Math.sin(this.yaw);
    var cos = Math.cos(this.yaw);
    var wishX = -sin * input.forward + cos * input.right;
    var wishZ = -cos * input.forward - sin * input.right;
    var length = Math.hypot(wishX, wishZ);
    if (length > 1e-5) {
      wishX /= length;
      wishZ /= length;
    }

    var speed = input.sprint ? SPRINT_SPEED : WALK_SPEED;
    // Firmer grip on the ground than in the air.
    var blend = 1 - Math.exp(-(this.onGround ? 16 : 5) * dt);
    this.velocity.x += (wishX * speed - this.velocity.x) * blend;
    this.velocity.z += (wishZ * speed - this.velocity.z) * blend;

    this.velocity.y -= GRAVITY * dt;
    if (this.velocity.y < -MAX_FALL) this.velocity.y = -MAX_FALL;

    this.position.x += this.velocity.x * dt;
    this.collide('x');
    this.position.z += this.velocity.z * dt;
    this.collide('z');

    this.onGround = false;
    this.position.y += this.velocity.y * dt;
    this.collide('y');

    this.syncCamera();
  };

  // Would a fresh voxel at (x, y, z) intersect the player's box?
  Player.prototype.overlapsBlock = function (x, y, z) {
    var p = this.position;
    return (
      p.x + HALF_WIDTH > x &&
      p.x - HALF_WIDTH < x + 1 &&
      p.y + HEIGHT > y &&
      p.y < y + 1 &&
      p.z + HALF_WIDTH > z &&
      p.z - HALF_WIDTH < z + 1
    );
  };

  Player.EYE_HEIGHT = EYE_HEIGHT;
  Player.HEIGHT = HEIGHT;
  Crumble.Player = Player;
})();
