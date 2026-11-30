// Crumble Isle - first-person body, gravity and voxel collision.
//
// The player is a 0.6 x 1.8 x 0.6 box anchored at the feet. Each axis is resolved on its own against
// the voxel grid, so sliding along a wall works. The camera rides at eye height and follows yaw and
// pitch from mouse movement.
(function () {
  'use strict';

  var Crumble = (window.Crumble = window.Crumble || {});

  var HALF_WIDTH = 0.3;
  var HEIGHT = 1.8;
  var EYE = 1.62;

  var GRAVITY = 30;
  var JUMP = 9.6;
  var WALK = 5.4;
  var SPRINT = 8.6;
  var TERMINAL_FALL = 48;
  var SKIN = 1e-4;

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

  Player.prototype.setSpawn = function setSpawn(point) {
    this.spawn.copy(point);
  };

  Player.prototype.respawn = function respawn() {
    this.position.copy(this.world.spawnPoint);
    this.velocity.set(0, 0, 0);
    this.yaw = Math.PI * 0.25;
    this.pitch = -0.12;
    this.onGround = false;
    this.syncCamera();
  };

  Player.prototype.look = function look(dx, dy) {
    var sensitivity = 0.0022;
    this.yaw -= dx * sensitivity;
    this.pitch -= dy * sensitivity;
    var limit = Math.PI / 2 - 0.02;
    if (this.pitch > limit) this.pitch = limit;
    if (this.pitch < -limit) this.pitch = -limit;
  };

  Player.prototype.syncCamera = function syncCamera() {
    this.camera.position.set(this.position.x, this.position.y + EYE, this.position.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  };

  // Push the box out of every solid voxel it overlaps, on one axis only.
  Player.prototype.collide = function collide(axis) {
    var p = this.position;
    var minX = Math.floor(p.x - HALF_WIDTH);
    var maxX = Math.floor(p.x + HALF_WIDTH - SKIN);
    var minY = Math.floor(p.y);
    var maxY = Math.floor(p.y + HEIGHT - SKIN);
    var minZ = Math.floor(p.z - HALF_WIDTH);
    var maxZ = Math.floor(p.z + HALF_WIDTH - SKIN);

    for (var y = minY; y <= maxY; y++) {
      for (var z = minZ; z <= maxZ; z++) {
        for (var x = minX; x <= maxX; x++) {
          if (!this.world.solid(x, y, z)) continue;

          if (axis === 'x') {
            if (this.velocity.x > 0) p.x = x - HALF_WIDTH - SKIN;
            else if (this.velocity.x < 0) p.x = x + 1 + HALF_WIDTH + SKIN;
            this.velocity.x = 0;
            return;
          }

          if (axis === 'z') {
            if (this.velocity.z > 0) p.z = z - HALF_WIDTH - SKIN;
            else if (this.velocity.z < 0) p.z = z + 1 + HALF_WIDTH + SKIN;
            this.velocity.z = 0;
            return;
          }

          // Vertical: either stop against a ceiling or stand on the block's top.
          if (this.velocity.y > 0) {
            p.y = y - HEIGHT - SKIN;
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

  Player.prototype.update = function update(dt, input) {
    if (input.jump && this.onGround) {
      this.velocity.y = JUMP;
      this.onGround = false;
    }

    // Walking follows the camera heading, flattened to the ground plane.
    var sin = Math.sin(this.yaw);
    var cos = Math.cos(this.yaw);
    var wishX = -sin * input.forward + cos * input.right;
    var wishZ = -cos * input.forward - sin * input.right;
    var wishLength = Math.hypot(wishX, wishZ);
    if (wishLength > 1e-5) {
      wishX /= wishLength;
      wishZ /= wishLength;
    }

    var speed = input.sprint ? SPRINT : WALK;
    // Ground movement grips harder than air movement.
    var blend = 1 - Math.exp(-(this.onGround ? 16 : 5) * dt);
    this.velocity.x += (wishX * speed - this.velocity.x) * blend;
    this.velocity.z += (wishZ * speed - this.velocity.z) * blend;

    this.velocity.y -= GRAVITY * dt;
    if (this.velocity.y < -TERMINAL_FALL) this.velocity.y = -TERMINAL_FALL;

    this.position.x += this.velocity.x * dt;
    this.collide('x');
    this.position.z += this.velocity.z * dt;
    this.collide('z');

    this.onGround = false;
    this.position.y += this.velocity.y * dt;
    this.collide('y');

    this.syncCamera();
  };

  // Would a block placed at (x, y, z) land inside the player's box?
  Player.prototype.overlapsBlock = function overlapsBlock(x, y, z) {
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

  Player.EYE_HEIGHT = EYE;
  Player.HEIGHT = HEIGHT;
  Crumble.Player = Player;
})();
