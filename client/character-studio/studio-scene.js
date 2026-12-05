/**
 * Epoch City 角色建模台 — 纯角色三维舞台引擎 (`client/character-studio/studio-scene.js`).
 *
 * 直接调用真实模块化模型 `characterAssembler.js` 与 `weaponRig.js`，
 * 提供三点棚拍照明、单人精修/全员队列切换、平滑视角预设、隐形双骨臂 IK 线可视化与净空包络参考。
 */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SIM_CONFIG } from '../../shared/spec.js';
import { createCharacterModel } from '../models/characterAssembler.js';
import { CHARACTER_DIMENSIONS } from '../models/weaponRig.js';

const STAGE_BACKGROUND_HEX = 0xe7ece7;
const FLOOR_SHADOW_OPACITY = 0.16;
const LINEUP_SPACING_METERS = 1.65;
const CAMERA_TRANSITION_MS = 320;
const CLICK_DRAG_THRESHOLD_PX = 5;
const TURNTABLE_RAD_PER_SEC = 0.55;
const CLEARANCE_SAFE_MIN_RAD = 0.42;

const CAMERA_PRESETS_SINGLE = {
  reset: { position: [1.55, 1.52, 2.75], target: [0, 0.96, 0] },
  front: { position: [0, 1.15, 2.85], target: [0, 0.96, 0] },
  side: { position: [2.85, 1.15, 0.12], target: [0, 0.96, 0] },
  back: { position: [0, 1.2, -2.85], target: [0, 0.96, 0] },
  head: { position: [0.35, 1.52, 1.18], target: [0, 1.44, 0] },
  weapon: { position: [1.32, 1.14, 1.38], target: [0.22, 0.96, 0.16] },
};

const CAMERA_PRESETS_LINEUP = {
  reset: { position: [0, 2.35, 7.2], target: [0, 0.92, 0] },
  front: { position: [0, 1.55, 6.8], target: [0, 0.92, 0] },
  side: { position: [6.4, 1.85, 2.2], target: [0, 0.92, 0] },
  back: { position: [0, 1.75, -6.8], target: [0, 0.92, 0] },
  head: { position: [0.35, 1.52, 1.18], target: [0, 1.44, 0] },
  weapon: { position: [1.32, 1.14, 1.38], target: [0.22, 0.96, 0.16] },
};

/**
 * 释放 Three.js 对象子树占用的几何与材质显存资源。
 */
function disposeObjectTree(rootObject) {
  rootObject.traverse((node) => {
    const hasGeometry = Boolean(node.geometry);
    if (hasGeometry) {
      node.geometry.dispose();
    }

    const materialRef = node.material;
    const isMaterialArray = Array.isArray(materialRef);
    if (isMaterialArray) {
      for (const singleMat of materialRef) {
        singleMat.dispose();
      }
      return;
    }

    const hasSingleMaterial = Boolean(materialRef);
    if (hasSingleMaterial) {
      materialRef.dispose();
    }
  });
}

/**
 * 构建可实时跟随隐形双骨臂 IK 坐标的辅助骨架可视化组（默认隐藏）。
 */
