// Very light pendulum sway of the claw + stem.
// A damped spring that is pushed only by the trolley's ACCELERATION
// (start / stop), never by constant speed — that is how a real carriage behaves.

export class Sway {
  constructor({ omega = 5.5, zeta = 0.38, gain = 1.8, max = 0.085 } = {}) {
    this.omega = omega;   // swing speed (rad/s) — higher = quicker, stiffer
    this.zeta = zeta;     // damping — higher = settles faster
    this.gain = gain;     // how much acceleration pushes it
    this.max = max;       // hard limit in radians (0.085 ≈ 4.9°)
    this.a = 0;           // angle (radians)
    this.v = 0;           // angular velocity
  }

  step(dt, accel) {
    const acc = -(this.omega * this.omega) * this.a - 2 * this.zeta * this.omega * this.v + this.gain * accel;
    this.v += acc * dt;
    this.a += this.v * dt;
    if (this.a > this.max) { this.a = this.max; this.v = Math.min(this.v, 0); }
    if (this.a < -this.max) { this.a = -this.max; this.v = Math.max(this.v, 0); }
    return this.a;
  }
}