/**
 * Guardian 60 GHz — Interactive 3D Hospital Room (Three.js, 100% Offline)
 *
 * Renders a refined architectural French hospital room (Atelier Médical · Bone & Sage):
 *   - Cutaway alabaster walls (backface-culled so 360 deg orbit is never blocked)
 *   - Detailed European medical bed (left safety rail, sage blanket throw, dynamic under-bed LED)
 *   - Light-oak nightstand, medical headwall (reading light & gas outlets), frosted window, sage curtain
 *   - Wall-mounted Guardian 60 GHz box with live color screen, status LED bar & 3D IMU tilt
 *   - Anatomically grounded articulated anonymous patient & caregiver mannequins
 *   - Frame-rate-independent damped 360 deg mouse/touch orbit, wheel zoom & ResizeObserver
 */

(function () {
  "use strict";

  const JOINT_NAMES = [
    "head", "neck", "lShoulder", "rShoulder", "lElbow", "rElbow",
    "lHand", "rHand", "pelvis", "lHip", "rHip", "lKnee", "rKnee", "lFoot", "rFoot"
  ];

  const LIMB_SEGMENTS = [
    ["head", "neck", 0.044],
    ["neck", "lShoulder", 0.046],
    ["neck", "rShoulder", 0.046],
    ["lShoulder", "lElbow", 0.041],
    ["lElbow", "lHand", 0.032],
    ["rShoulder", "rElbow", 0.041],
    ["rElbow", "rHand", 0.032],
    ["neck", "pelvis", 0.088],
    ["pelvis", "lHip", 0.056],
    ["pelvis", "rHip", 0.056],
    ["lHip", "lKnee", 0.054],
    ["lKnee", "lFoot", 0.039],
    ["rHip", "rKnee", 0.054],
    ["rKnee", "rFoot", 0.039],
  ];

  // Radar coords (x, y, z) -> Three.js coords (X=x, Y=z, Z=-(y-1.90))
  function r2t(rx, ry, rz) {
    return [rx, rz, -(ry - 1.90)];
  }

  /**
   * Build anatomically aligned 3D poses matched strictly to the 3D bed mesh:
   *   Bed mattress: X in [-0.56, +0.56], top surface Y = 0.55..0.595, Z in [-0.96, +0.86]
   *   Pillow center: Z = -0.71, top Y = 0.65
   *   Open right floor: X in [0.68, 1.95], Y = 0.0
   */
  function buildPose3D(state, cx, cy, zTop, bz, tPhase) {
    const breath = Math.sin(tPhase * 1.5) * 0.008;
    const sway = Math.sin(tPhase * 2.0) * 0.018;
    const roll = Math.sin(tPhase * 1.8) * 0.018;

    if (state === "LYING") {
      const lx = Math.max(-0.20, Math.min(0.20, cx * 0.30));
      // Direct Three.js coordinates [X, Y, Z] for millimeter-accurate mattress/pillow contact
      return {
        head:      [lx + roll * 0.5, 0.72,          -0.68],
        neck:      [lx + roll * 0.3, 0.65 + breath, -0.50],
        lShoulder: [lx - 0.19,       0.64 + breath, -0.44],
        rShoulder: [lx + 0.19,       0.64 + breath, -0.44],
        lElbow:    [lx - 0.25,       0.62,          -0.18],
        rElbow:    [lx + 0.25,       0.62,          -0.18],
        lHand:     [lx - 0.21,       0.61,           0.05],
        rHand:     [lx + 0.21,       0.61,           0.05],
        pelvis:    [lx,              0.63,          -0.06],
        lHip:      [lx - 0.11,       0.63,          -0.02],
        rHip:      [lx + 0.11,       0.63,          -0.02],
        lKnee:     [lx - 0.12,       0.65,           0.32],
        rKnee:     [lx + 0.12,       0.65,           0.32],
        lFoot:     [lx - 0.13,       0.63,           0.66],
        rFoot:     [lx + 0.13,       0.63,           0.66],
      };
    }

    if (state === "SITTING_IN_BED") {
      const lx = Math.max(-0.18, Math.min(0.22, cx * 0.35));
      return {
        head:      [lx,        1.32 + breath, -0.24],
        neck:      [lx,        1.16 + breath, -0.26],
        lShoulder: [lx - 0.19, 1.10 + breath, -0.25],
        rShoulder: [lx + 0.19, 1.10 + breath, -0.25],
        lElbow:    [lx - 0.25, 0.87,          -0.12],
        rElbow:    [lx + 0.25, 0.87,          -0.12],
        lHand:     [lx - 0.18, 0.67,           0.06],
        rHand:     [lx + 0.18, 0.67,           0.06],
        pelvis:    [lx,        0.65,          -0.20],
        lHip:      [lx - 0.11, 0.64,          -0.14],
        rHip:      [lx + 0.11, 0.64,          -0.14],
        lKnee:     [lx - 0.13, 0.66,           0.24],
        rKnee:     [lx + 0.13, 0.66,           0.24],
        lFoot:     [lx - 0.13, 0.63,           0.60],
        rFoot:     [lx + 0.13, 0.63,           0.60],
      };
    }

    if (state === "BED_EDGE") {
      // Pelvis firmly seated on right mattress edge (X=0.43), feet planted flat on floor (Y=0.05)
      const ex = 0.43;
      const ez = 0.02;
      return {
        head:      [ex + 0.11, 1.31 + breath, ez],
        neck:      [ex + 0.06, 1.15 + breath, ez],
        lShoulder: [ex + 0.04, 1.09 + breath, ez - 0.19],
        rShoulder: [ex + 0.04, 1.09 + breath, ez + 0.19],
        lElbow:    [ex + 0.10, 0.86,          ez - 0.23],
        rElbow:    [ex + 0.10, 0.86,          ez + 0.23],
        lHand:     [ex + 0.08, 0.63,          ez - 0.22],
        rHand:     [ex + 0.08, 0.63,          ez + 0.22],
        pelvis:    [ex,        0.64,          ez],
        lHip:      [ex + 0.05, 0.63,          ez - 0.11],
        rHip:      [ex + 0.05, 0.63,          ez + 0.11],
        lKnee:     [ex + 0.34, 0.56,          ez - 0.12],
        rKnee:     [ex + 0.34, 0.56,          ez + 0.12],
        lFoot:     [ex + 0.37, 0.05,          ez - 0.12],
        rFoot:     [ex + 0.37, 0.05,          ez + 0.12],
      };
    }

    if (state === "FALL") {
      // Side-lying floor fall oriented along the wide-open right corridor (X ~ 1.36, Z ~ 0.05..0.95)
      // Completely clear of the bed (X <= 0.62) and right wall (X = 2.15), 100% visible from 3/4 view
      const fx = Math.max(1.28, Math.min(1.52, cx > 1.2 ? cx : 1.38));
      const fz = 0.42;
      return {
        head:      [fx + 0.08, 0.13, fz - 0.46],
        neck:      [fx + 0.04, 0.11, fz - 0.30],
        lShoulder: [fx - 0.10, 0.15, fz - 0.24],
        rShoulder: [fx + 0.15, 0.09, fz - 0.22],
        lElbow:    [fx - 0.22, 0.11, fz - 0.04],
        rElbow:    [fx + 0.24, 0.08, fz - 0.02],
        lHand:     [fx - 0.12, 0.06, fz + 0.12],
        rHand:     [fx + 0.32, 0.06, fz + 0.14],
        pelvis:    [fx - 0.02, 0.11, fz + 0.06],
        lHip:      [fx - 0.11, 0.13, fz + 0.10],
        rHip:      [fx + 0.08, 0.09, fz + 0.12],
        lKnee:     [fx - 0.22, 0.11, fz + 0.38],
        rKnee:     [fx + 0.14, 0.09, fz + 0.40],
        lFoot:     [fx - 0.12, 0.06, fz + 0.64],
        rFoot:     [fx + 0.22, 0.06, fz + 0.66],
      };
    }

    // STANDING on open floor beside the bed
    const h = Math.max(1.56, Math.min(1.80, zTop || 1.68));
    const sx = Math.max(1.02, Math.min(1.56, cx > 0.85 ? cx : 1.12));
    const sz = Math.max(-0.45, Math.min(0.55, -(cy - 1.90)));
    return {
      head:      [sx,        h,          sz],
      neck:      [sx,        h * 0.865,  sz],
      lShoulder: [sx - 0.19, h * 0.825,  sz],
      rShoulder: [sx + 0.19, h * 0.825,  sz],
      lElbow:    [sx - 0.24, h * 0.64,   sz + sway],
      rElbow:    [sx + 0.24, h * 0.64,   sz - sway],
      lHand:     [sx - 0.22, h * 0.47,   sz + sway * 1.6],
      rHand:     [sx + 0.22, h * 0.47,   sz - sway * 1.6],
      pelvis:    [sx,        h * 0.525,  sz],
      lHip:      [sx - 0.11, h * 0.50,   sz],
      rHip:      [sx + 0.11, h * 0.50,   sz],
      lKnee:     [sx - 0.11, h * 0.275,  sz - sway],
      rKnee:     [sx + 0.11, h * 0.275,  sz + sway],
      lFoot:     [sx - 0.12, 0.04,       sz - sway * 1.4],
      rFoot:     [sx + 0.12, 0.04,       sz + sway * 1.4],
    };
  }

  class ArticulatedMannequin {
    constructor(scene, bodyColor, headColor) {
      this.group = new THREE.Group();
      this.bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.46, metalness: 0.06 });
      this.headMat = new THREE.MeshStandardMaterial({ color: headColor, roughness: 0.36, metalness: 0.04 });

      this.headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.112, 22, 18), this.headMat);
      this.headMesh.castShadow = true;
      this.group.add(this.headMesh);

      this.jointMeshes = {};
      const jGeo = new THREE.SphereGeometry(0.044, 14, 12);
      for (const name of JOINT_NAMES) {
        if (name === "head") continue;
        const m = new THREE.Mesh(jGeo, this.bodyMat);
        m.castShadow = true;
        this.group.add(m);
        this.jointMeshes[name] = m;
      }

      this.limbs = [];
      const cylGeo = new THREE.CylinderGeometry(1, 0.92, 1, 14);
      for (const [a, b, r] of LIMB_SEGMENTS) {
        const mesh = new THREE.Mesh(cylGeo, this.bodyMat);
        mesh.castShadow = true;
        this.group.add(mesh);
        this.limbs.push({ a, b, r, mesh });
      }

      this.current = null;
      this._vA = new THREE.Vector3();
      this._vB = new THREE.Vector3();
      this._dir = new THREE.Vector3();
      this._up = new THREE.Vector3(0, 1, 0);
      this._quat = new THREE.Quaternion();
      scene.add(this.group);
    }

    setHeadColor(hex) {
      this.headMat.color.setHex(hex);
    }

    setVisible(v) {
      this.group.visible = v;
    }

    update(targetPose, alpha = 0.16) {
      if (!this.current) {
        this.current = {};
        for (const k of JOINT_NAMES) this.current[k] = targetPose[k].slice();
      } else {
        for (const k of JOINT_NAMES) {
          this.current[k][0] += (targetPose[k][0] - this.current[k][0]) * alpha;
          this.current[k][1] += (targetPose[k][1] - this.current[k][1]) * alpha;
          this.current[k][2] += (targetPose[k][2] - this.current[k][2]) * alpha;
        }
      }

      const h = this.current.head;
      this.headMesh.position.set(h[0], h[1], h[2]);
      for (const name of JOINT_NAMES) {
        if (name === "head") continue;
        const p = this.current[name];
        this.jointMeshes[name].position.set(p[0], p[1], p[2]);
      }

      for (const limb of this.limbs) {
        const pa = this.current[limb.a];
        const pb = this.current[limb.b];
        this._vA.set(pa[0], pa[1], pa[2]);
        this._vB.set(pb[0], pb[1], pb[2]);
        this._dir.subVectors(this._vB, this._vA);
        const len = Math.max(0.01, this._dir.length());
        limb.mesh.position.copy(this._vA).addScaledVector(this._dir, 0.5);
        limb.mesh.scale.set(limb.r, len, limb.r);
        this._dir.normalize();
        this._quat.setFromUnitVectors(this._up, this._dir);
        limb.mesh.quaternion.copy(this._quat);
      }
    }
  }

  class HospitalRoom3D {
    constructor(containerEl) {
      this.container = containerEl;
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0xDCD7CC);

      this.camera = new THREE.PerspectiveCamera(41, 16 / 10, 0.1, 40);
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.outputEncoding = THREE.sRGBEncoding;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.04;
      this.renderer.domElement.style.width = "100%";
      this.renderer.domElement.style.height = "100%";
      this.renderer.domElement.style.display = "block";
      this.container.appendChild(this.renderer.domElement);

      // Orbit camera state: balanced 3/4 view framing bed, open floor & right-wall Guardian box
      this.target = new THREE.Vector3(0.30, 0.72, -0.06);
      this.targetGoal = this.target.clone();
      this.sph = { theta: -0.64, phi: 1.06, radius: 4.80 };
      this.sphGoal = { ...this.sph };
      this.animPhase = 0;
      this._lastTime = performance.now();

      // Live clinical state
      this.state = {
        posture: "LYING",
        hasLive: false,
        cx: 0.0,
        cy: 1.9,
        zTop: 1.68,
        bedZone: { x_min: -0.65, x_max: 0.65, y_min: 1.20, y_max: 2.60, mattress_height_m: 0.55 },
        ledState: "OFF",
        imuTiltDeg: 0.0,
        lux: 3.2,
        caregiver: false,
        caregiverPos: [1.46, 2.08],
        screenMode: "DIM_CLOCK",
      };

      this._buildLighting();
      this._buildRoomArchitecture();
      this._buildMedicalBed();
      this._buildNightstand();
      this._buildGuardianWallBox();
      this._buildFallRing();

      this.patient = new ArticulatedMannequin(this.scene, 0x26323D, 0x2D6A5B);
      this.caregiver = new ArticulatedMannequin(this.scene, 0x5B21B6, 0x7C3AED);
      this.caregiver.setVisible(false);

      this._bindControls();
      this.resize();
      window.addEventListener("resize", () => this.resize());
      if (typeof ResizeObserver !== "undefined") {
        new ResizeObserver(() => this.resize()).observe(this.container);
      }
      this._loop();
    }

    _buildLighting() {
      this.hemiLight = new THREE.HemisphereLight(0xFFFDF8, 0xB8B2A5, 0.85);
      this.scene.add(this.hemiLight);

      this.sunLight = new THREE.DirectionalLight(0xFFF8EC, 1.05);
      this.sunLight.position.set(-2.6, 4.4, 2.2);
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(1024, 1024);
      this.sunLight.shadow.camera.near = 0.5;
      this.sunLight.shadow.camera.far = 14;
      this.sunLight.shadow.camera.left = -3.2;
      this.sunLight.shadow.camera.right = 3.2;
      this.sunLight.shadow.camera.top = 3.2;
      this.sunLight.shadow.camera.bottom = -3.2;
      this.sunLight.shadow.bias = -0.0005;
      this.scene.add(this.sunLight);

      this.fillLight = new THREE.DirectionalLight(0xDCE9F5, 0.28);
      this.fillLight.position.set(3.0, 2.2, 2.5);
      this.scene.add(this.fillLight);

      // Subtle warm reading lamp glow above headwall
      this.sconceLight = new THREE.PointLight(0xFFF0D4, 0.22, 2.6, 2.0);
      this.sconceLight.position.set(-0.02, 1.62, -1.18);
      this.scene.add(this.sconceLight);

      // Under-bed real dynamic LED PointLight
      this.bedLedLight = new THREE.PointLight(0xF59E0B, 0.0, 3.4, 1.6);
      this.bedLedLight.position.set(0.42, 0.22, 0.0);
      this.scene.add(this.bedLedLight);
    }

    _buildRoomArchitecture() {
      const floorMat = new THREE.MeshStandardMaterial({ color: 0xDFDBD1, roughness: 0.78, metalness: 0.02 });
      const wallMat = new THREE.MeshStandardMaterial({ color: 0xF2EFE9, roughness: 0.88, side: THREE.FrontSide });
      const plinthMat = new THREE.MeshStandardMaterial({ color: 0xC6C0B4, roughness: 0.7 });
      const oakMat = new THREE.MeshStandardMaterial({ color: 0xC9A882, roughness: 0.62 });
      const whiteMedMat = new THREE.MeshStandardMaterial({ color: 0xFAFAFA, roughness: 0.45 });
      const slateMat = new THREE.MeshStandardMaterial({ color: 0x52606D, roughness: 0.5 });

      // Floor (4.6m x 3.8m)
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.8), floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(0.35, 0, 0.15);
      floor.receiveShadow = true;
      this.scene.add(floor);

      // Subtle architectural tile seams
      const grid = new THREE.GridHelper(4.4, 9, 0xCBC5B8, 0xD3CEC2);
      grid.position.set(0.35, 0.003, 0.15);
      grid.material.opacity = 0.34;
      grid.material.transparent = true;
      this.scene.add(grid);

      // Back headwall (Z = -1.35, facing +Z so unobstructed when orbited from behind)
      const backWall = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 2.55), wallMat);
      backWall.position.set(0.35, 1.275, -1.35);
      backWall.receiveShadow = true;
      this.scene.add(backWall);

      // Right wall (X = +2.15, facing -X — holds the Guardian 60 GHz Box)
      const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 2.55), wallMat);
      rightWall.rotation.y = -Math.PI / 2;
      rightWall.position.set(2.15, 1.275, 0.15);
      rightWall.receiveShadow = true;
      this.scene.add(rightWall);

      // Baseboards
      const pl1 = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.09, 0.025), plinthMat);
      pl1.position.set(0.35, 0.045, -1.335);
      this.scene.add(pl1);
      const pl2 = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.09, 3.8), plinthMat);
      pl2.position.set(2.135, 0.045, 0.15);
      this.scene.add(pl2);

      // Architectural medical headwall panel (warm oak + matte white medical rail)
      const oakBack = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.95, 0.04), oakMat);
      oakBack.position.set(-0.22, 0.85, -1.325);
      oakBack.receiveShadow = true;
      this.scene.add(oakBack);

      const whiteBand = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.32, 0.048), whiteMedMat);
      whiteBand.position.set(-0.22, 1.47, -1.325);
      this.scene.add(whiteBand);

      // Subtle medical headwall details (reading sconce bar + medical gas/power outlets)
      const sconceBar = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.045, 0.07), whiteMedMat);
      sconceBar.position.set(0.0, 1.66, -1.31);
      this.scene.add(sconceBar);

      const portColors = [0x2D6A5B, 0xD97706, 0x64748B];
      for (let i = 0; i < 3; i++) {
        const port = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.02), slateMat);
        port.position.set(-0.42 + i * 0.12, 1.47, -1.298);
        this.scene.add(port);
        const cap = new THREE.Mesh(
          new THREE.CircleGeometry(0.017, 12),
          new THREE.MeshBasicMaterial({ color: portColors[i] })
        );
        cap.position.set(-0.42 + i * 0.12, 1.47, -1.286);
        this.scene.add(cap);
      }

      // Frosted hospital window on back-right wall
      const winFrame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.25, 0.05), whiteMedMat);
      winFrame.position.set(1.48, 1.48, -1.33);
      this.scene.add(winFrame);
      this.winGlassMat = new THREE.MeshBasicMaterial({ color: 0xEAF3F8 });
      const winGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 1.12), this.winGlassMat);
      winGlass.position.set(1.48, 1.48, -1.30);
      this.scene.add(winGlass);

      // Gathered botanical sage privacy curtain tucked neatly at far front-right wall edge
      const curtainMat = new THREE.MeshStandardMaterial({ color: 0x7E998D, roughness: 0.85 });
      for (let i = 0; i < 4; i++) {
        const fold = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.072, 2.30, 10), curtainMat);
        fold.position.set(2.05, 1.16, 1.75 - i * 0.08);
        fold.castShadow = true;
        this.scene.add(fold);
      }
    }

    _buildMedicalBed() {
      const bedGroup = new THREE.Group();
      const aluMat = new THREE.MeshStandardMaterial({ color: 0xA8B0B8, roughness: 0.38, metalness: 0.52 });
      const oakMat = new THREE.MeshStandardMaterial({ color: 0xCCA980, roughness: 0.58 });
      const sheetMat = new THREE.MeshStandardMaterial({ color: 0xF9F9F7, roughness: 0.82 });
      const duvetMat = new THREE.MeshStandardMaterial({ color: 0xFFFFFF, roughness: 0.88 });
      const throwMat = new THREE.MeshStandardMaterial({ color: 0x5B8679, roughness: 0.85 });

      // 4 casters & legs (creating crisp 0.28m under-bed clearance)
      const legGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.30, 10);
      const wheelGeo = new THREE.CylinderGeometry(0.05, 0.05, 0.035, 12);
      const wheelMat = new THREE.MeshStandardMaterial({ color: 0x333B44, roughness: 0.6 });
      for (const [lx, lz] of [[-0.52, -0.78], [0.52, -0.78], [-0.52, 0.78], [0.52, 0.78]]) {
        const leg = new THREE.Mesh(legGeo, aluMat);
        leg.position.set(lx, 0.20, lz);
        leg.castShadow = true;
        bedGroup.add(leg);
        const w = new THREE.Mesh(wheelGeo, wheelMat);
        w.rotation.z = Math.PI / 2;
        w.position.set(lx, 0.05, lz);
        bedGroup.add(w);
      }

      // Main metal chassis platform
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.08, 1.88), aluMat);
      chassis.position.set(0, 0.34, 0);
      chassis.castShadow = true;
      chassis.receiveShadow = true;
      bedGroup.add(chassis);

      // Left-side low medical rail (right exit side stays clear for BED_EDGE legs)
      const sideRailTop = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 1.05), aluMat);
      sideRailTop.position.set(-0.59, 0.68, -0.18);
      bedGroup.add(sideRailTop);
      for (const rz of [-0.62, 0.26]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.32, 8), aluMat);
        post.position.set(-0.59, 0.52, rz);
        bedGroup.add(post);
      }

      // Under-bed LED emitter strip (glows dynamically)
      this.ledStripMat = new THREE.MeshBasicMaterial({ color: 0x1C242B });
      const ledStrip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.025, 1.56), this.ledStripMat);
      ledStrip.position.set(0.56, 0.30, 0);
      bedGroup.add(ledStrip);

      // Floor LED wash under the bed for unmistakable visual clarity
      this.ledFloorMat = new THREE.MeshBasicMaterial({
        color: 0xF59E0B, transparent: true, opacity: 0.0, depthWrite: false
      });
      const ledWash = new THREE.Mesh(new THREE.CircleGeometry(0.95, 36), this.ledFloorMat);
      ledWash.rotation.x = -Math.PI / 2;
      ledWash.scale.set(1.0, 1.25, 1.0);
      ledWash.position.set(0.38, 0.008, 0.0);
      bedGroup.add(ledWash);

      // Headboard & footboard (oak infill + aluminum top rail)
      const headBoard = new THREE.Mesh(new THREE.BoxGeometry(1.20, 0.56, 0.05), oakMat);
      headBoard.position.set(0, 0.66, -0.94);
      headBoard.castShadow = true;
      bedGroup.add(headBoard);
      const headRail = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.045, 0.06), aluMat);
      headRail.position.set(0, 0.96, -0.94);
      bedGroup.add(headRail);

      const footBoard = new THREE.Mesh(new THREE.BoxGeometry(1.20, 0.42, 0.05), oakMat);
      footBoard.position.set(0, 0.58, 0.94);
      footBoard.castShadow = true;
      bedGroup.add(footBoard);
      const footRail = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.045, 0.06), aluMat);
      footRail.position.set(0, 0.81, 0.94);
      bedGroup.add(footRail);

      // Mattress
      const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.17, 1.82), sheetMat);
      mattress.position.set(0, 0.465, 0);
      mattress.castShadow = true;
      mattress.receiveShadow = true;
      bedGroup.add(mattress);

      // Crisp folded duvet covering lower 72% of bed
      const duvet = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.065, 1.30), duvetMat);
      duvet.position.set(0, 0.56, 0.22);
      duvet.receiveShadow = true;
      bedGroup.add(duvet);

      // Botanical sage folded foot throw tying room into Atelier Médical palette
      const throwBlanket = new THREE.Mesh(new THREE.BoxGeometry(1.17, 0.032, 0.34), throwMat);
      throwBlanket.position.set(0, 0.585, 0.64);
      throwBlanket.receiveShadow = true;
      bedGroup.add(throwBlanket);

      // Soft pillow at head of bed
      const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.11, 0.36), duvetMat);
      pillow.position.set(0, 0.595, -0.66);
      pillow.rotation.x = 0.07;
      pillow.castShadow = true;
      pillow.receiveShadow = true;
      bedGroup.add(pillow);

      bedGroup.position.set(0, 0, -0.05);
      this.scene.add(bedGroup);
    }

    _buildNightstand() {
      const g = new THREE.Group();
      const oakMat = new THREE.MeshStandardMaterial({ color: 0xC9A882, roughness: 0.6 });
      const darkGap = new THREE.MeshStandardMaterial({ color: 0x6E5B45, roughness: 0.8 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.44), oakMat);
      body.position.set(0, 0.31, 0);
      body.castShadow = true;
      body.receiveShadow = true;
      g.add(body);

      const niche = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.03), darkGap);
      niche.position.set(0, 0.36, 0.215);
      g.add(niche);

      // Small bedside water glass
      const glassMat = new THREE.MeshStandardMaterial({ color: 0xDCEEF7, transparent: true, opacity: 0.65, roughness: 0.15 });
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.10, 12), glassMat);
      glass.position.set(0.08, 0.67, 0.04);
      g.add(glass);

      g.position.set(-0.96, 0, -0.78);
      this.scene.add(g);
    }

    _buildGuardianWallBox() {
      // Mounted cleanly on the right wall at X=2.11, Y=1.45, Z=0.0 facing the bed (-X)
      this.wallBox = new THREE.Group();
      const chassisMat = new THREE.MeshStandardMaterial({ color: 0x1C242B, roughness: 0.36, metalness: 0.35 });
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.34), chassisMat);
      bezel.castShadow = true;
      this.wallBox.add(bezel);

      // Front mini built-in screen (emissive color reflects live clinical state)
      this.boxScreenMat = new THREE.MeshBasicMaterial({ color: 0x26323D });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.16), this.boxScreenMat);
      screen.rotation.y = -Math.PI / 2;
      screen.position.set(-0.032, -0.01, 0.0);
      this.wallBox.add(screen);

      // Subtle top status LED bar on the hardware chassis
      this.boxLedMat = new THREE.MeshBasicMaterial({ color: 0x4ADE80 });
      const ledBar = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.014), this.boxLedMat);
      ledBar.rotation.y = -Math.PI / 2;
      ledBar.position.set(-0.032, 0.095, 0.0);
      this.wallBox.add(ledBar);

      this.wallBox.position.set(2.11, 1.45, 0.0);
      this.scene.add(this.wallBox);
    }

    _buildFallRing() {
      const geo = new THREE.RingGeometry(0.42, 0.50, 36);
      this.fallRingMat = new THREE.MeshBasicMaterial({
        color: 0xDC2626, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false
      });
      this.fallRing = new THREE.Mesh(geo, this.fallRingMat);
      this.fallRing.rotation.x = -Math.PI / 2;
      this.fallRing.position.set(1.2, 0.014, 0.0);
      this.scene.add(this.fallRing);
    }

    _bindControls() {
      const dom = this.renderer.domElement;
      dom.style.cursor = "grab";
      let mode = null, lx = 0, ly = 0;

      const onDown = (e) => {
        mode = (e.button === 2 || e.shiftKey) ? "pan" : "orbit";
        lx = e.clientX; ly = e.clientY;
        dom.style.cursor = "grabbing";
      };
      const onMove = (e) => {
        if (!mode) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        if (mode === "orbit") {
          this.sphGoal.theta -= dx * 0.0075;
          this.sphGoal.phi = Math.max(0.28, Math.min(1.45, this.sphGoal.phi - dy * 0.0065));
        } else {
          this.targetGoal.x = Math.max(-1.0, Math.min(1.8, this.targetGoal.x - dx * 0.004));
          this.targetGoal.z = Math.max(-1.0, Math.min(1.0, this.targetGoal.z - dy * 0.004));
        }
      };
      const onUp = () => { mode = null; dom.style.cursor = "grab"; };

      dom.addEventListener("mousedown", onDown);
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      dom.addEventListener("contextmenu", (e) => e.preventDefault());

      // Touch orbit support
      dom.addEventListener("touchstart", (e) => {
        if (e.touches.length === 1) { mode = "orbit"; lx = e.touches[0].clientX; ly = e.touches[0].clientY; }
      }, { passive: true });
      dom.addEventListener("touchmove", (e) => {
        if (mode === "orbit" && e.touches.length === 1) {
          const dx = e.touches[0].clientX - lx, dy = e.touches[0].clientY - ly;
          lx = e.touches[0].clientX; ly = e.touches[0].clientY;
          this.sphGoal.theta -= dx * 0.008;
          this.sphGoal.phi = Math.max(0.28, Math.min(1.45, this.sphGoal.phi - dy * 0.007));
        }
      }, { passive: true });
      dom.addEventListener("touchend", () => { mode = null; });

      // Smooth wheel zoom
      dom.addEventListener("wheel", (e) => {
        e.preventDefault();
        this.sphGoal.radius = Math.max(2.3, Math.min(7.5, this.sphGoal.radius + e.deltaY * 0.003));
      }, { passive: false });

      // Double-click resets camera smoothly
      dom.addEventListener("dblclick", () => this.setCameraPreset("default"));
    }

    setCameraPreset(name) {
      if (name === "top") {
        this.sphGoal = { theta: -0.08, phi: 0.32, radius: 5.25 };
        this.targetGoal.set(0.30, 0.55, -0.05);
      } else if (name === "box") {
        this.sphGoal = { theta: -1.18, phi: 1.24, radius: 2.85 };
        this.targetGoal.set(1.65, 1.32, 0.0);
      } else {
        this.sphGoal = { theta: -0.64, phi: 1.06, radius: 4.80 };
        this.targetGoal.set(0.30, 0.72, -0.06);
      }
    }

    updateState(patch) {
      Object.assign(this.state, patch);
    }

    resize() {
      const rect = this.container.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      this.camera.aspect = rect.width / rect.height;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(rect.width, rect.height, false);
    }

    _loop() {
      requestAnimationFrame(() => this._loop());
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
      this._lastTime = now;
      this.animPhase += dt * 1.6;

      // Frame-rate-independent exponential damping
      const camK = 1 - Math.exp(-8.0 * dt);
      const poseK = 1 - Math.exp(-9.5 * dt);

      this.sph.theta += (this.sphGoal.theta - this.sph.theta) * camK;
      this.sph.phi += (this.sphGoal.phi - this.sph.phi) * camK;
      this.sph.radius += (this.sphGoal.radius - this.sph.radius) * camK;
      this.target.lerp(this.targetGoal, camK);

      const sinPhi = Math.sin(this.sph.phi);
      this.camera.position.set(
        this.target.x + this.sph.radius * sinPhi * Math.sin(this.sph.theta),
        this.target.y + this.sph.radius * Math.cos(this.sph.phi),
        this.target.z + this.sph.radius * sinPhi * Math.cos(this.sph.theta)
      );
      this.camera.lookAt(this.target);

      // BH1750 real-time ambient daylight <-> hospital night lighting
      const dayFactor = Math.max(0.0, Math.min(1.0, (this.state.lux - 1.5) / 30.0));
      this.hemiLight.intensity = 0.28 + dayFactor * 0.65;
      this.sunLight.intensity = 0.18 + dayFactor * 0.95;
      this.sconceLight.intensity = 0.24 * (1 - dayFactor * 0.7);
      const bgDay = new THREE.Color(0xE4DFD5);
      const bgNight = new THREE.Color(0x1D232B);
      this.scene.background.copy(bgNight).lerp(bgDay, dayFactor);
      this.winGlassMat.color.setHex(dayFactor > 0.25 ? 0xEAF3F8 : 0x263242);

      // Under-bed LED strip & real PointLight
      const led = this.state.ledState;
      if (led === "OFF") {
        this.bedLedLight.intensity = 0;
        this.ledStripMat.color.setHex(0x2B343D);
        this.ledFloorMat.opacity = 0;
      } else {
        const cfg = {
          SOFT_AMBER:   { hex: 0xF59E0B, light: 2.1, op: 0.34 },
          SOFT_WHITE:   { hex: 0xFFF7E6, light: 1.6, op: 0.24 },
          ALERT_RED:    { hex: 0xEF4444, light: 2.8, op: 0.42 },
          VISUAL_PULSE: { hex: 0xA855F7, light: 2.4 + Math.sin(this.animPhase * 6) * 0.9, op: 0.30 + Math.abs(Math.sin(this.animPhase * 6)) * 0.22 },
        }[led] || { hex: 0xF59E0B, light: 1.8, op: 0.3 };
        this.bedLedLight.color.setHex(cfg.hex);
        this.bedLedLight.intensity = cfg.light * (1.25 - dayFactor * 0.45);
        this.ledStripMat.color.setHex(cfg.hex);
        this.ledFloorMat.color.setHex(cfg.hex);
        this.ledFloorMat.opacity = cfg.op;
      }

      // Wall-mounted Guardian 60 GHz Box: live screen glow + status LED + 3D IMU tilt
      const tiltRad = (this.state.imuTiltDeg * Math.PI) / 180;
      this.wallBox.rotation.x += (tiltRad - this.wallBox.rotation.x) * poseK;
      const isTilted = Math.abs(this.state.imuTiltDeg) >= 5.0;
      const scrCol = isTilted ? 0xA855F7
        : (this.state.screenMode === "DEAF_ALERT" ? 0xC084FC
        : (this.state.screenMode === "FALL_TRIAGE" ? 0xEF4444
        : (this.state.screenMode === "PATIENT_MESSAGE" ? 0xF59E0B
        : (this.state.screenMode === "CARE_PAUSED" ? 0x34D399 : 0x26323D))));
      const ledBarCol = isTilted ? 0xC084FC
        : (this.state.screenMode === "DEAF_ALERT" ? 0xC084FC
        : (this.state.screenMode === "FALL_TRIAGE" ? 0xF87171
        : (this.state.screenMode === "PATIENT_MESSAGE" ? 0xFBBF24 : 0x4ADE80)));
      this.boxScreenMat.color.setHex(scrCol);
      this.boxLedMat.color.setHex(ledBarCol);

      // Patient 3D mannequin
      const st = this.state.posture !== "EMPTY" ? this.state.posture : "LYING";
      const pose = buildPose3D(st, this.state.cx, this.state.cy, this.state.zTop, this.state.bedZone, this.animPhase);
      const headCols = {
        LYING: 0x2D6A5B, SITTING_IN_BED: 0x2D6A5B, BED_EDGE: 0xC96A14, STANDING: 0x46515C, FALL: 0xDC2626
      };
      this.patient.setHeadColor(headCols[st] || 0x2D6A5B);
      this.patient.update(pose, poseK);

      // Pulsing floor alert ring during FALL
      if (st === "FALL") {
        const pel = this.patient.current.pelvis;
        this.fallRing.position.set(pel[0], 0.015, pel[2]);
        const sc = 1.0 + Math.sin(this.animPhase * 5.5) * 0.12;
        this.fallRing.scale.set(sc, sc, 1);
        this.fallRingMat.opacity = 0.78;
      } else {
        this.fallRingMat.opacity = 0.0;
      }

      // Caregiver 3D mannequin (purple) when >= 2 radar targets, standing cleanly clear of bed
      if (this.state.caregiver) {
        this.caregiver.setVisible(true);
        const cgPose = buildPose3D("STANDING", 1.48, 2.12, 1.72, this.state.bedZone, this.animPhase + 1.1);
        this.caregiver.update(cgPose, poseK);
      } else {
        this.caregiver.setVisible(false);
      }

      this.renderer.render(this.scene, this.camera);
    }
  }

  window.HospitalRoom3D = HospitalRoom3D;
})();
