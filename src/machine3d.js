import * as THREE from "three";
import Matter from "matter-js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import redGlassArtwork from "../assets/red-glass.png";
import pinkGlassArtwork from "../assets/pink-glass.png";
import bunnyArtwork from "../assets/bunny.png";

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const smooth = (t) => t * t * (3 - 2 * t);
const PHYSICS_SCALE = 100;
const MACHINE_WIDTH = 8;
const MACHINE_HEIGHT = 5;
const DEPTH_SLICES = 3;
const LAYER_SCALE = [0.98, 1, 1.02];
const PRIZE_CATEGORY = 0x0001;
const WALL_CATEGORY = 0x0008;

export class ClawMachine3D {
  constructor(canvas, onPrizeDrop, onSoundChange = () => {}, onStatusChange = () => {}) {
    this.canvas = canvas;
    this.onPrizeDrop = onPrizeDrop;
    this.onSoundChange = onSoundChange;
    this.onStatusChange = onStatusChange;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#b99279");
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 60);
    this.camera.zoom = 1.34;
    this.cameraAngle = 0;
    this.cameraTargetAngle = 0;
    this.positionCamera();
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.035).texture;
    pmrem.dispose();

    const ambient = new THREE.HemisphereLight(0xfff2e3, 0x5a3b2b, 1.35);
    this.scene.add(ambient);
    const ceiling = new THREE.DirectionalLight(0xffeedb, 2.25);
    ceiling.position.set(-2.5, 7, 4.5);
    ceiling.castShadow = true;
    ceiling.shadow.mapSize.set(1024, 1024);
    ceiling.shadow.camera.left = -5;
    ceiling.shadow.camera.right = 5;
    ceiling.shadow.camera.top = 6;
    ceiling.shadow.camera.bottom = -2;
    this.scene.add(ceiling);
    const backFill = new THREE.PointLight(0xffc88f, 12, 14, 2);
    backFill.position.set(0, 4, -2.5);
    this.scene.add(backFill);
    const frontFill = new THREE.PointLight(0xffd4dc, 9, 10, 2);
    frontFill.position.set(-3, 2.4, 4);
    this.scene.add(frontFill);

    this.contactShadowMaterial = this.createContactShadowMaterial();
    this.buildCabinet();
    this.buildTrackAndClaw();
    this.world = Matter.Engine.create({ enableSleeping: true, positionIterations: 8, velocityIterations: 6, constraintIterations: 2 });
    this.world.gravity.x = 0;
    this.world.gravity.y = 1;
    this.world.gravity.scale = 0.001;
    this.prizes = [];
    this.lastContacts = new Set();
    this.lastTouchSoundAt = -Infinity;
    this.addPhysicsBounds();
    this.seedPrizes();
    this.loadPrizeArtwork();
    for (let i = 0; i < 1500; i++) Matter.Engine.update(this.world, 1000 / 60);
    for (const prize of this.prizes) {
      prize.previousPosition.set(prize.body.position.x, prize.body.position.y, prize.z);
      prize.previousAngle = prize.body.angle;
    }

    this.keys = new Set();
    this.audioContext = null;
    this.motorGain = null;
    this.motorOscillator = null;
    this.soundEnabled = false;
    this.state = "IDLE";
    this.clawX = 0;
    this.clawZ = 2.55;
    this.clawY = 4.35;
    this.velocityX = 0;
    this.velocityZ = 0;
    this.swingX = 0;
    this.swingZ = 0;
    this.swingVX = 0;
    this.swingVZ = 0;
    this.prongOpen = 1;
    this.captured = null;
    this.sequenceTarget = null;
    this.phaseElapsed = 0;
    this.releasePrize = null;
    this.releaseElapsed = 0;
    this.clawSensor = Matter.Bodies.circle(0, 0, 54, { isStatic: true, isSensor: true });
    this.accumulator = 0;
    this.previousFrame = 0;
    this.clock = 0;
    this.makeClawBody();
    this.syncMeshes(1);
    this.syncClaw();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement);
    this.resize();
    this.boundDown = (event) => this.keyDown(event);
    this.boundUp = (event) => this.keyUp(event);
    this.boundBlur = () => this.keys.clear();
    window.addEventListener("keydown", this.boundDown);
    window.addEventListener("keyup", this.boundUp);
    window.addEventListener("blur", this.boundBlur);
    this.onStatusChange("READY");
    this.frame = requestAnimationFrame((time) => this.animate(time));
  }

  material(color, roughness = 0.5, metalness = 0) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.8 });
  }

  createContactShadowMaterial() {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext("2d");
    const gradient = context.createRadialGradient(64, 64, 4, 64, 64, 62);
    gradient.addColorStop(0, "rgba(58, 33, 24, 0.38)");
    gradient.addColorStop(0.55, "rgba(58, 33, 24, 0.18)");
    gradient.addColorStop(1, "rgba(58, 33, 24, 0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, opacity: 0.52 });
  }

  box(parent, size, position, material, castShadow = false, receiveShadow = true) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.position.set(...position);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    return mesh;
  }

  buildCabinet() {
    const beige = this.material("#b7947e", 0.92);
    const side = this.material("#987763", 0.82);
    const trim = this.material("#6a5145", 0.48, 0.18);
    this.box(this.scene, [8.1, 0.18, 5.8], [0, -0.12, 0], beige);
    this.box(this.scene, [8.1, 5.0, 0.16], [0, 2.36, -2.9], beige);
    this.box(this.scene, [0.16, 4.8, 5.8], [-4.05, 2.32, 0], side);
    this.box(this.scene, [0.16, 4.8, 5.8], [4.05, 2.32, 0], side);
    for (const x of [-3.94, 3.94]) {
      this.box(this.scene, [0.045, 4.55, 0.045], [x, 2.36, 0], trim);
    }
    this.box(this.scene, [7.8, 0.1, 0.1], [0, 4.75, 0], trim);

    const lightMaterial = new THREE.MeshBasicMaterial({ color: "#fff0cd" });
    for (const x of [-1.8, 1.8]) {
      const panel = this.box(this.scene, [2.8, 0.055, 0.18], [x, 4.55, -2.45], lightMaterial);
      panel.material = lightMaterial;
      const light = new THREE.PointLight(0xffe2b9, 7, 8, 2);
      light.position.set(x, 4.35, -1.75);
      this.scene.add(light);
    }
    const outlet = new THREE.Group();
    outlet.position.set(3.15, 0.05, 2.3);
    this.scene.add(outlet);
    const outletMetal = this.material("#8e7b72", 0.3, 0.5);
    this.box(outlet, [1.15, 0.09, 1.0], [0, -0.02, 0], outletMetal);
    this.box(outlet, [0.08, 0.36, 1.0], [-0.55, 0.16, 0], outletMetal);
    this.box(outlet, [0.08, 0.36, 1.0], [0.55, 0.16, 0], outletMetal);
    const dropRing = new THREE.Mesh(new THREE.TorusGeometry(0.48, 0.035, 10, 56), new THREE.MeshStandardMaterial({ color: "#ffdbb9", emissive: "#9e4a36", emissiveIntensity: 0.35, metalness: 0.35, roughness: 0.22 }));
    dropRing.rotation.x = Math.PI / 2;
    dropRing.position.set(3.12, 0.12, 2.22);
    this.scene.add(dropRing);

    // Clear side glazing and the deep front lip keep the prize pit readable.
    const glass = new THREE.MeshPhysicalMaterial({ color: "#ffe7d7", roughness: 0.08, metalness: 0, transparent: true, opacity: 0.1, transmission: 0.82, thickness: 0.04, side: THREE.DoubleSide });
    this.box(this.scene, [0.025, 4.45, 5.5], [-3.91, 2.28, 0], glass, false, false);
    this.box(this.scene, [0.025, 4.45, 5.5], [3.91, 2.28, 0], glass, false, false);
    this.box(this.scene, [7.95, 0.22, 0.11], [0, 0.04, 2.82], trim);
  }

  buildTrackAndClaw() {
    const steel = new THREE.MeshStandardMaterial({ color: "#aeb4bc", metalness: 0.86, roughness: 0.24, envMapIntensity: 1.4 });
    this.track = new THREE.Group();
    this.scene.add(this.track);
    const railGeo = new THREE.CylinderGeometry(0.075, 0.075, 7.5, 20);
    const railX = new THREE.Mesh(railGeo, steel);
    railX.rotation.z = Math.PI / 2;
    railX.position.set(0, 4.45, 0);
    this.track.add(railX);
    this.railBridge = railX;
    const sideRailGeo = new THREE.CylinderGeometry(0.055, 0.055, 5.3, 16);
    for (const x of [-3.55, 3.55]) {
      const rail = new THREE.Mesh(sideRailGeo, steel);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(x, 4.36, 0);
      this.track.add(rail);
    }
    this.trolley = new THREE.Group();
    this.scene.add(this.trolley);
    this.box(this.trolley, [0.72, 0.32, 0.62], [0, 0, 0], steel, true);
    this.box(this.trolley, [0.4, 0.06, 0.44], [0, -0.2, 0], this.material("#555b63", 0.32, 0.68));
    const wheelGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.1, 18);
    for (const x of [-0.29, 0.29]) {
      const wheel = new THREE.Mesh(wheelGeo, this.material("#373b41", 0.28, 0.75));
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.12, 0);
      this.trolley.add(wheel);
    }

    this.cable = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 12), steel);
    this.scene.add(this.cable);
    this.head = new THREE.Group();
    this.scene.add(this.head);
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 0.42, 32), steel);
    housing.castShadow = true;
    housing.position.y = -0.13;
    this.head.add(housing);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.04, 12, 32), this.material("#d5d9dc", 0.2, 0.8));
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -0.25;
    this.head.add(collar);
    const actuator = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.35, 20), this.material("#626a72", 0.25, 0.75));
    actuator.position.y = -0.48;
    this.head.add(actuator);

    this.prongPivots = [];
    const prongMaterial = new THREE.MeshStandardMaterial({ color: "#c8cdd2", metalness: 0.88, roughness: 0.22, envMapIntensity: 1.6 });
    for (let index = 0; index < 3; index++) {
      const pivot = new THREE.Group();
      pivot.position.y = -0.48;
      pivot.rotation.y = index * Math.PI * 2 / 3;
      this.head.add(pivot);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.04, 0.02, 0),
        new THREE.Vector3(0.28, -0.14, 0),
        new THREE.Vector3(0.49, -0.42, 0),
        new THREE.Vector3(0.53, -0.72, 0),
        new THREE.Vector3(0.43, -0.88, 0),
      ]);
      const arm = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.045, 12, false), prongMaterial);
      arm.castShadow = true;
      pivot.add(arm);
      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12), steel);
      joint.position.set(0.27, -0.14, 0);
      pivot.add(joint);
      this.prongPivots.push(pivot);
    }
  }

  addPhysicsBounds() {
    const wallOptions = {
      isStatic: true,
      friction: 0.88,
      restitution: 0.035,
      collisionFilter: { category: WALL_CATEGORY, mask: PRIZE_CATEGORY },
    };
    const add = (x, y, width, height) => Matter.Composite.add(
      this.world.world,
      Matter.Bodies.rectangle(x, y, width, height, { ...wallOptions }),
    );
    const px = PHYSICS_SCALE;
    // 800 × 500 physics envelope matches the visible 8 × 5 unit compartment.
    add(0, 250, 22, 500);
    add(800, 250, 22, 500);
    add(400, 65, 800, 20);
    // Keep the prize bed continuous. A caught prize is deliberately detached
    // from collisions at the chute so loose prizes can never drain out of it.
    add(400, 500, 800, 20);
    add(665, 540, 12, 80);
    add(765, 540, 12, 80);
    add(715, 590, 100, 14);
    this.physicsPixelScale = px;
  }

  loadPrizeArtwork() {
    const loader = new THREE.TextureLoader();
    this.ballArtMaterials = {};
    const art = [
      { url: redGlassArtwork, type: "red" },
      { url: pinkGlassArtwork, type: "pink" },
    ];
    for (const item of art) {
      loader.load(item.url, (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        const material = new THREE.SpriteMaterial({ map: texture, transparent: true, alphaTest: 0.018, depthWrite: false });
        this.ballArtMaterials[item.type] = material;
        for (const prize of this.prizes) {
          if (prize.type === item.type) this.attachBallArt(prize);
        }
      });
    }
    loader.load(bunnyArtwork, (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      const material = new THREE.SpriteMaterial({ map: texture, transparent: true, alphaTest: 0.025, depthWrite: false });
      this.bunnyArtMaterial = material;
      for (const prize of this.prizes) {
        if (prize.type === "bunny") this.attachBunnyArt(prize);
      }
    });
  }

  attachBallArt(prize) {
    const material = this.ballArtMaterials?.[prize.type];
    if (!material || prize.artAttached) return;
    const sprite = new THREE.Sprite(material);
    // The artwork has a transparent safety margin. Let its visible edge reach
    // the collision silhouette so the settled prizes read as one packed pile.
    sprite.scale.set(prize.width * 1.38, prize.height * 1.38, 1);
    sprite.renderOrder = 2;
    prize.mesh.add(sprite);
    prize.artSprite = sprite;
    prize.artAttached = true;
  }

  attachBunnyArt(prize) {
    if (!this.bunnyArtMaterial || prize.artAttached) return;
    const sprite = new THREE.Sprite(this.bunnyArtMaterial);
    sprite.position.set(0, 0, 0);
    sprite.scale.set(prize.width * 1.06, prize.height * 1.06, 1);
    sprite.renderOrder = 2;
    prize.mesh.add(sprite);
    prize.artSprite = sprite;
    prize.artAttached = true;
  }

  seedPrizes() {
    const rand = (seed) => { const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453123; return v - Math.floor(v); };
    const messages = ["You are doing better than you think.", "Small steps still move you forward.", "The world is brighter with you in it.", "You have got this.", "You are enough."];
    // Keep a broad bed of prizes under the claw with clear working room above.
    const total = 38;
    for (let index = 0; index < total; index++) {
      const layer = index % DEPTH_SLICES;
      const scale = LAYER_SCALE[layer];
      const isBunny = rand(index + 401) < 0.13;
      // Begin as a loose handful just above the floor. Gravity and contacts
      // settle them into an uneven mound while leaving working room for the claw.
      const x = isBunny
        ? 95 + rand(index + 11) * 610
        : 35 + rand(index + 11) * 730;
      const y = 405 + rand(index + 23) * 55;
      const type = isBunny ? "bunny" : (rand(index + 701) < 0.5 ? "pink" : "red");
      const radius = (0.35 + rand(index + 1401) * 0.08) * scale;
      const width = isBunny ? (0.82 + rand(index + 1501) * 0.12) * scale : radius * 2;
      const height = isBunny ? (0.94 + rand(index + 1601) * 0.12) * scale : radius * 2;
      const category = PRIZE_CATEGORY;
      const bodyOptions = {
        friction: isBunny ? 0.68 : 0.16,
        frictionStatic: isBunny ? 0.84 : 0.22,
        frictionAir: isBunny ? 0.018 : 0.01,
        restitution: type === "bunny" ? 0.035 : 0.14,
        density: isBunny ? 0.00125 : 0.00105,
        slop: 0.02,
        sleepThreshold: 48,
        collisionFilter: { category, mask: PRIZE_CATEGORY | WALL_CATEGORY },
      };
      const body = isBunny
        ? Matter.Bodies.rectangle(x, y, width * PHYSICS_SCALE, height * PHYSICS_SCALE, {
          ...bodyOptions,
          chamfer: { radius: 10 * scale, quality: 2 },
        })
        : Matter.Bodies.circle(x, y, radius * PHYSICS_SCALE, bodyOptions);
      Matter.Body.setAngle(body, (rand(index + 991) - 0.5) * (isBunny ? 0.36 : 0.3));
      Matter.Body.setVelocity(body, {
        x: (rand(index + 1701) - 0.5) * 1.8,
        y: 0.5 + rand(index + 1801) * 0.7,
      });
      Matter.Composite.add(this.world.world, body);
      const mesh = new THREE.Group();
      this.scene.add(mesh);
      const shadow = new THREE.Sprite(this.contactShadowMaterial);
      shadow.scale.set(width * 1.35, height * 0.3, 1);
      shadow.position.set(0, -height * 0.39, -0.01);
      shadow.renderOrder = 1;
      mesh.add(shadow);
      const prize = {
        id: index,
        type,
        body,
        mesh,
        shadow,
        depthLayer: layer,
        // Keep the visual depth subtle so screen space agrees with the 2D
        // collision contacts; large Z offsets made supported prizes look airborne.
        z: 2.35 + (rand(index + 1201) - 0.5) * 0.16,
        scale,
        radius,
        width,
        height,
        rotation: body.angle,
        x: (x / PHYSICS_SCALE) - MACHINE_WIDTH / 2,
        y: MACHINE_HEIGHT - (y / PHYSICS_SCALE),
        message: isBunny ? "" : messages[index % messages.length],
        stickers: [],
        held: false,
        custom: false,
        previousPosition: new THREE.Vector3(x, y, 2.35 + (rand(index + 1201) - 0.5) * 0.16),
        previousAngle: body.angle,
        artAttached: false,
      };
      this.prizes.push(prize);
    }
  }

  makeClawBody() {
    this.head.position.set(this.clawX, this.clawY, this.clawZ);
    this.trolley.position.set(this.clawX, 4.48, this.clawZ);
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  keyDown(event) {
    if (!document.getElementById("message-composer").hidden || !document.getElementById("prize-reveal").hidden || !document.getElementById("bunny-reveal").hidden) return;
    if (event.target instanceof HTMLElement && event.target.matches("input, textarea, select, [contenteditable='true']")) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", "arrowdown"].includes(key)) {
      event.preventDefault();
      this.unlockAudio();
      if (key === "arrowdown") {
        if (!event.repeat) this.startGrabSequence();
      } else {
        this.keys.add(key);
      }
    }
    if (key === "r" && !event.repeat) {
      this.cameraTargetAngle = this.cameraTargetAngle === 0 ? 0.44 : 0;
    }
  }

  positionCamera() {
    this.camera.position.set(Math.sin(this.cameraAngle) * 10.8, 4.2, Math.cos(this.cameraAngle) * 10.8);
    this.camera.lookAt(0, 1.75, -0.1);
  }

  keyUp(event) { this.keys.delete(event.key.toLowerCase()); }

  setState(state) {
    if (this.state === state) return;
    this.state = state;
    const status = ["IDLE", "AIMING"].includes(state) ? "READY"
      : state === "RESETTING" ? "RETURNING" : "GRABBING";
    this.onStatusChange(status);
  }

  worldPosition(prize) {
    return {
      x: prize.body.position.x / PHYSICS_SCALE - MACHINE_WIDTH / 2,
      y: MACHINE_HEIGHT - prize.body.position.y / PHYSICS_SCALE,
      z: prize.z,
    };
  }

  startGrabSequence() {
    if (this.state !== "IDLE" && this.state !== "AIMING") return;
    const target = this.prizes
      .filter((prize) => !prize.held && !prize.releasing && !prize.body.isStatic)
      .map((prize) => {
        const position = this.worldPosition(prize);
        const horizontal = Math.abs(position.x - this.clawX);
        const depth = Math.abs(position.z - this.clawZ);
        const score = horizontal * 1.8 + depth * 0.18 - position.y * 0.08;
        return { prize, position, horizontal, score };
      })
      .filter(({ prize, horizontal }) => horizontal <= 0.78 + prize.width * 0.5)
      .sort((a, b) => a.score - b.score)[0];
    this.sequenceTarget = target?.prize || null;
    this.targetPosition = target?.position || { x: this.clawX, y: 0.45, z: this.clawZ };
    this.phaseElapsed = 0;
    this.gripSucceeded = false;
    this.setState("DESCENDING");
  }

  unlockAudio() {
    if (this.audioContext) {
      if (this.audioContext.state === "suspended") this.audioContext.resume().catch(() => {});
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      this.audioContext = new AudioContextClass();
      const ctx = this.audioContext;
      this.motorOscillator = ctx.createOscillator();
      this.motorOscillator.type = "sawtooth";
      this.motorOscillator.frequency.value = 68;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 260;
      this.motorGain = ctx.createGain();
      this.motorGain.gain.value = 0;
      this.motorOscillator.connect(filter).connect(this.motorGain).connect(ctx.destination);
      this.motorOscillator.start();
      this.audioContext.resume().catch(() => {});
      this.soundEnabled = true;
      this.onSoundChange(true);
    } catch {
      this.audioContext = null;
      this.soundEnabled = false;
    }
  }

  playMechanicalSound(kind) {
    const ctx = this.audioContext;
    if (!ctx || !this.soundEnabled) return;
    const now = ctx.currentTime;
    const tone = (frequency, endFrequency, duration, volume, type = "sine") => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = type;
      oscillator.frequency.setValueAtTime(frequency, now);
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(25, endFrequency), now + duration);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.015);
    };
    const noise = (duration, volume, cutoff) => {
      const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const samples = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        const fade = Math.min(1, i / (ctx.sampleRate * 0.006), (length - i) / (ctx.sampleRate * 0.025));
        samples[i] = (Math.random() * 2 - 1) * Math.max(0, fade);
      }
      const source = ctx.createBufferSource();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      source.buffer = buffer;
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(cutoff, now);
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start(now);
      source.stop(now + duration);
    };
    if (kind === "touch") {
      tone(250, 125, 0.075, 0.045, "triangle");
      noise(0.045, 0.018, 1200);
    } else if (kind === "close") {
      tone(620, 390, 0.095, 0.055, "triangle");
      tone(1120, 720, 0.05, 0.018, "sine");
      noise(0.06, 0.024, 2300);
    } else if (kind === "success") {
      tone(470, 210, 0.16, 0.07, "triangle");
      window.setTimeout(() => tone(720, 390, 0.09, 0.035, "sine"), 65);
    } else if (kind === "miss") {
      tone(310, 180, 0.12, 0.038, "triangle");
    } else if (kind === "drop") {
      tone(190, 78, 0.2, 0.09, "sine");
      window.setTimeout(() => tone(420, 220, 0.085, 0.027, "triangle"), 55);
      noise(0.12, 0.025, 750);
    }
  }

  updateMotorAudio(moving) {
    if (!this.audioContext || !this.motorGain || !this.motorOscillator) return;
    const now = this.audioContext.currentTime;
    const speed = Math.hypot(this.velocityX, this.velocityZ);
    this.motorOscillator.frequency.setTargetAtTime(58 + speed * 13 + Math.abs(this.swingVX + this.swingVZ) * 5, now, 0.09);
    this.motorGain.gain.setTargetAtTime(moving ? 0.012 + Math.min(0.009, speed * 0.002) : 0, now, moving ? 0.07 : 0.14);
  }

  toggleSound() {
    if (!this.audioContext) {
      this.unlockAudio();
      return this.soundEnabled;
    }
    this.soundEnabled = !this.soundEnabled;
    if (!this.soundEnabled && this.motorGain) {
      this.motorGain.gain.setTargetAtTime(0, this.audioContext.currentTime, 0.08);
    }
    this.onSoundChange(this.soundEnabled);
    return this.soundEnabled;
  }

  contactPrizes() {
    const centerY = this.clawY - 0.84;
    Matter.Body.setPosition(this.clawSensor, {
      x: (this.clawX + MACHINE_WIDTH / 2) * PHYSICS_SCALE,
      y: (MACHINE_HEIGHT - centerY) * PHYSICS_SCALE,
    });
    const eligible = this.prizes.filter((prize) => !prize.held && !prize.releasing && !prize.body.isStatic);
    const collisions = Matter.Query.collides(this.clawSensor, eligible.map((prize) => prize.body));
    const touchingNow = new Set();
    for (const collision of collisions) {
      const body = collision.bodyA === this.clawSensor ? collision.bodyB : collision.bodyA;
      const prize = eligible.find((item) => item.body === body);
      if (!prize) continue;
      touchingNow.add(prize.id);
      const dx = body.position.x - this.clawSensor.position.x;
      const dy = body.position.y - this.clawSensor.position.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      if (!this.lastContacts.has(prize.id)) {
        Matter.Sleeping.set(body, false);
        Matter.Body.applyForce(body, body.position, {
          x: dx / distance * 0.0014,
          y: dy / distance * 0.0014,
        });
        if (this.clock - this.lastTouchSoundAt > 0.12) {
          this.playMechanicalSound("touch");
          this.lastTouchSoundAt = this.clock;
        }
      }
    }
    this.lastContacts = touchingNow;
    return collisions.map((collision) => collision.bodyA === this.clawSensor ? collision.bodyB : collision.bodyA);
  }

  checkGrab(contacts = this.contactPrizes()) {
    const target = this.sequenceTarget;
    if (!target || target.body.isStatic || target.releasing) return false;
    if (!contacts.some((body) => body === target.body || body.parent === target.body)) return false;
    const centerX = this.clawSensor.position.x;
    const centerY = this.clawSensor.position.y;
    const dx = (target.body.position.x - centerX) / PHYSICS_SCALE;
    const dy = (target.body.position.y - centerY) / PHYSICS_SCALE;
    const distance = Math.hypot(dx, dy);
    const fitRadius = 0.54 + target.radius;
    const gripQuality = clamp(1 - distance / fitRadius, 0, 1);
    const blockers = contacts.filter((body) => {
      if (body === target.body || body.parent === target.body) return false;
      const peer = this.prizes.find((prize) => prize.body === body || prize.body === body.parent);
      if (!peer) return false;
      const overlapsGrip = Math.abs(body.position.x - target.body.position.x) < (peer.width + target.width) * PHYSICS_SCALE * 0.28;
      const restsAboveTarget = body.position.y < target.body.position.y - target.height * PHYSICS_SCALE * 0.22;
      return overlapsGrip && restsAboveTarget;
    }).length;
    const chance = clamp(0.55 + gripQuality * 0.45 - blockers * 0.1 - (target.type === "bunny" ? 0.1 : 0), 0.14, 0.94);
    if (Math.random() >= chance) return false;
    this.captured = target;
    target.held = true;
    Matter.Body.setStatic(target.body, true);
    this.carryOffset = {
      x: target.body.position.x / PHYSICS_SCALE - MACHINE_WIDTH / 2 - this.clawX,
      y: MACHINE_HEIGHT - target.body.position.y / PHYSICS_SCALE - (this.clawY - 0.84),
      z: target.z - this.clawZ,
    };
    this.carryAngle = target.body.angle;
    this.dropClawX = 3.15 - this.carryOffset.x;
    this.dropClawZ = 2.18 - this.carryOffset.z;
    this.playMechanicalSound("success");
    return true;
  }

  addCustomPrize(record) {
    const layer = 2;
    const scale = LAYER_SCALE[layer];
    const radius = 0.42 * scale;
    const x = (2.1 + MACHINE_WIDTH / 2) * PHYSICS_SCALE;
    const y = (MACHINE_HEIGHT - 1.9) * PHYSICS_SCALE;
    const b = Matter.Bodies.circle(x, y, radius * PHYSICS_SCALE, {
      friction: 0.48,
      frictionStatic: 0.65,
      frictionAir: 0.018,
      restitution: 0.12,
      density: 0.00105,
      collisionFilter: { category: PRIZE_CATEGORY, mask: PRIZE_CATEGORY | WALL_CATEGORY },
    });
    Matter.Composite.add(this.world.world, b);
    Matter.Body.setVelocity(b, { x: -0.45, y: 0.65 });
    const mesh = new THREE.Group();
    this.scene.add(mesh);
    const shadow = new THREE.Sprite(this.contactShadowMaterial);
    shadow.scale.set(radius * 2.7, radius * 0.6, 1);
    shadow.position.set(0, -radius * 0.78, -0.01);
    shadow.renderOrder = 1;
    mesh.add(shadow);
    const prize = {
      id: this.prizes.length,
      body: b,
      mesh,
      shadow,
      type: "pink",
      depthLayer: layer,
      z: 2.35,
      scale,
      radius,
      width: radius * 2,
      height: radius * 2,
      x: 2.1,
      y: 1.9,
      rotation: 0,
      message: record.message,
      stickers: record.stickers || [],
      held: false,
      custom: true,
      previousPosition: new THREE.Vector3(x, y, 2.35),
      previousAngle: 0,
      artAttached: false,
    };
    this.prizes.push(prize);
    this.attachBallArt(prize);
  }

  update(dt) {
    this.clock += dt;
    const interactive = this.state === "IDLE" || this.state === "AIMING";
    const movingX = interactive
      ? (this.keys.has("arrowright") ? 1 : 0) - (this.keys.has("arrowleft") ? 1 : 0)
      : 0;
    const oldVX = this.velocityX;
    const velocityBlend = 1 - Math.exp(-9 * dt);
    this.velocityX += (movingX * 3.4 - this.velocityX) * velocityBlend;

    if (interactive) {
      this.clawX = clamp(this.clawX + this.velocityX * dt, -3.48, 3.48);
      this.setState(movingX || Math.abs(this.velocityX) > 0.055 ? "AIMING" : "IDLE");
    } else {
      this.velocityX *= Math.exp(-7 * dt);
    }

    if (this.state === "DESCENDING") {
      this.phaseElapsed += dt;
      const position = this.sequenceTarget && !this.sequenceTarget.body.isStatic
        ? this.worldPosition(this.sequenceTarget)
        : this.targetPosition;
      this.targetPosition = position;
      const targetY = clamp(position.y + 0.9, 0.96, 4.24);
      this.clawX += (position.x - this.clawX) * Math.min(1, dt * 1.5);
      this.clawZ += (position.z - this.clawZ) * Math.min(1, dt * 1.4);
      this.clawY = Math.max(targetY, this.clawY - 2.35 * dt);
      this.prongOpen = 1;
      if (this.clawY <= targetY + 0.035 && Math.abs(position.z - this.clawZ) < 0.09 && this.phaseElapsed > 0.2) {
        this.setState("CLOSING");
        this.phaseElapsed = 0;
        this.playMechanicalSound("close");
      }
    } else if (this.state === "CLOSING") {
      this.phaseElapsed += dt;
      const closeProgress = clamp((this.phaseElapsed - 0.16) / 0.46, 0, 1);
      this.prongOpen = 1 - smooth(closeProgress);
      if (this.phaseElapsed >= 0.66) this.setState("GRAB_CHECK");
    } else if (this.state === "GRAB_CHECK") {
      const contacts = this.contactPrizes();
      if (this.checkGrab(contacts)) {
        this.phaseElapsed = 0;
        this.setState("LIFTING");
      } else {
        this.playMechanicalSound("miss");
        this.prongOpen = 0.12;
        this.phaseElapsed = 0;
        this.setState("RESETTING");
      }
    } else if (this.state === "LIFTING") {
      this.clawY = Math.min(4.28, this.clawY + 2.8 * dt);
      if (this.clawY >= 4.27) this.setState("TRANSPORTING");
    } else if (this.state === "TRANSPORTING") {
      this.clawY = 4.28;
      this.clawX += (this.dropClawX - this.clawX) * Math.min(1, dt * 2.2);
      this.clawZ += (this.dropClawZ - this.clawZ) * Math.min(1, dt * 2.0);
      if (Math.abs(this.dropClawX - this.clawX) < 0.045 && Math.abs(this.dropClawZ - this.clawZ) < 0.06) {
        this.setState("RELEASING");
        this.phaseElapsed = 0;
      }
    } else if (this.state === "RELEASING") {
      this.phaseElapsed += dt;
      this.prongOpen = smooth(clamp(this.phaseElapsed / 0.36, 0, 1));
      if (this.phaseElapsed >= 0.36 && this.captured) {
        this.releasePrize = this.captured;
        this.releasePrize.held = false;
        this.releasePrize.releasing = true;
        Matter.Body.setStatic(this.releasePrize.body, false);
        Matter.Sleeping.set(this.releasePrize.body, false);
        this.releasePrize.body.collisionFilter.mask = 0;
        Matter.Body.setAngle(this.releasePrize.body, this.carryAngle);
        Matter.Body.setVelocity(this.releasePrize.body, { x: 0, y: 0 });
        this.releaseElapsed = 0;
        this.captured = null;
        this.setState("RESETTING");
        this.playMechanicalSound("drop");
      }
    } else if (this.state === "RESETTING") {
      this.clawY += clamp(4.35 - this.clawY, -2.8 * dt, 2.8 * dt);
      this.clawX += clamp(-this.clawX, -3.0 * dt, 3.0 * dt);
      this.clawZ += clamp(2.55 - this.clawZ, -2.4 * dt, 2.4 * dt);
      this.prongOpen = Math.min(1, this.prongOpen + 2.7 * dt);
      if (Math.abs(this.clawX) < 0.04 && Math.abs(this.clawZ - 2.55) < 0.05 && this.clawY > 4.31 && this.prongOpen > 0.98) {
        this.clawX = 0;
        this.clawZ = 2.55;
        this.clawY = 4.35;
        this.sequenceTarget = null;
        this.setState("IDLE");
      }
    }

    const activeClaw = ["DESCENDING", "CLOSING", "GRAB_CHECK"].includes(this.state);
    if (activeClaw) this.contactPrizes();
    const accelX = (this.velocityX - oldVX) / Math.max(dt, 0.0001);
    this.swingVX += (-3.8 * this.swingX - 1.9 * this.swingVX - accelX * 0.11) * dt;
    this.swingVZ += (-3.8 * this.swingZ - 1.9 * this.swingVZ) * dt;
    this.swingX = clamp(this.swingX + this.swingVX * dt, -0.3, 0.3);
    this.swingZ = clamp(this.swingZ + this.swingVZ * dt, -0.26, 0.26);
    const motorActive = Boolean(movingX || activeClaw || ["LIFTING", "TRANSPORTING", "RELEASING", "RESETTING"].includes(this.state));
    this.updateMotorAudio(motorActive);

    for (const prize of this.prizes) {
      prize.previousPosition.set(prize.body.position.x, prize.body.position.y, prize.z);
      prize.previousAngle = prize.body.angle;
    }
    Matter.Engine.update(this.world, 1000 / 60);
    if (this.releasePrize) {
      this.releaseElapsed += dt;
      if (this.releasePrize.body.position.y >= 510 || this.releaseElapsed > 2.2) {
        const delivered = this.releasePrize;
        this.releasePrize = null;
        this.onPrizeDrop(delivered);
        this.removePrize(delivered);
      }
    }
    for (const prize of [...this.prizes]) {
      if (!prize.held && !prize.releasing && prize.body.position.y > 610) this.removePrize(prize);
    }
  }

  syncMeshes(alpha = 1) {
    for (const prize of this.prizes) {
      const b = prize.body;
      const px = THREE.MathUtils.lerp(prize.previousPosition.x, b.position.x, alpha);
      const py = THREE.MathUtils.lerp(prize.previousPosition.y, b.position.y, alpha);
      const angle = prize.previousAngle + (b.angle - prize.previousAngle) * alpha;
      prize.x = px / PHYSICS_SCALE - MACHINE_WIDTH / 2;
      prize.y = MACHINE_HEIGHT - py / PHYSICS_SCALE;
      prize.rotation = angle;
      prize.mesh.position.set(
        prize.x,
        prize.y,
        prize.z,
      );
      prize.mesh.rotation.set(0, 0, -angle);
    }
    const depthOrder = [...this.prizes].sort((a, b) =>
      this.camera.position.distanceToSquared(b.mesh.position) - this.camera.position.distanceToSquared(a.mesh.position),
    );
    depthOrder.forEach((prize, index) => {
      if (prize.artSprite) prize.artSprite.renderOrder = 10 + index;
    });
  }

  removePrize(prize) {
    const index = this.prizes.indexOf(prize);
    if (index >= 0) this.prizes.splice(index, 1);
    Matter.Composite.remove(this.world.world, prize.body);
    this.scene.remove(prize.mesh);
  }

  syncClaw() {
    this.railBridge.position.z = this.clawZ;
    this.trolley.position.set(this.clawX, 4.48, this.clawZ);
    const tiltX = this.swingZ;
    const tiltZ = -this.swingX;
    const length = 4.45 - this.clawY;
    this.cable.position.set(this.clawX, 4.48 - length / 2, this.clawZ);
    this.cable.scale.y = Math.max(0.08, length);
    this.cable.rotation.set(tiltX, 0, tiltZ);
    this.head.position.set(this.clawX, this.clawY + Math.sin(this.clock * 5) * Math.abs(this.swingX) * 0.06, this.clawZ);
    this.head.rotation.set(tiltX, 0, tiltZ);
    for (let i = 0; i < this.prongPivots.length; i++) {
      const prong = this.prongPivots[i];
      const closing = smooth(clamp((1 - this.prongOpen) * 1.18 - i * 0.035, 0, 1));
      prong.rotation.y = i * Math.PI * 2 / 3 + this.swingZ * 0.18;
      prong.rotation.z = -0.42 * closing;
    }
    if (this.captured) {
      const prize = this.captured;
      const worldX = this.clawX + this.carryOffset.x;
      const worldY = this.clawY - 0.84 + this.carryOffset.y;
      prize.z = this.clawZ + this.carryOffset.z;
      Matter.Body.setPosition(prize.body, {
        x: (worldX + MACHINE_WIDTH / 2) * PHYSICS_SCALE,
        y: (MACHINE_HEIGHT - worldY) * PHYSICS_SCALE,
      });
      Matter.Body.setAngle(prize.body, this.carryAngle);
    }
  }

  animate(time) {
    this.frame = requestAnimationFrame((t) => this.animate(t));
    const dt = this.previousFrame ? Math.min(0.04, (time - this.previousFrame) / 1000) : 1 / 60;
    this.previousFrame = time;
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= 1 / 60 && steps++ < 3) {
      this.update(1 / 60);
      this.accumulator -= 1 / 60;
    }
    this.syncClaw();
    this.syncMeshes(this.accumulator / (1 / 60));
    const cameraBlend = 1 - Math.exp(-5.5 * dt);
    this.cameraAngle += (this.cameraTargetAngle - this.cameraAngle) * cameraBlend;
    this.positionCamera();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    window.removeEventListener("keydown", this.boundDown);
    window.removeEventListener("keyup", this.boundUp);
    window.removeEventListener("blur", this.boundBlur);
    if (this.audioContext) this.audioContext.close().catch(() => {});
    this.renderer.dispose();
  }
}