function createVirtualArmHelper() {
  const group = new THREE.Group();
  group.name = 'studio_virtual_arm_helper';
  group.visible = false;

  const rightLineMat = new THREE.LineBasicMaterial({ color: 0x17634f });
  const leftLineMat = new THREE.LineBasicMaterial({ color: 0xb45309 });
  const jointGeo = new THREE.SphereGeometry(0.026, 12, 10);
  const rightJointMat = new THREE.MeshBasicMaterial({ color: 0x17634f });
  const leftJointMat = new THREE.MeshBasicMaterial({ color: 0xb45309 });

  const initialRightPositions = new Float32Array(9);
  const initialLeftPositions = new Float32Array(9);

  const rightLineGeo = new THREE.BufferGeometry();
  rightLineGeo.setAttribute('position', new THREE.BufferAttribute(initialRightPositions, 3));
  const leftLineGeo = new THREE.BufferGeometry();
  leftLineGeo.setAttribute('position', new THREE.BufferAttribute(initialLeftPositions, 3));

  const rightLine = new THREE.Line(rightLineGeo, rightLineMat);
  const leftLine = new THREE.Line(leftLineGeo, leftLineMat);
  group.add(rightLine, leftLine);

  const rightJoints = [
    new THREE.Mesh(jointGeo, rightJointMat),
    new THREE.Mesh(jointGeo, rightJointMat),
    new THREE.Mesh(jointGeo, rightJointMat),
  ];
  const leftJoints = [
    new THREE.Mesh(jointGeo, leftJointMat),
    new THREE.Mesh(jointGeo, leftJointMat),
    new THREE.Mesh(jointGeo, leftJointMat),
  ];

  for (const jointMesh of rightJoints) {
    group.add(jointMesh);
  }
  for (const jointMesh of leftJoints) {
    group.add(jointMesh);
  }

  function syncFromKinematics(kinematics, bodyPivot) {
    const hasInputs = Boolean(kinematics) && Boolean(bodyPivot);
    if (!hasInputs) {
      return;
    }

    group.position.copy(bodyPivot.position);
    group.rotation.copy(bodyPivot.rotation);

    const rightPoints = [kinematics.rightShoulder, kinematics.rightElbow, kinematics.rightWrist];
    const leftPoints = [kinematics.leftShoulder, kinematics.leftElbow, kinematics.leftWrist];

    const rightAttr = rightLineGeo.getAttribute('position');
    const leftAttr = leftLineGeo.getAttribute('position');

    for (let idx = 0; idx < 3; idx++) {
      const rp = rightPoints[idx];
      rightAttr.setXYZ(idx, rp.x, rp.y, rp.z);
      rightJoints[idx].position.copy(rp);

      const lp = leftPoints[idx];
      leftAttr.setXYZ(idx, lp.x, lp.y, lp.z);
      leftJoints[idx].position.copy(lp);
    }

    rightAttr.needsUpdate = true;
    leftAttr.needsUpdate = true;
  }

  return { group, syncFromKinematics };
}

/**
 * 构建单个圆形水平参考线。
 */
