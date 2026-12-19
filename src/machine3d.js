import * as THREE from "three";
import * as CANNON from "cannon-es";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const smooth = (t) => t * t * (3 - 2 * t);

export class ClawMachine3D {
  constructor(canvas, onPrizeDrop, onSoundChange = () => {}) {
    this.canvas = canvas;
    this.onPrizeDrop = onPrizeDrop;
    this.onSoundChange = onSoundChange;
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

    this.buildCabinet();
    this.buildTrackAndClaw();
    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.82, 0) });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.solver.iterations = 12;
    this.world.allowSleep = true;
    this.world.defaultContactMaterial.friction = 0.38;
    this.world.defaultContactMaterial.restitution = 0.12;
    this.prizes = [];
    this.lastContacts = new Set();
    this.addPhysicsBounds();
    this.seedPrizes();
    this.loadPrizeArtwork();
    // Let the full pit settle before the first frame so prizes don't appear
    // suspended above the pile after a fresh load.
    for (let i = 0; i < 480; i++) this.world.step(1 / 60);
    for (const prize of this.prizes) {
      prize.previousPosition.set(prize.body.position.x, prize.body.position.y, prize.body.position.z);
      prize.previousQuaternion.set(prize.body.quaternion.x, prize.body.quaternion.y, prize.body.quaternion.z, prize.body.quaternion.w);
    }

    this.keys = new Set();
    this.audioContext = null;
    this.motorGain = null;
    this.motorOscillator = null;
    this.soundEnabled = false;
    this.mode = "idle";
    this.autoCycle = false;
    this.clawX = 0;
    this.clawZ = 1.4;
    this.clawY = 4.35;
    this.velocityX = 0;
    this.velocityZ = 0;
    this.swingX = 0;
    this.swingZ = 0;
    this.swingVX = 0;
    this.swingVZ = 0;
    this.prongOpen = 1;
    this.captured = null;
    this.pendingCapture = null;
    this.captureStart = null;
    this.deliveryTime = 0;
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
    this.frame = requestAnimationFrame((time) => this.animate(time));
  }

  material(color, roughness = 0.5, metalness = 0) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity: 0.8 });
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
    const steel = new THREE.MeshStandardMaterial({ color: "#aeb4bc", metalness: 0.88, roughness: 0.2, envMapIntensity: 1.55 });
    const brightSteel = new THREE.MeshStandardMaterial({ color: "#e1e4e7", metalness: 0.92, roughness: 0.15, envMapIntensity: 1.7 });
    const darkSteel = new THREE.MeshStandardMaterial({ color: "#59616a", metalness: 0.86, roughness: 0.27, envMapIntensity: 1.3 });
    const rubber = new THREE.MeshStandardMaterial({ color: "#30343a", metalness: 0.25, roughness: 0.48 });
    this.track = new THREE.Group();
    this.scene.add(this.track);
    const railGeo = new THREE.CylinderGeometry(0.075, 0.075, 7.5, 20);
    const railX = new THREE.Mesh(railGeo, steel);
    railX.rotation.z = Math.PI / 2;
    railX.position.set(0, 4.45, 0);
    this.track.add(railX);
    const sideRailGeo = new THREE.CylinderGeometry(0.055, 0.055, 5.3, 16);
    for (const x of [-3.55, 3.55]) {
      const rail = new THREE.Mesh(sideRailGeo, steel);
      rail.rotation.x = Math.PI / 2;
      rail.position.set(x, 4.36, 0);
      this.track.add(rail);
    }
    this.trolley = new THREE.Group();
    this.scene.add(this.trolley);
    this.box(this.trolley, [0.72, 0.32, 0.62], [0, 0, 0], darkSteel, true);
    this.box(this.trolley, [0.66, 0.2, 0.58], [0, 0.02, 0], steel, true);
    this.box(this.trolley, [0.4, 0.06, 0.44], [0, -0.14, 0], darkSteel);
    this.box(this.trolley, [0.38, 0.025, 0.35], [0, 0.13, 0], brightSteel);
    const wheelGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.1, 18);
    for (const x of [-0.29, 0.29]) {
      const wheel = new THREE.Mesh(wheelGeo, rubber);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(x, 0.12, 0);
      this.trolley.add(wheel);
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.108, 16), brightSteel);
      axle.rotation.z = Math.PI / 2;
      axle.position.copy(wheel.position);
      this.trolley.add(axle);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.027, 0.027, 0.116, 12), darkSteel);
      hub.rotation.z = Math.PI / 2;
      hub.position.copy(wheel.position);
      this.trolley.add(hub);
    }

    // A braided lead with a short spring section gives the hanging assembly a
    // believable connection to the moving trolley.
    this.cable = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1, 12), darkSteel);
    this.scene.add(this.cable);
    const coilPoints = [];
    for (let i = 0; i <= 180; i++) {
      const t = i / 180;
      const angle = t * Math.PI * 2 * 17;
      coilPoints.push(new THREE.Vector3(Math.cos(angle) * 0.055, -0.5 + t, Math.sin(angle) * 0.055));
    }
    this.cableCoil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPoints), 420, 0.009, 6, false), brightSteel);
    this.scene.add(this.cableCoil);
    this.head = new THREE.Group();
    this.scene.add(this.head);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.16, 24), darkSteel);
    socket.position.y = 0.08;
    this.head.add(socket);
    const socketBand = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.022, 10, 28), brightSteel);
    socketBand.rotation.x = Math.PI / 2;
    socketBand.position.y = 0.01;
    this.head.add(socketBand);
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.42, 32), steel);
    housing.castShadow = true;
    housing.position.y = -0.13;
    this.head.add(housing);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.04, 12, 32), brightSteel);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -0.25;
    this.head.add(collar);
    const lowerBand = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.016, 8, 32), darkSteel);
    lowerBand.rotation.x = Math.PI / 2;
    lowerBand.position.y = -0.37;
    this.head.add(lowerBand);
    const actuator = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.35, 20), darkSteel);
    actuator.position.y = -0.48;
    this.head.add(actuator);
    const actuatorSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.075, 24), brightSteel);
    actuatorSleeve.position.y = -0.47;
    this.head.add(actuatorSleeve);
    const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.12, 24), steel);
    hubCap.position.y = -0.66;
    this.head.add(hubCap);

    this.prongPivots = [];
    const prongMaterial = new THREE.MeshStandardMaterial({ color: "#d7dce0", metalness: 0.92, roughness: 0.17, envMapIntensity: 1.8 });
    for (let index = 0; index < 3; index++) {
      const pivot = new THREE.Group();
      pivot.position.y = -0.48;
      pivot.rotation.y = index * Math.PI * 2 / 3;
      this.head.add(pivot);
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.105, 20, 16), brightSteel);
      shoulder.position.set(0.1, 0.015, 0);
      pivot.add(shoulder);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.14, 16), darkSteel);
      pin.rotation.x = Math.PI / 2;
      pin.position.set(0.1, 0.015, 0);
      pivot.add(pin);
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
      const joint = new THREE.Mesh(new THREE.SphereGeometry(0.065, 18, 14), brightSteel);
      joint.position.set(0.27, -0.14, 0);
      pivot.add(joint);
      const toePad = new THREE.Mesh(new THREE.SphereGeometry(0.047, 14, 12), rubber);
      toePad.position.set(0.43, -0.87, 0);
      pivot.add(toePad);
      this.prongPivots.push(pivot);
    }
  }

  addPhysicsBounds() {
    const material = new CANNON.Material("cabinet");
    const add = (half, position) => {
      const body = new CANNON.Body({ mass: 0, material });
      body.addShape(new CANNON.Box(new CANNON.Vec3(...half)));
      body.position.set(...position);
      this.world.addBody(body);
    };
    add([4, 0.1, 2.9], [0, -0.1, 0]);
    // Keep the physical faces just inside the visible side glazing so prize
    // meshes and the claw cannot visually pass through the cabinet sides.
    add([0.1, 2.5, 2.9], [-3.99, 2.35, 0]);
    add([0.1, 2.5, 2.9], [3.99, 2.35, 0]);
    add([4, 2.5, 0.12], [0, 2.35, -2.9]);
    // Front stop is split so the right-hand prize outlet remains open.
    add([3.88, 0.28, 0.1], [0, 0.22, 2.82]);
  }

  loadPrizeArtwork() {
    const glass = (color, tint) => new THREE.MeshPhysicalMaterial({
      color,
      metalness: 0.06,
      roughness: 0.075,
      clearcoat: 1,
      clearcoatRoughness: 0.035,
      transmission: 0.04,
      thickness: 0.55,
      ior: 1.48,
      attenuationColor: tint,
      attenuationDistance: 0.48,
      envMapIntensity: 1.6,
      toneMapped: false,
    });
    this.ballArtMaterials = {
      red: glass("#c60022", "#780012"),
      pink: glass("#e05da4", "#b73776"),
      peach: glass("#f07855", "#a8321c"),
      amber: glass("#d67c12", "#8a4207"),
    };
    this.ballSphereGeometry ||= new THREE.SphereGeometry(1, 32, 24);
    for (const prize of this.prizes) {
      if (prize.type !== "bunny") this.attachBallArt(prize);
    }
  }

  attachBallArt(prize) {
    const material = this.ballArtMaterials?.[prize.type];
    if (!material || prize.artAttached) return;
    this.ballSphereGeometry ||= new THREE.SphereGeometry(1, 32, 24);
    const ball = new THREE.Mesh(this.ballSphereGeometry, material);
    ball.scale.setScalar(prize.radius);
    ball.castShadow = true;
    ball.receiveShadow = true;
    prize.mesh.add(ball);
    prize.artSprite = ball;
    prize.artAttached = true;
  }

  attachBunnyArt(prize) {
    if (prize.artAttached) return;
    this.bunnyMaterials ||= {
      fur: new THREE.MeshStandardMaterial({ color: "#f3e6d6", roughness: 0.88 }),
      lightFur: new THREE.MeshStandardMaterial({ color: "#fff2e5", roughness: 0.9 }),
      innerEar: new THREE.MeshStandardMaterial({ color: "#e8a7af", roughness: 0.8 }),
      eyes: new THREE.MeshStandardMaterial({ color: "#171417", roughness: 0.16, metalness: 0.03 }),
      nose: new THREE.MeshStandardMaterial({ color: "#e994a0", roughness: 0.48 }),
      glint: new THREE.MeshBasicMaterial({ color: "#fffaf4" }),
    };
    this.bunnySphereGeometry ||= new THREE.SphereGeometry(1, 24, 18);
    const model = new THREE.Group();
    model.position.y = 0.1;
    const add = (material, position, scale, rotation = [0, 0, 0]) => {
      const part = new THREE.Mesh(this.bunnySphereGeometry, material);
      part.position.set(...position);
      part.scale.set(...scale);
      part.rotation.set(...rotation);
      part.castShadow = true;
      part.receiveShadow = true;
      model.add(part);
      return part;
    };
    add(this.bunnyMaterials.fur, [0, -0.13, 0], [0.34, 0.43, 0.3]);
    add(this.bunnyMaterials.lightFur, [0, 0.36, 0.025], [0.39, 0.37, 0.34]);
    for (const side of [-1, 1]) {
      const earRotation = [0, 0, -side * 0.16];
      add(this.bunnyMaterials.fur, [side * 0.23, 0.76, -0.01], [0.145, 0.42, 0.12], earRotation);
      add(this.bunnyMaterials.innerEar, [side * 0.23, 0.76, 0.09], [0.075, 0.3, 0.025], earRotation);
      add(this.bunnyMaterials.fur, [side * 0.32, -0.08, 0.12], [0.14, 0.31, 0.15], [0, 0, side * -0.3]);
      add(this.bunnyMaterials.lightFur, [side * 0.19, -0.48, 0.13], [0.2, 0.13, 0.23]);
      add(this.bunnyMaterials.eyes, [side * 0.14, 0.41, 0.337], [0.044, 0.06, 0.036]);
      add(this.bunnyMaterials.glint, [side * 0.14 - 0.012, 0.433, 0.37], [0.012, 0.016, 0.01]);
      add(this.bunnyMaterials.lightFur, [side * 0.075, 0.27, 0.34], [0.1, 0.065, 0.055]);
    }
    add(this.bunnyMaterials.lightFur, [0, -0.4, -0.28], [0.12, 0.12, 0.12]);
    add(this.bunnyMaterials.nose, [0, 0.31, 0.405], [0.07, 0.05, 0.04]);
    prize.mesh.add(model);
    prize.bunnyModel = model;
    prize.artSprite = model;
    prize.artAttached = true;
  }

  seedPrizes() {
    const addPrize = (index, x, z, y, type, message = "", stickers = []) => {
      const radius = type === "bunny" ? 0.34 : 0.32;
      const body = new CANNON.Body({ mass: type === "bunny" ? 0.48 : 0.42, material: new CANNON.Material("prize"), linearDamping: 0.16, angularDamping: 0.24, allowSleep: true, sleepSpeedLimit: 0.12 });
      if (type === "bunny") {
        body.addShape(new CANNON.Sphere(0.29), new CANNON.Vec3(0, -0.12, 0));
        body.addShape(new CANNON.Sphere(0.27), new CANNON.Vec3(0, 0.27, 0));
        body.addShape(new CANNON.Sphere(0.13), new CANNON.Vec3(-0.17, -0.34, 0.03));
        body.addShape(new CANNON.Sphere(0.13), new CANNON.Vec3(0.17, -0.34, 0.03));
        // The visible bunny has wide arms and long ears. Include both in its
        // collision shape so the soft-looking artwork cannot sink into a wall.
        body.addShape(new CANNON.Sphere(0.17), new CANNON.Vec3(-0.3, -0.08, 0.08));
        body.addShape(new CANNON.Sphere(0.17), new CANNON.Vec3(0.3, -0.08, 0.08));
        body.addShape(new CANNON.Box(new CANNON.Vec3(0.13, 0.36, 0.11)), new CANNON.Vec3(-0.19, 0.63, 0));
        body.addShape(new CANNON.Box(new CANNON.Vec3(0.13, 0.36, 0.11)), new CANNON.Vec3(0.19, 0.63, 0));
      } else {
        body.addShape(new CANNON.Sphere(radius));
      }
      body.position.set(x, y, z);
      if (type === "bunny") {
        const pose = rand(index + 4101);
        const roll = pose < 0.2 ? 0 : pose < 0.58 ? Math.PI / 2 : pose < 0.82 ? Math.PI : Math.PI * 1.5;
        body.quaternion.setFromEuler(
          (rand(index + 4201) - 0.5) * 0.7,
          (rand(index + 4301) - 0.5) * 0.55,
          roll + (rand(index + 4401) - 0.5) * 0.32,
        );
        // Let the plushes tumble a little as they drop, then settle in varied
        // side, back, and upright poses instead of lining up like figurines.
        body.angularVelocity.set(
          (rand(index + 4501) - 0.5) * 0.55,
          (rand(index + 4601) - 0.5) * 0.35,
          (rand(index + 4701) - 0.5) * 0.65,
        );
      } else {
        body.angularVelocity.set(0, 0, 0);
      }
      this.world.addBody(body);
      const mesh = new THREE.Group();
      this.scene.add(mesh);
      const prize = {
        id: index, body, mesh, radius, type, message, stickers, held: false, custom: false,
        scale: type === "bunny" ? 0.83 : 1,
        previousPosition: new THREE.Vector3(x, y, z),
        previousQuaternion: new THREE.Quaternion(),
        renderQuaternion: new THREE.Quaternion(),
      };
      this.prizes.push(prize);
      if (type === "bunny") this.attachBunnyArt(prize);
      return prize;
    };
    let index = 0;
    const rand = (seed) => { const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453123; return v - Math.floor(v); };
    const ballType = (seed) => {
      const color = rand(seed);
      return color < 0.3 ? "pink" : color < 0.56 ? "red" : color < 0.8 ? "peach" : "amber";
    };
    // Close packed staggered rows. A second partial layer settles into the spaces.
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 12; col++) {
        const x = -3.47 + col * 0.63 + (row % 2) * 0.31 + (rand(index + 2) - 0.5) * 0.035;
        const z = -2.2 + row * 0.63 + (rand(index + 5) - 0.5) * 0.035;
        if (x > 3.43 || rand(index + 19) < 0.04) { index++; continue; }
        const type = rand(index + 401) < 0.12 ? "bunny" : ballType(index + 701);
        const msg = type === "bunny" ? "" : ["You are doing better than you think.", "Small steps still move you forward.", "The world is brighter with you in it."][index % 3];
        addPrize(index++, x, z, 0.45 + rand(index + 9) * 0.06, type, msg, []);
      }
    }
    for (let i = 0; i < 66; i++) {
      const x = -3.35 + rand(i + 222) * 6.7;
      const z = -2.05 + rand(i + 333) * 4.1;
      const type = rand(i + 888) < 0.12 ? "bunny" : ballType(i + 999);
      addPrize(index++, x, z, 1.12 + rand(i + 444) * 0.24, type, type === "bunny" ? "" : "You have got this.", []);
    }
    for (let i = 0; i < 28; i++) {
      const x = -3.1 + rand(i + 1422) * 6.2;
      const z = -1.8 + rand(i + 1533) * 3.6;
      const type = rand(i + 1888) < 0.1 ? "bunny" : ballType(i + 1999);
      addPrize(index++, x, z, 1.85 + rand(i + 1444) * 0.18, type, type === "bunny" ? "" : "You are enough.", []);
    }
    // Add roughly half the existing ball stock as another loose drop layer.
    // The existing Cannon world settles these into the pit at startup.
    for (let i = 0; i < 80; i++) {
      const x = -3.35 + rand(i + 2422) * 6.7;
      const z = -2.05 + rand(i + 2533) * 4.1;
      const type = ballType(i + 2999);
      addPrize(index++, x, z, 1.52 + rand(i + 2444) * 0.18, type, "You have got this.", []);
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
    if (event.key === "Escape" || !document.getElementById("message-composer").hidden || !document.getElementById("prize-reveal").hidden || !document.getElementById("bunny-reveal").hidden) return;
    const key = event.key.toLowerCase();
    if (["arrowleft", "arrowright", "arrowup", "arrowdown", "w", "a", "s", "d", " "].includes(key)) {
      event.preventDefault();
      this.unlockAudio();
      if (key === "arrowdown") {
        if (!event.repeat) this.startAutoGrab();
        return;
      }
      if (key === " " && !event.repeat) this.grab();
      this.keys.add(key);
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
    const centerY = this.clawY - 0.88;
    const touchingNow = new Set();
    for (const prize of this.prizes) {
      if (prize.held || prize.body.type !== CANNON.Body.DYNAMIC) continue;
      const b = prize.body;
      const dx = b.position.x - this.clawX;
      const dz = b.position.z - this.clawZ;
      const dy = b.position.y - centerY;
      const radial = Math.hypot(dx, dz);
      const touch = prize.radius + 0.51 * this.prongOpen + 0.06;
      if (radial < touch && Math.abs(dy) < prize.radius + 0.14 && this.clawY < 3.25) {
        touchingNow.add(prize.id);
        const len = Math.max(0.02, radial);
        if (!this.lastContacts.has(prize.id)) {
          const impulse = 0.035 + Math.min(0.06, (touch - radial) * 0.12);
          b.applyImpulse(new CANNON.Vec3((dx / len) * impulse, 0.02, (dz / len) * impulse), b.position);
          this.playMechanicalSound("touch");
        }
        b.wakeUp();
      }
    }
    this.lastContacts = touchingNow;
  }

  grab() {
    const automatic = this.autoCycle && this.mode === "descending";
    if ((!automatic && this.mode !== "idle") || this.clawY > 2.05) return;
    this.playMechanicalSound("close");
    this.mode = "closing";
    this.closeElapsed = 0;
    this.pendingCapture = null;
    const centerY = this.clawY - 1.04;
    const candidates = this.prizes.map((prize) => {
      const b = prize.body;
      const dx = b.position.x - this.clawX;
      const dz = b.position.z - this.clawZ;
      const dy = b.position.y - centerY;
      const radial = Math.hypot(dx, dz);
      const verticalError = dy + prize.radius;
      const distance = Math.hypot(radial * 1.12, verticalError);
      return { prize, radial, verticalError, distance };
    }).filter(({ prize, radial, verticalError }) => !prize.held && prize.body.type === CANNON.Body.DYNAMIC && radial < 0.54 && Math.abs(verticalError) < 0.24)
      .sort((a, b) => a.distance - b.distance);
    const target = candidates[0];
    if (!target) return;
    const quality = clamp(1 - target.distance / 0.6, 0, 1);
    const chance = automatic ? 1 : clamp(0.2 + quality * 0.65 + (target.prize.type === "bunny" ? -0.08 : 0), 0.12, 0.88);
    if (Math.random() < chance) {
      this.pendingCapture = target.prize;
      this.pendingCapture.held = true;
      this.pendingCapture.body.type = CANNON.Body.KINEMATIC;
      this.pendingCapture.body.mass = 0;
      this.pendingCapture.body.updateMassProperties();
      this.pendingCapture.body.velocity.setZero();
      this.captureStart = this.pendingCapture.body.position.clone();
    }
  }

  startAutoGrab() {
    if (this.mode !== "idle") return;
    this.autoCycle = true;
    this.mode = "descending";
    this.prongOpen = 1;
  }

  finishAutoGrab() {
    this.autoCycle = false;
    this.mode = "idle";
    this.clawY = 4.32;
    this.prongOpen = 1;
    this.clawX = 0;
    this.clawZ = 1.4;
  }

  addCustomPrize(record) {
    const b = new CANNON.Body({ mass: 0.42, linearDamping: 0.15, angularDamping: 0.22 });
    b.addShape(new CANNON.Sphere(0.32));
    b.position.set(3.05, 2.1, 2.2);
    b.velocity.set(-0.65, 0.8, -0.1);
    this.world.addBody(b);
    const mesh = new THREE.Group();
    this.scene.add(mesh);
    const prize = {
      id: this.prizes.length, body: b, mesh, radius: 0.32, type: "pink", message: record.message,
      stickers: record.stickers || [], held: false, custom: true,
      previousPosition: new THREE.Vector3(3.05, 2.1, 2.2),
      previousQuaternion: new THREE.Quaternion(),
      renderQuaternion: new THREE.Quaternion(),
    };
    this.prizes.push(prize);
    this.attachBallArt(prize);
  }

  update(dt) {
    this.clock += dt;
    const movingX = (this.keys.has("arrowright") || this.keys.has("d") ? 1 : 0) - (this.keys.has("arrowleft") || this.keys.has("a") ? 1 : 0);
    const movingZ = (this.keys.has("s") ? 1 : 0) - (this.keys.has("w") ? 1 : 0);
    const oldVX = this.velocityX, oldVZ = this.velocityZ;
    this.velocityX += (movingX * 3.8 - this.velocityX) * Math.min(1, dt * 4.8);
    this.velocityZ += (movingZ * 3.1 - this.velocityZ) * Math.min(1, dt * 4.4);
    if (this.mode !== "delivering") {
      // The open claw spans roughly 0.55 units beyond its carriage center.
      // Reserve that clearance from the walls and from front/back glazing.
      this.clawX = clamp(this.clawX + this.velocityX * dt, -3.0, 3.0);
      this.clawZ = clamp(this.clawZ + this.velocityZ * dt, -2.0, 2.0);
    }
    if (this.mode === "idle" || this.mode === "closing") {
      if (this.keys.has("arrowup")) this.clawY = Math.min(4.32, this.clawY + 2.7 * dt);
    } else if (this.mode === "descending") {
      this.clawY = Math.max(1.72, this.clawY - 1.8 * dt);
      if (this.clawY <= 1.72) this.grab();
    } else if (this.mode === "carrying") {
      if (this.autoCycle || this.keys.has("arrowup")) this.clawY = Math.min(4.32, this.clawY + 2.8 * dt);
      else if (this.keys.has("arrowdown")) this.clawY = Math.max(1.72, this.clawY - 2 * dt);
      if (this.clawY >= 4.28) this.mode = "delivering";
    } else if (this.mode === "returning") {
      this.clawY = Math.min(4.32, this.clawY + 2.5 * dt);
      if (this.clawY >= 4.28) this.finishAutoGrab();
    }
    if (this.mode === "closing") {
      this.closeElapsed += dt;
      this.prongOpen = Math.max(0.12, 1 - this.closeElapsed / 0.34);
      if (this.pendingCapture) {
        const catchProgress = smooth(clamp((this.closeElapsed - 0.07) / 0.27, 0, 1));
        const body = this.pendingCapture.body;
        const headRotation = new THREE.Euler(this.swingZ, 0, -this.swingX);
        const localHold = new THREE.Vector3(0, -1.04, 0).applyEuler(headRotation);
        body.position.set(
          THREE.MathUtils.lerp(this.captureStart.x, this.clawX + localHold.x, catchProgress),
          THREE.MathUtils.lerp(this.captureStart.y, this.clawY + localHold.y, catchProgress),
          THREE.MathUtils.lerp(this.captureStart.z, this.clawZ + localHold.z, catchProgress),
        );
      }
      if (this.closeElapsed >= 0.34) {
        this.captured = this.pendingCapture;
        this.pendingCapture = null;
        this.captureStart = null;
        this.carryOffset = new THREE.Vector3(0, -0.12, 0);
        this.mode = this.captured ? "carrying" : this.autoCycle ? "returning" : "idle";
        this.playMechanicalSound(this.captured ? "success" : "miss");
      }
    } else if (this.mode === "idle") this.prongOpen = Math.min(1, this.prongOpen + dt * 3);
    if (this.mode === "delivering") {
      this.clawY = Math.min(4.32, this.clawY + 2.4 * dt);
      const dx = 2.95 - this.clawX, dz = 2.0 - this.clawZ;
      this.clawX += clamp(dx, -2.35 * dt, 2.35 * dt);
      this.clawZ += clamp(dz, -2.0 * dt, 2.0 * dt);
      if (Math.abs(dx) < 0.06 && Math.abs(dz) < 0.06) {
        this.mode = "dropping";
        this.playMechanicalSound("drop");
        this.deliveryTime = 0.42;
      }
    } else if (this.mode === "dropping") {
      this.deliveryTime -= dt;
      this.prongOpen = Math.min(1, this.prongOpen + dt * 3);
      if (this.deliveryTime <= 0) {
        const prize = this.captured;
        if (prize) {
          prize.body.type = CANNON.Body.DYNAMIC;
          prize.body.mass = prize.type === "bunny" ? 0.48 : 0.42;
          prize.body.updateMassProperties();
          prize.held = false;
          prize.body.position.set(3.15, 0.68, 2.12);
          prize.body.velocity.set(0.6, -0.7, -0.6);
          prize.body.wakeUp();
          this.onPrizeDrop(prize);
          this.removePrize(prize);
        }
        this.captured = null;
        if (this.autoCycle) this.finishAutoGrab();
        else {
          this.mode = "idle";
          this.clawX = 0;
          this.clawZ = 1.4;
        }
      }
    }
    const accelX = (this.velocityX - oldVX) / Math.max(dt, 0.0001);
    const accelZ = (this.velocityZ - oldVZ) / Math.max(dt, 0.0001);
    this.swingVX += (-3.4 * this.swingX - 1.15 * this.swingVX - accelX * 0.27) * dt;
    this.swingVZ += (-3.4 * this.swingZ - 1.15 * this.swingVZ - accelZ * 0.29) * dt;
    this.swingX = clamp(this.swingX + this.swingVX * dt, -0.48, 0.48);
    this.swingZ = clamp(this.swingZ + this.swingVZ * dt, -0.44, 0.44);
    if (movingX || movingZ || this.mode === "descending") this.contactPrizes();
    this.updateMotorAudio(Boolean(
      movingX || movingZ || this.keys.has("arrowup") || this.keys.has("arrowdown") ||
      this.mode === "descending" || this.mode === "returning" || this.mode === "delivering" ||
      (this.mode === "carrying" && this.autoCycle)
    ));

    if (this.mode === "closing") this.prongOpen = Math.max(0.12, 1 - this.closeElapsed / 0.34);
    for (const prize of this.prizes) {
      prize.previousPosition.set(prize.body.position.x, prize.body.position.y, prize.body.position.z);
      prize.previousQuaternion.set(prize.body.quaternion.x, prize.body.quaternion.y, prize.body.quaternion.z, prize.body.quaternion.w);
    }
    this.world.step(1 / 60, dt, 3);
  }

  syncMeshes(alpha = 1) {
    for (const prize of this.prizes) {
      const b = prize.body;
      prize.mesh.position.set(
        THREE.MathUtils.lerp(prize.previousPosition.x, b.position.x, alpha),
        THREE.MathUtils.lerp(prize.previousPosition.y, b.position.y, alpha),
        THREE.MathUtils.lerp(prize.previousPosition.z, b.position.z, alpha),
      );
      prize.renderQuaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
      prize.mesh.quaternion.set(
        prize.previousQuaternion.x, prize.previousQuaternion.y, prize.previousQuaternion.z, prize.previousQuaternion.w,
      ).slerp(prize.renderQuaternion, alpha);
      if (prize.type === "bunny") {
        prize.mesh.scale.setScalar(prize.scale);
      }
    }
    // Leave prize draw order to Three.js depth testing. Forcing a per-frame
    // renderOrder on the glass spheres makes rear prizes paint over nearer
    // ones as the camera or pile moves, which looks like flicker/merging.
  }

  removePrize(prize) {
    const index = this.prizes.indexOf(prize);
    if (index >= 0) this.prizes.splice(index, 1);
    this.world.removeBody(prize.body);
    this.scene.remove(prize.mesh);
  }

  syncClaw() {
    this.trolley.position.set(this.clawX, 4.48, this.clawZ);
    const tiltX = this.swingZ;
    const tiltZ = -this.swingX;
    const length = 4.45 - this.clawY;
    this.cable.position.set(this.clawX, 4.48 - length / 2, this.clawZ);
    this.cable.scale.y = Math.max(0.08, length);
    this.cable.rotation.set(tiltX, 0, tiltZ);
    this.cableCoil.position.copy(this.cable.position);
    this.cableCoil.scale.set(1, Math.max(0.08, length), 1);
    this.cableCoil.rotation.copy(this.cable.rotation);
    this.head.position.set(this.clawX, this.clawY + Math.sin(this.clock * 5) * Math.abs(this.swingX) * 0.06, this.clawZ);
    this.head.rotation.set(tiltX, 0, tiltZ);
    for (let i = 0; i < this.prongPivots.length; i++) {
      const prong = this.prongPivots[i];
      const closePhase = clamp((1 - this.prongOpen - i * 0.035) / 0.88, 0, 1);
      const hinge = smooth(closePhase);
      prong.scale.set(1, 1, 1);
      prong.rotation.y = i * Math.PI * 2 / 3 + this.swingZ * 0.18;
      prong.rotation.z = -hinge * 0.36;
    }
    if (this.captured) {
      const p = this.captured.body;
      const headRotation = new THREE.Euler(this.swingZ, 0, -this.swingX);
      const localHold = new THREE.Vector3(this.carryOffset.x, -0.92 + this.carryOffset.y, this.carryOffset.z).applyEuler(headRotation);
      p.position.set(
        this.head.position.x + localHold.x,
        this.head.position.y + localHold.y,
        this.head.position.z + localHold.z,
      );
      p.velocity.set(this.velocityX + this.swingVX * 1.04, 0, this.velocityZ + this.swingVZ * 1.04);
      p.quaternion.setFromEuler(this.swingZ, this.clock * 0.95, -this.swingX);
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
    this.syncMeshes(this.accumulator / (1 / 60));
    this.syncClaw();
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
    this.renderer.dispose();
  }
}
