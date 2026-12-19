import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const smooth = (t) => t * t * (3 - 2 * t);

export class PrizeBall3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.2;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
    this.camera.position.set(0, 0, 5.9);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.add(new THREE.HemisphereLight(0xffe8f0, 0x351322, 0.82));
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(-3.5, 5, 5);
    this.scene.add(key);
    const pinkFill = new THREE.PointLight(0xff6eaa, 8, 9, 2);
    pinkFill.position.set(3, -1.5, 3);
    this.scene.add(pinkFill);
    const rim = new THREE.PointLight(0xffd7e8, 6, 8, 2);
    rim.position.set(-3, -2, -3);
    this.scene.add(rim);

    this.ball = new THREE.Group();
    this.scene.add(this.ball);
    this.outerShell = new THREE.Group();
    this.ball.add(this.outerShell);
    this.topPivot = new THREE.Group();
    this.bottomPivot = new THREE.Group();
    this.outerShell.add(this.topPivot, this.bottomPivot);

    const radius = 1.34;
    this.radius = radius;
    this.shellMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xe63c78,
      metalness: 0.03,
      roughness: 0.16,
      transmission: 0.22,
      thickness: 0.4,
      ior: 1.48,
      clearcoat: 1,
      clearcoatRoughness: 0.055,
      envMapIntensity: 0.72,
      side: THREE.DoubleSide,
    });
    const top = new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 64, 0, Math.PI * 2, 0, Math.PI / 2), this.shellMaterial);
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 64, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), this.shellMaterial);
    this.topPivot.add(top);
    this.bottomPivot.add(bottom);

    const innerMaterial = new THREE.MeshPhongMaterial({ color: 0xc91455, emissive: 0x28000d, shininess: 90, specular: 0xfff3f8 });
    this.innerBall = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.91, 72, 48), innerMaterial);
    this.outerShell.add(this.innerBall);

    const seamMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xffd8e8,
      metalness: 0.22,
      roughness: 0.16,
      clearcoat: 1,
      envMapIntensity: 0.8,
    });
    this.seam = new THREE.Mesh(new THREE.TorusGeometry(radius * 0.999, 0.022, 12, 128), seamMaterial);
    this.seam.rotation.x = Math.PI / 2;
    this.outerShell.add(this.seam);

    this.note = new THREE.Group();
    this.note.position.set(0, 0, radius * 0.66);
    this.note.scale.setScalar(0.001);
    this.outerShell.add(this.note);
    const noteTexture = this.makeReceiptTexture();
    const note = new THREE.Mesh(
      new THREE.PlaneGeometry(0.83, 0.98),
      new THREE.MeshBasicMaterial({ map: noteTexture, side: THREE.DoubleSide, transparent: true }),
    );
    this.note.add(note);
    const roll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.10, 0.10, 0.9, 28),
      new THREE.MeshStandardMaterial({ color: 0xf7f1e8, roughness: 0.6 }),
    );
    roll.rotation.z = Math.PI / 2;
    roll.position.z = -0.05;
    this.note.add(roll);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.resize();
    this.frame = 0;
    this.opening = false;
    this.render();
  }

  makeReceiptTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 360;
    canvas.height = 440;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#f7f3e9";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "rgba(82,70,62,.15)";
    for (let y = 14; y < 440; y += 7) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(360, y - 2); ctx.stroke();
    }
    ctx.fillStyle = "#27231f";
    ctx.textAlign = "center";
    ctx.font = "27px Courier New";
    ctx.fillText("A LITTLE NOTE", 180, 61);
    ctx.font = "bold 18px Courier New";
    ctx.fillText("FOR YOU", 180, 99);
    ctx.beginPath(); ctx.moveTo(34, 128); ctx.lineTo(326, 128); ctx.stroke();
    ctx.textAlign = "left";
    ctx.font = "16px Courier New";
    ["OPEN YOUR HEART", "KEEP THIS CLOSE", "YOU ARE ENOUGH"].forEach((line, index) => ctx.fillText(line, 34, 178 + index * 36));
    ctx.fillRect(36, 326, 288, 2);
    for (let x = 38; x < 322; x += 8) ctx.fillRect(x, 348, 3 + (x % 5), 50);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  setColor(color) {
    const tint = color === "red" ? 0x9f071b : 0xc91455;
    this.shellMaterial.color.setHex(color === "red" ? 0xf04b57 : 0xe63c78);
    this.innerBall.material.color.setHex(tint);
  }

  rotate(dx, dy) {
    this.ball.rotation.y += dx * 0.008;
    this.ball.rotation.x = THREE.MathUtils.clamp(this.ball.rotation.x + dy * 0.008, -1.2, 1.2);
    this.render();
  }

  resetRotation() {
    cancelAnimationFrame(this.frame);
    this.opening = false;
    this.ball.rotation.set(-0.12, 0, 0);
    this.outerShell.rotation.set(0, 0, 0);
    this.topPivot.position.set(0, 0, 0);
    this.bottomPivot.position.set(0, 0, 0);
    this.topPivot.rotation.set(0, 0, 0);
    this.bottomPivot.rotation.set(0, 0, 0);
    this.note.scale.setScalar(0.001);
    this.note.position.z = this.radius * 0.66;
    this.render();
  }

  render() { this.renderer.render(this.scene, this.camera); }

  open(onComplete) {
    if (this.opening) return;
    this.opening = true;
    const start = performance.now();
    const duration = 920;
    const animate = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = smooth(t);
      this.outerShell.rotation.y = t * Math.PI * 1.35;
      this.topPivot.rotation.z = -0.88 * eased;
      this.bottomPivot.rotation.z = 0.58 * eased;
      this.topPivot.position.y = 0.55 * eased;
      this.bottomPivot.position.y = -0.24 * eased;
      this.note.scale.setScalar(0.001 + 0.98 * smooth(Math.max(0, (t - 0.22) / 0.68)));
      this.note.position.z = this.radius * (0.66 + 0.35 * eased);
      this.render();
      if (t < 1) this.frame = requestAnimationFrame(animate);
      else { this.opening = false; onComplete?.(); }
    };
    this.frame = requestAnimationFrame(animate);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.renderer.dispose();
  }
}