function createCircleLoop(radius, colorHex, yPos, segments = 64) {
  const points = [];
  const stepAngle = (Math.PI * 2) / segments;
  for (let idx = 0; idx < segments; idx++) {
    const angle = idx * stepAngle;
    const px = Math.cos(angle) * radius;
    const pz = Math.sin(angle) * radius;
    points.push(new THREE.Vector3(px, yPos, pz));
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineBasicMaterial({ color: colorHex });
  return new THREE.LineLoop(geometry, material);
}

/**
 * 构建单人/队列通用地台参考线与防穿模净空包络参考组。
 */
function createReferenceGuides() {
  const pedestalGroup = new THREE.Group();
  pedestalGroup.name = 'studio_pedestal_guide';

  const gridHelper = new THREE.GridHelper(10, 20, 0x9aa6a0, 0xcbd3cd);
  gridHelper.position.y = 0.002;
  pedestalGroup.add(gridHelper);

  const standOuterLoop = createCircleLoop(0.85, 0x718078, 0.006, 64);
  pedestalGroup.add(standOuterLoop);

  const envelopeGroup = new THREE.Group();
  envelopeGroup.name = 'studio_clearance_envelope';

  const coneSafeRing = createCircleLoop(CLEARANCE_SAFE_MIN_RAD, 0x8a5800, 0.012, 56);
  const collisionRing = createCircleLoop(SIM_CONFIG.AGENT_COLLISION_RADIUS, 0x17634f, 0.014, 64);
  const waistRingHeight = CHARACTER_DIMENSIONS.SHOULDER_Y - 0.14;
  const waistSafeRing = createCircleLoop(CLEARANCE_SAFE_MIN_RAD, 0x8a5800, waistRingHeight, 56);
  envelopeGroup.add(coneSafeRing, collisionRing, waistSafeRing);

  return { pedestalGroup, envelopeGroup };
}

/**
 * 角色三维舞台控制器。
 */
export class CharacterStudioStage {
  constructor(canvasElement, options = {}) {
    this.canvas = canvasElement;
    this.onFrameReport = typeof options.onFrameReport === 'function' ? options.onFrameReport : null;
    this.onPickArchetype = typeof options.onPickArchetype === 'function' ? options.onPickArchetype : null;

    this.stageMode = 'single';
    this.activeArchetypeId = null;
    this.activeState = 'idle';
    this.expressionOverride = 'auto';
    this.isPlaying = true;
    this.playbackSpeed = 1.0;
    this.manualPhase = 0;
    this.isManualScrubbing = false;

    this.showVirtualArms = false;
    this.showEnvelope = true;
    this.showPedestal = true;
    this.autoRotateTurntable = false;

    this.rigEntries = new Map();
    this.characterLayer = new THREE.Group();
    this.characterLayer.name = 'studio_character_layer';

    this.pointerDownPos = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster();
    this.pointerNdc = new THREE.Vector2();
    this.cameraTween = null;

    this.lastFrameTime = 0;
    this.animationFrameId = null;
    this.lastHudSyncTime = 0;

    this._initRendererAndScene();
    this._initLighting();
    this._initControlsAndEvents();
    this._startLoop();
  }

  _initRendererAndScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(STAGE_BACKGROUND_HEX);
    this.scene.fog = new THREE.Fog(STAGE_BACKGROUND_HEX, 12, 26);

    const initialWidth = Math.max(1, this.canvas.clientWidth);
    const initialHeight = Math.max(1, this.canvas.clientHeight);
    const initialAspect = initialWidth / initialHeight;

    this.camera = new THREE.PerspectiveCamera(36, initialAspect, 0.05, 60);
    const defaultPreset = CAMERA_PRESETS_SINGLE.reset;
    this.camera.position.set(...defaultPreset.position);

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    const maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(maxPixelRatio);
    this.renderer.setSize(initialWidth, initialHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    // 仅承载脚底阴影的透明平面
    const shadowPlaneGeo = new THREE.PlaneGeometry(24, 24);
    const shadowPlaneMat = new THREE.ShadowMaterial({ opacity: FLOOR_SHADOW_OPACITY });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI * 0.5;
    shadowPlane.receiveShadow = true;
    shadowPlane.name = 'studio_shadow_floor';
    this.scene.add(shadowPlane);

    const guides = createReferenceGuides();
    this.pedestalGroup = guides.pedestalGroup;
    this.envelopeGroup = guides.envelopeGroup;
    this.scene.add(this.pedestalGroup, this.envelopeGroup);

    this.armHelper = createVirtualArmHelper();
    this.scene.add(this.armHelper.group);

    this.scene.add(this.characterLayer);
  }

  _initLighting() {
    const hemiLight = new THREE.HemisphereLight(0xf8faf8, 0x9aa6a0, 1.05);
    hemiLight.position.set(0, 8, 0);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 1.55);
    keyLight.position.set(4.5, 7.5, 5.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 20;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0004;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd9e8f5, 0.72);
    rimLight.position.set(-4.2, 4.4, -5.0);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xeef5f0, 0.42);
    fillLight.position.set(-4.0, 2.2, 3.2);
    this.scene.add(fillLight);
  }

  _initControlsAndEvents() {
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.75;
    this.controls.maxDistance = 14.0;
    this.controls.maxPolarAngle = Math.PI * 0.495;
    const defaultTarget = CAMERA_PRESETS_SINGLE.reset.target;
    this.controls.target.set(...defaultTarget);
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.cameraTween = null;
    });

    this._onPointerDown = (event) => {
      this.pointerDownPos.x = event.clientX;
      this.pointerDownPos.y = event.clientY;
    };

    this._onPointerUp = (event) => {
      const isLineupMode = this.stageMode === 'lineup';
      const hasPickCallback = Boolean(this.onPickArchetype);
      if (!isLineupMode || !hasPickCallback) {
        return;
      }

      const deltaX = event.clientX - this.pointerDownPos.x;
      const deltaY = event.clientY - this.pointerDownPos.y;
      const pointerMoveDist = Math.hypot(deltaX, deltaY);
      const isClickAction = pointerMoveDist <= CLICK_DRAG_THRESHOLD_PX;
      if (!isClickAction) {
        return;
      }

      const canvasRect = this.canvas.getBoundingClientRect();
      const localPointerX = event.clientX - canvasRect.left;
      const localPointerY = event.clientY - canvasRect.top;
      const ratioX = localPointerX / canvasRect.width;
      const ratioY = localPointerY / canvasRect.height;
      const normalizedX = ratioX * 2 - 1;
      const normalizedY = -(ratioY * 2 - 1);
      this.pointerNdc.set(normalizedX, normalizedY);
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);

      const hitList = this.raycaster.intersectObjects(this.characterLayer.children, true);
      const hasHit = hitList.length > 0;
      if (!hasHit) {
        return;
      }

      let cursorObj = hitList[0].object;
      while (cursorObj && !cursorObj.userData.archetypeId) {
        cursorObj = cursorObj.parent;
      }
      const pickedId = cursorObj?.userData?.archetypeId;
      if (pickedId) {
        this.onPickArchetype(pickedId);
      }
    };

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointerup', this._onPointerUp);

    this.resizeObserver = new ResizeObserver(() => {
      this.handleResize();
    });
    this.resizeObserver.observe(this.canvas.parentElement || this.canvas);
  }

  handleResize() {
    const container = this.canvas.parentElement || this.canvas;
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const nextAspect = width / height;

    this.camera.aspect = nextAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  /**
   * 全量构建或重建舞台中的角色模型（单人仅渲染聚焦角色，队列渲染全部 5 位原型）。
   */
  syncCharacters(archetypeList, activeId, factionColorHex) {
    const preservedYawById = new Map();
    for (const [id, entry] of this.rigEntries.entries()) {
      preservedYawById.set(id, entry.rig.root.rotation.y);
      this.characterLayer.remove(entry.rig.root);
      disposeObjectTree(entry.rig.root);
    }
    this.rigEntries.clear();

    this.activeArchetypeId = activeId;

    const isSingleMode = this.stageMode === 'single';
    const visibleList = isSingleMode
      ? archetypeList.filter((item) => item.id === activeId)
      : archetypeList;

    const totalVisible = visibleList.length;
    const halfSpanIndex = (totalVisible - 1) * 0.5;

    for (let idx = 0; idx < totalVisible; idx++) {
      const arch = visibleList[idx];
      const rig = createCharacterModel(arch, factionColorHex);
      const relativeSlotIndex = idx - halfSpanIndex;
      const lineupOffsetX = relativeSlotIndex * LINEUP_SPACING_METERS;
      const slotOffsetX = isSingleMode ? 0 : lineupOffsetX;
      rig.root.position.set(slotOffsetX, 0, 0);

      const previousYaw = preservedYawById.get(arch.id);
      const hasPreviousYaw = typeof previousYaw === 'number';
      if (hasPreviousYaw) {
        rig.root.rotation.y = previousYaw;
      }

      this._applyMotionConfigToRig(rig);
      this.characterLayer.add(rig.root);
      this.rigEntries.set(arch.id, { rig, slotOffsetX });
    }

    this._syncHelperVisibility();
  }

  /**
   * 仅就地重建单个角色模型（如实时试装换头饰/眼型/配色时保持其他角色与镜头零变动）。
   */
  replaceCharacter(archetypeConfig, factionColorHex) {
    const existingEntry = this.rigEntries.get(archetypeConfig.id);
    const hasExisting = Boolean(existingEntry);
    if (!hasExisting) {
      return;
    }

    const savedYaw = existingEntry.rig.root.rotation.y;
    const savedOffsetX = existingEntry.slotOffsetX;

    this.characterLayer.remove(existingEntry.rig.root);
    disposeObjectTree(existingEntry.rig.root);

    const nextRig = createCharacterModel(archetypeConfig, factionColorHex);
    nextRig.root.position.set(savedOffsetX, 0, 0);
    nextRig.root.rotation.y = savedYaw;
    this._applyMotionConfigToRig(nextRig);

    this.characterLayer.add(nextRig.root);
    this.rigEntries.set(archetypeConfig.id, { rig: nextRig, slotOffsetX: savedOffsetX });
    this._syncHelperVisibility();
  }

  _applyMotionConfigToRig(rig) {
    const isAutoExpression = this.expressionOverride === 'auto';
    const stateOptions = isAutoExpression
      ? { phase: this.manualPhase }
      : { phase: this.manualPhase, expression: this.expressionOverride };
    rig.setState(this.activeState, stateOptions);
    rig.update(0, this.manualPhase);
  }

  setStageMode(nextMode, archetypeList, activeId, factionColorHex) {
    const normalizedMode = nextMode === 'lineup' ? 'lineup' : 'single';
    this.stageMode = normalizedMode;
    this.syncCharacters(archetypeList, activeId, factionColorHex);
    this.applyCameraPreset('reset');
  }

  setCombatState(nextState) {
    this.activeState = nextState;
    this.manualPhase = 0;
    for (const entry of this.rigEntries.values()) {
      this._applyMotionConfigToRig(entry.rig);
    }
  }

  setExpressionOverride(nextExpression) {
    this.expressionOverride = nextExpression;
    for (const entry of this.rigEntries.values()) {
      this._applyMotionConfigToRig(entry.rig);
    }
  }

  setFactionColor(colorHex) {
    for (const entry of this.rigEntries.values()) {
      entry.rig.setFactionColor(colorHex);
    }
  }

  setPlaybackPlaying(playing) {
    this.isPlaying = Boolean(playing);
  }

  setPlaybackSpeed(speed) {
    this.playbackSpeed = speed;
  }

  setManualPhase(normalizedPhase) {
    this.manualPhase = THREE.MathUtils.clamp(normalizedPhase, 0, 1);
    for (const entry of this.rigEntries.values()) {
      entry.rig.update(0, this.manualPhase);
    }
  }

  setHelperFlags(flags) {
    const hasArmsFlag = typeof flags.showVirtualArms === 'boolean';
    if (hasArmsFlag) {
      this.showVirtualArms = flags.showVirtualArms;
    }

    const hasEnvelopeFlag = typeof flags.showEnvelope === 'boolean';
    if (hasEnvelopeFlag) {
      this.showEnvelope = flags.showEnvelope;
    }

    const hasPedestalFlag = typeof flags.showPedestal === 'boolean';
    if (hasPedestalFlag) {
      this.showPedestal = flags.showPedestal;
    }

    const hasRotateFlag = typeof flags.autoRotateTurntable === 'boolean';
    if (hasRotateFlag) {
      this.autoRotateTurntable = flags.autoRotateTurntable;
    }

    this._syncHelperVisibility();
  }

  _syncHelperVisibility() {
    const activeEntry = this.rigEntries.get(this.activeArchetypeId);
    const hasActiveRig = Boolean(activeEntry);
    const offsetX = hasActiveRig ? activeEntry.slotOffsetX : 0;

    this.pedestalGroup.visible = this.showPedestal;
    this.envelopeGroup.visible = this.showEnvelope && hasActiveRig;
    this.envelopeGroup.position.x = offsetX;

    this.armHelper.group.visible = this.showVirtualArms && hasActiveRig;
    if (hasActiveRig) {
      const activeKin = activeEntry.rig.getLastKinematics();
      this.armHelper.syncFromKinematics(activeKin, activeEntry.rig.bodyPivot);
      this.armHelper.group.position.x += offsetX;
    }
  }

  applyCameraPreset(presetKey) {
    const isLineup = this.stageMode === 'lineup';
    const presetTable = isLineup ? CAMERA_PRESETS_LINEUP : CAMERA_PRESETS_SINGLE;
    const preset = presetTable[presetKey] || presetTable.reset;

    const activeEntry = this.rigEntries.get(this.activeArchetypeId);
    const isCloseUpPreset = presetKey === 'head' || presetKey === 'weapon';
    const focusOffsetX = isLineup && isCloseUpPreset && activeEntry ? activeEntry.slotOffsetX : 0;

    const targetPosX = preset.position[0] + focusOffsetX;
    const targetLookAtX = preset.target[0] + focusOffsetX;

    const targetPos = new THREE.Vector3(
      targetPosX,
      preset.position[1],
      preset.position[2],
    );
    const targetLookAt = new THREE.Vector3(
      targetLookAtX,
      preset.target[1],
      preset.target[2],
    );

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      this.cameraTween = null;
      this.camera.position.copy(targetPos);
      this.controls.target.copy(targetLookAt);
      this.controls.update();
      return;
    }

    this.cameraTween = {
      startTime: performance.now(),
      durationMs: CAMERA_TRANSITION_MS,
      fromPos: this.camera.position.clone(),
      toPos: targetPos,
      fromTarget: this.controls.target.clone(),
      toTarget: targetLookAt,
    };
  }

  focusCharacterInLineup(archetypeId) {
    this.activeArchetypeId = archetypeId;
    this._syncHelperVisibility();

    const isLineup = this.stageMode === 'lineup';
    const activeEntry = this.rigEntries.get(archetypeId);
    if (!isLineup || !activeEntry) {
      return;
    }

    const focusOffsetX = activeEntry.slotOffsetX;
    const lineupFocusCamX = focusOffsetX + 0.9;
    const nextPos = new THREE.Vector3(lineupFocusCamX, 1.55, 3.6);
    const nextTarget = new THREE.Vector3(focusOffsetX, 0.96, 0);

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) {
      this.cameraTween = null;
      this.camera.position.copy(nextPos);
      this.controls.target.copy(nextTarget);
      this.controls.update();
      return;
    }

    this.cameraTween = {
      startTime: performance.now(),
      durationMs: CAMERA_TRANSITION_MS,
      fromPos: this.camera.position.clone(),
      toPos: nextPos,
      fromTarget: this.controls.target.clone(),
      toTarget: nextTarget,
    };
  }

  _stepCameraTween(nowMs) {
    if (!this.cameraTween) {
      return;
    }

    const elapsedMs = nowMs - this.cameraTween.startTime;
    const rawProgress = elapsedMs / this.cameraTween.durationMs;
    const clampedProgress = THREE.MathUtils.clamp(rawProgress, 0, 1);
    const invProgress = 1 - clampedProgress;
    const invProgressCubed = invProgress * invProgress * invProgress;
    const easedProgress = 1 - invProgressCubed;

    this.camera.position.lerpVectors(this.cameraTween.fromPos, this.cameraTween.toPos, easedProgress);
    this.controls.target.lerpVectors(this.cameraTween.fromTarget, this.cameraTween.toTarget, easedProgress);

    const isFinished = clampedProgress >= 1;
    if (isFinished) {
      this.cameraTween = null;
    }
  }

  _startLoop() {
    this.lastFrameTime = performance.now();

    const tick = (nowMs) => {
      this.animationFrameId = window.requestAnimationFrame(tick);

      const rawDeltaSec = (nowMs - this.lastFrameTime) * 0.001;
      const deltaSec = Math.min(rawDeltaSec, 0.05);
      this.lastFrameTime = nowMs;

      this._stepCameraTween(nowMs);

      const scaledDelta = this.isPlaying ? deltaSec * this.playbackSpeed : 0;
      const shouldRotate = this.autoRotateTurntable;
      const yawStep = shouldRotate ? deltaSec * TURNTABLE_RAD_PER_SEC : 0;

      for (const entry of this.rigEntries.values()) {
        if (shouldRotate) {
          entry.rig.root.rotation.y += yawStep;
        }
        if (this.isPlaying) {
          entry.rig.update(scaledDelta);
        } else {
          entry.rig.update(0, this.manualPhase);
        }
      }

      const activeEntry = this.rigEntries.get(this.activeArchetypeId);
      if (activeEntry) {
        const activeRig = activeEntry.rig;
        if (this.showVirtualArms) {
          const activeKin = activeRig.getLastKinematics();
          this.armHelper.syncFromKinematics(activeKin, activeRig.bodyPivot);
          this.armHelper.group.position.x += activeEntry.slotOffsetX;
        }

        const rawPhaseFraction = activeRig.statePhase % 1;
        const normalizedPhase = rawPhaseFraction < 0 ? rawPhaseFraction + 1 : rawPhaseFraction;
        if (this.isPlaying) {
          this.manualPhase = normalizedPhase;
        }

        const elapsedSinceHudSync = nowMs - this.lastHudSyncTime;
        const shouldEmitReport = Boolean(this.onFrameReport) && elapsedSinceHudSync >= 60;
        if (shouldEmitReport) {
          this.lastHudSyncTime = nowMs;
          const clearanceReport = activeRig.getClearanceReport();
          this.onFrameReport({
            phase: this.manualPhase,
            clearance: clearanceReport,
            stageMode: this.stageMode,
          });
        }
      }

      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };

    this.animationFrameId = window.requestAnimationFrame(tick);
  }

  dispose() {
    if (this.animationFrameId !== null) {
      window.cancelAnimationFrame(this.animationFrameId);
    }
    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    this.canvas.removeEventListener('pointerup', this._onPointerUp);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    for (const entry of this.rigEntries.values()) {
      disposeObjectTree(entry.rig.root);
    }
    this.renderer.dispose();
  }
}
