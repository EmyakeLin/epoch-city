/**
 * Epoch City 角色建模台 — 控制台交互与完整组件实例化 (`client/character-studio/studio-ui.js`).
 *
 * 直接绑定真实项目数据 `AGENT_ARCHETYPES`、`FACTION_PRESETS` 与 `COMBAT_ANIM_STATES`，
 * 管理角色切换、姿态/表情/单帧相位调试、造型实时试装、净空监测读数与配置参数导出。
 */

import { AGENT_ARCHETYPES, FACTION_PRESETS } from '../../shared/spec.js';
import { COMBAT_ANIM_STATES } from '../models/weaponRig.js';
import { createStudioIcon } from './studio-icons.js';
import { CharacterStudioStage } from './studio-scene.js';

const WEAPON_LABELS = {
  katana: '精密太刀',
  sniper_rifle: '电磁狙击步枪',
  halberd: '重型战戟',
  assault_rifle: '突击步枪',
  twin_daggers: '双刃匕首',
};

const COMBAT_STATE_LABELS = {
  idle: '待机',
  move: '移动',
  prepared: '战备',
  guard: '守御',
  clash_windup: '蓄力',
  clash_strike: '挥击',
  clash_parry: '招架',
  hit_recoil: '受击',
  retreat: '撤退',
};

const STAGE_MODE_OPTIONS = [
  { key: 'single', label: '单人检视' },
  { key: 'lineup', label: '全员队列' },
];

const CAMERA_PRESET_OPTIONS = [
  { key: 'front', label: '正面' },
  { key: 'side', label: '侧面' },
  { key: 'back', label: '背面' },
  { key: 'head', label: '头部' },
  { key: 'weapon', label: '武器' },
  { key: 'reset', label: '重置', iconKey: 'reset' },
];

const EXPRESSION_OPTIONS = [
  { key: 'auto', label: '跟随姿态' },
  { key: 'idle', label: '常态' },
  { key: 'battle', label: '战斗' },
  { key: 'prepared', label: '战备' },
  { key: 'shocked', label: '眩晕' },
];

const PLAYBACK_SPEED_OPTIONS = [
  { value: 0.25, label: '0.25×' },
  { value: 0.5, label: '0.5×' },
  { value: 1.0, label: '1×' },
];

const EYE_STYLE_OPTIONS = [
  { key: 'round', label: '圆圆眼' },
  { key: 'dot', label: '豆豆眼' },
];

const HAT_TYPE_OPTIONS = [
  { key: 'none', label: '无头饰' },
  { key: 'tophat', label: '礼帽' },
  { key: 'beret', label: '贝雷帽' },
  { key: 'cap', label: '鸭舌帽' },
  { key: 'goggles', label: '狙击目镜' },
];

const ACCESSORY_TYPE_OPTIONS = [
  { key: 'scarf_katana', label: '围巾与刀鞘' },
  { key: 'cloak_cape', label: '长斗篷' },
  { key: 'shoulder_mantle', label: '重甲护肩' },
  { key: 'ammo_strap', label: '斜挎弹药带' },
  { key: 'hood_ribbon', label: '高领光带' },
  { key: 'none', label: '无配件' },
];

const HELPER_TOGGLE_OPTIONS = [
  {
    key: 'showVirtualArms',
    label: '隐形双骨臂参考线',
    description: '显示肩、肘、腕数学骨架以校对挥舞弧度',
    defaultChecked: false,
  },
  {
    key: 'showEnvelope',
    label: '防穿模净空参考圈',
    description: '标出 0.42m 锥身安全界与 0.65m 碰撞外圈',
    defaultChecked: true,
  },
  {
    key: 'showPedestal',
    label: '地面参考网格',
    description: '辅助判断身高比例、中心轴线与落地贴合',
    defaultChecked: true,
  },
  {
    key: 'autoRotateTurntable',
    label: '慢速转台展示',
    description: '匀速旋转角色以连续检视 360 度剪影',
    defaultChecked: false,
  },
];

const COPY_FEEDBACK_RESET_MS = 2200;

/* ==========================================================================
   颜色格式转换与原型深拷贝工具
   ========================================================================== */

function hexNumberToCss(hexNum) {
  const safeNum = Number.isFinite(hexNum) ? hexNum : 0x1e293b;
  const paddedHex = safeNum.toString(16).padStart(6, '0');
  const cssColor = `#${paddedHex}`;
  return cssColor;
}

function cssColorToHexNumber(cssColor) {
  const cleanedHex = String(cssColor || '').replace(/^#/, '');
  const parsedValue = Number.parseInt(cleanedHex, 16);
  const validHexNumber = Number.isFinite(parsedValue) ? parsedValue : 0x1e293b;
  return validHexNumber;
}

function hexNumberToCodeLiteral(hexNum) {
  const paddedHex = hexNum.toString(16).padStart(6, '0');
  const codeLiteral = `0x${paddedHex}`;
  return codeLiteral;
}

function cloneArchetypeProfile(sourceArchetype) {
  return {
    ...sourceArchetype,
    outfit: { ...sourceArchetype.outfit },
  };
}

/* ==========================================================================
   完整组件实例化工厂（基于文档 <template>）
   ========================================================================== */

const choiceButtonTemplate = document.getElementById('choice-button-template');
const archetypeItemTemplate = document.getElementById('archetype-item-template');
const toggleRowTemplate = document.getElementById('toggle-row-template');

function mountButtonIcon(iconContainer, iconKey) {
  iconContainer.replaceChildren();
  const hasIcon = Boolean(iconKey);
  iconContainer.hidden = !hasIcon;
  if (hasIcon) {
    const iconSvg = createStudioIcon(iconKey);
    iconContainer.appendChild(iconSvg);
  }
}

function createChoiceButton({ label, iconKey = null, isToggle = true, isPressed = false, onClick }) {
  const fragment = choiceButtonTemplate.content.cloneNode(true);
  const buttonEl = fragment.querySelector('button');
  const iconEl = buttonEl.querySelector('[data-part="icon"]');
  const labelEl = buttonEl.querySelector('[data-part="label"]');

  labelEl.textContent = label;
  mountButtonIcon(iconEl, iconKey);
  if (isToggle) {
    buttonEl.setAttribute('aria-pressed', String(Boolean(isPressed)));
  }
  buttonEl.addEventListener('click', onClick);

  function setPressed(nextPressed) {
    if (isToggle) {
      buttonEl.setAttribute('aria-pressed', String(Boolean(nextPressed)));
    }
  }

  return { element: buttonEl, setPressed };
}

function createArchetypeItem({ archetype, weaponLabel, isSelected, onSelect }) {
  const fragment = archetypeItemTemplate.content.cloneNode(true);
  const itemButton = fragment.querySelector('button');
  const primarySwatch = itemButton.querySelector('[data-part="primarySwatch"]');
  const accentSwatch = itemButton.querySelector('[data-part="accentSwatch"]');
  const nameEl = itemButton.querySelector('[data-part="name"]');
  const detailEl = itemButton.querySelector('[data-part="detail"]');

  nameEl.textContent = archetype.name;
  const detailText = `${archetype.title} · ${weaponLabel}`;
  detailEl.textContent = detailText;
  itemButton.setAttribute('aria-selected', String(Boolean(isSelected)));
  itemButton.addEventListener('click', onSelect);

  function updateColors(coneColorHex, trimColorHex) {
    primarySwatch.style.backgroundColor = hexNumberToCss(coneColorHex);
    accentSwatch.style.backgroundColor = hexNumberToCss(trimColorHex);
  }

  function setSelected(nextSelected) {
    itemButton.setAttribute('aria-selected', String(Boolean(nextSelected)));
  }

  updateColors(archetype.outfit.coneColor, archetype.outfit.trimColor);
  return { element: itemButton, setSelected, updateColors };
}

function createToggleRow({ label, description, checked, onChange }) {
  const fragment = toggleRowTemplate.content.cloneNode(true);
  const rowEl = fragment.querySelector('label');
  const labelEl = rowEl.querySelector('[data-part="label"]');
  const descEl = rowEl.querySelector('[data-part="description"]');
  const inputEl = rowEl.querySelector('[data-part="input"]');

  labelEl.textContent = label;
  descEl.textContent = description;
  inputEl.checked = Boolean(checked);
  inputEl.addEventListener('change', () => {
    onChange(inputEl.checked);
  });

  return { element: rowEl, inputElement: inputEl };
}

/* ==========================================================================
   工作台应用状态与主控制器
   ========================================================================== */

function bootstrapCharacterStudio() {
  const canvasEl = document.getElementById('character-stage-canvas');
  const fallbackEl = document.getElementById('stage-fallback');
  const fallbackMessageEl = document.getElementById('stage-fallback-message');
  const hudBarEl = document.getElementById('stage-hud-bar');

  const topbarNameEl = document.getElementById('topbar-character-name');
  const topbarRoleEl = document.getElementById('topbar-character-role');
  const stageModeGroupEl = document.getElementById('stage-mode-group');
  const cameraPresetGroupEl = document.getElementById('camera-preset-group');
  const toggleInspectorBtn = document.getElementById('toggle-inspector-button');
  const inspectorDrawerEl = document.getElementById('inspector-drawer');

  const clearanceStripEl = document.getElementById('clearance-strip');
  const clearanceStatusEl = document.getElementById('clearance-status-badge');
  const metricRadialEl = document.getElementById('metric-radial');
  const metricHeadEl = document.getElementById('metric-head');
  const metricEnvelopeEl = document.getElementById('metric-envelope');

  const archetypeCountEl = document.getElementById('archetype-count-caption');
  const archetypeListEl = document.getElementById('archetype-list');
  const activeStateCaptionEl = document.getElementById('active-state-caption');
  const combatStateGroupEl = document.getElementById('combat-state-group');
  const expressionGroupEl = document.getElementById('expression-group');
  const playbackToggleBtn = document.getElementById('playback-toggle-button');
  const playbackSpeedGroupEl = document.getElementById('playback-speed-group');
  const phaseSliderEl = document.getElementById('phase-slider');
  const phaseReadoutEl = document.getElementById('phase-readout');

  const resetOutfitBtn = document.getElementById('reset-outfit-button');
  const eyeStyleGroupEl = document.getElementById('eye-style-group');
  const hatTypeGroupEl = document.getElementById('hat-type-group');
  const accessoryTypeGroupEl = document.getElementById('accessory-type-group');
  const factionGroupEl = document.getElementById('faction-group');
  const coneColorInput = document.getElementById('cone-color-input');
  const coneColorHexEl = document.getElementById('cone-color-hex');
  const trimColorInput = document.getElementById('trim-color-input');
  const trimColorHexEl = document.getElementById('trim-color-hex');

  const helperToggleListEl = document.getElementById('helper-toggle-list');
  const copyConfigBtn = document.getElementById('copy-config-button');
  const exportFeedbackEl = document.getElementById('export-feedback');

  // 为全部原型维护独立工作副本，支持实时试装与一键还原
  const workingProfilesById = new Map();
  for (const baseArch of AGENT_ARCHETYPES) {
    workingProfilesById.set(baseArch.id, cloneArchetypeProfile(baseArch));
  }

  const initialArchetype = AGENT_ARCHETYPES[0];
  const initialFaction = FACTION_PRESETS[0];

  const studioState = {
    stageMode: 'single',
    activeArchetypeId: initialArchetype.id,
    activeCombatState: 'idle',
    expressionOverride: 'auto',
    factionId: initialFaction.id,
    isPlaying: true,
    playbackSpeed: 1.0,
    isInspectorCollapsed: false,
    isUserScrubbingPhase: false,
    copyResetTimerId: null,
  };

  function getWorkingArchetypeList() {
    return AGENT_ARCHETYPES.map((baseItem) => workingProfilesById.get(baseItem.id));
  }

  function getActiveProfile() {
    return workingProfilesById.get(studioState.activeArchetypeId);
  }

  function getActiveFactionColorHex() {
    const matchedFaction = FACTION_PRESETS.find((item) => item.id === studioState.factionId);
    const resolvedHex = matchedFaction ? matchedFaction.colorHex : initialFaction.colorHex;
    return resolvedHex;
  }

  // 组件实例集合（通过接口原地更新，不销毁重建）
  const stageModeButtons = new Map();
  const archetypeItems = new Map();
  const combatStateButtons = new Map();
  const expressionButtons = new Map();
  const speedButtons = new Map();
  const eyeStyleButtons = new Map();
  const hatTypeButtons = new Map();
  const accessoryTypeButtons = new Map();
  const factionButtons = new Map();

  let stage = null;

  function syncTopbarSubject() {
    const profile = getActiveProfile();
    const weaponLabel = WEAPON_LABELS[profile.weaponType] || profile.weaponType;
    topbarNameEl.textContent = profile.name;
    const roleSummary = `${profile.title} · ${weaponLabel}`;
    topbarRoleEl.textContent = roleSummary;
  }

  function syncStylingControls() {
    const profile = getActiveProfile();

    for (const [key, btn] of eyeStyleButtons.entries()) {
      const isActive = key === profile.eyeStyle;
      btn.setPressed(isActive);
    }

    const activeHat = profile.outfit.hat || 'none';
    for (const [key, btn] of hatTypeButtons.entries()) {
      const isActive = key === activeHat;
      btn.setPressed(isActive);
    }

    const activeAccessory = profile.outfit.accessory || 'none';
    for (const [key, btn] of accessoryTypeButtons.entries()) {
      const isActive = key === activeAccessory;
      btn.setPressed(isActive);
    }

    const coneCss = hexNumberToCss(profile.outfit.coneColor);
    const trimCss = hexNumberToCss(profile.outfit.trimColor);
    coneColorInput.value = coneCss;
    coneColorHexEl.textContent = coneCss.toUpperCase();
    trimColorInput.value = trimCss;
    trimColorHexEl.textContent = trimCss.toUpperCase();

    const activeItem = archetypeItems.get(profile.id);
    if (activeItem) {
      activeItem.updateColors(profile.outfit.coneColor, profile.outfit.trimColor);
    }
  }

  function syncPlaybackButton() {
    const iconContainer = playbackToggleBtn.querySelector('[data-part="icon"]');
    const labelEl = playbackToggleBtn.querySelector('[data-part="label"]');
    const iconKey = studioState.isPlaying ? 'pause' : 'play';
    const buttonText = studioState.isPlaying ? '暂停' : '播放';

    mountButtonIcon(iconContainer, iconKey);
    labelEl.textContent = buttonText;
    playbackToggleBtn.setAttribute('aria-pressed', String(studioState.isPlaying));
  }

  function syncInspectorDrawerButton() {
    const iconContainer = toggleInspectorBtn.querySelector('[data-part="icon"]');
    const labelEl = toggleInspectorBtn.querySelector('[data-part="label"]');
    const isExpanded = !studioState.isInspectorCollapsed;
    const iconKey = isExpanded ? 'panelCollapse' : 'panelExpand';
    const buttonText = isExpanded ? '收起面板' : '展开面板';

    mountButtonIcon(iconContainer, iconKey);
    labelEl.textContent = buttonText;
    toggleInspectorBtn.setAttribute('aria-expanded', String(isExpanded));
    inspectorDrawerEl.dataset.collapsed = String(studioState.isInspectorCollapsed);
    inspectorDrawerEl.inert = studioState.isInspectorCollapsed;
  }

  function updateClearanceHud(report) {
    const hasReport = Boolean(report);
    if (!hasReport) {
      return;
    }

    const radialText = `${report.primaryRadialDist.toFixed(2)}m`;
    const headText = `${report.distToHead.toFixed(2)}m`;
    const envelopeText = report.withinCollisionRadius ? '内收' : '越界';

    metricRadialEl.textContent = radialText;
    metricHeadEl.textContent = headText;
    metricEnvelopeEl.textContent = envelopeText;

    const allClear = report.clearsConeStrict && report.clearsHeadStrict && report.withinCollisionRadius;
    const hasHardClip = !report.clearsConeStrict || !report.clearsHeadStrict;

    if (allClear) {
      clearanceStatusEl.textContent = '无穿模';
      clearanceStatusEl.dataset.severity = 'safe';
    } else if (hasHardClip) {
      clearanceStatusEl.textContent = '存在穿模';
      clearanceStatusEl.dataset.severity = 'error';
    } else {
      clearanceStatusEl.textContent = '超出包络';
      clearanceStatusEl.dataset.severity = 'warn';
    }
  }

  function handleSelectArchetype(nextArchetypeId, fromCanvasPick = false) {
    const isSameArchetype = nextArchetypeId === studioState.activeArchetypeId;
    studioState.activeArchetypeId = nextArchetypeId;

    for (const [id, itemApi] of archetypeItems.entries()) {
      const isSelected = id === nextArchetypeId;
      itemApi.setSelected(isSelected);
    }

    syncTopbarSubject();
    syncStylingControls();

    if (!stage) {
      return;
    }

    const factionHex = getActiveFactionColorHex();
    const isSingleMode = studioState.stageMode === 'single';
    if (isSingleMode) {
      if (!isSameArchetype) {
        stage.syncCharacters(getWorkingArchetypeList(), nextArchetypeId, factionHex);
      }
    } else {
      stage.focusCharacterInLineup(nextArchetypeId);
      if (fromCanvasPick) {
        const pickedItem = archetypeItems.get(nextArchetypeId);
        if (pickedItem) {
          pickedItem.element.scrollIntoView({ block: 'nearest' });
        }
      }
    }
  }

  function applyActiveProfileChange() {
    syncStylingControls();
    if (!stage) {
      return;
    }
    const activeProfile = getActiveProfile();
    const factionHex = getActiveFactionColorHex();
    stage.replaceCharacter(activeProfile, factionHex);
  }

  // 初始化固定按钮上的标准 SVG 图标
  mountButtonIcon(resetOutfitBtn.querySelector('[data-part="icon"]'), 'reset');
  mountButtonIcon(copyConfigBtn.querySelector('[data-part="icon"]'), 'copy');
  syncInspectorDrawerButton();
  syncPlaybackButton();

  // 1. 顶部舞台模式组
  for (const modeOpt of STAGE_MODE_OPTIONS) {
    const btn = createChoiceButton({
      label: modeOpt.label,
      isPressed: modeOpt.key === studioState.stageMode,
      onClick: () => {
        studioState.stageMode = modeOpt.key;
        for (const [key, itemBtn] of stageModeButtons.entries()) {
          itemBtn.setPressed(key === modeOpt.key);
        }
        const isLineup = modeOpt.key === 'lineup';
        clearanceStripEl.dataset.hidden = String(isLineup);
        clearanceStripEl.setAttribute('aria-hidden', String(isLineup));
        if (stage) {
          stage.setStageMode(
            modeOpt.key,
            getWorkingArchetypeList(),
            studioState.activeArchetypeId,
            getActiveFactionColorHex(),
          );
        }
      },
    });
    stageModeButtons.set(modeOpt.key, btn);
    stageModeGroupEl.appendChild(btn.element);
  }

  // 2. 顶部快捷视角组
  for (const presetOpt of CAMERA_PRESET_OPTIONS) {
    const btn = createChoiceButton({
      label: presetOpt.label,
      iconKey: presetOpt.iconKey || null,
      isToggle: false,
      onClick: () => {
        if (stage) {
          stage.applyCameraPreset(presetOpt.key);
        }
      },
    });
    cameraPresetGroupEl.appendChild(btn.element);
  }

  // 3. 收起/展开右侧控制台
  toggleInspectorBtn.addEventListener('click', () => {
    studioState.isInspectorCollapsed = !studioState.isInspectorCollapsed;
    syncInspectorDrawerButton();
  });

  // 4. 角色原型列表
  archetypeCountEl.textContent = `共 ${AGENT_ARCHETYPES.length} 位`;
  for (const arch of AGENT_ARCHETYPES) {
    const weaponLabel = WEAPON_LABELS[arch.weaponType] || arch.weaponType;
    const itemApi = createArchetypeItem({
      archetype: workingProfilesById.get(arch.id),
      weaponLabel,
      isSelected: arch.id === studioState.activeArchetypeId,
      onSelect: () => {
        handleSelectArchetype(arch.id, false);
      },
    });
    archetypeItems.set(arch.id, itemApi);
    archetypeListEl.appendChild(itemApi.element);
  }

  // 5. 战斗姿态按钮网格（动态读取 COMBAT_ANIM_STATES）
  activeStateCaptionEl.textContent = COMBAT_STATE_LABELS[studioState.activeCombatState] || studioState.activeCombatState;
  for (const stateKey of COMBAT_ANIM_STATES) {
    const stateLabel = COMBAT_STATE_LABELS[stateKey] || stateKey;
    const btn = createChoiceButton({
      label: stateLabel,
      isPressed: stateKey === studioState.activeCombatState,
      onClick: () => {
        studioState.activeCombatState = stateKey;
        activeStateCaptionEl.textContent = stateLabel;
        for (const [key, itemBtn] of combatStateButtons.entries()) {
          itemBtn.setPressed(key === stateKey);
        }
        if (stage) {
          stage.setCombatState(stateKey);
        }
      },
    });
    combatStateButtons.set(stateKey, btn);
    combatStateGroupEl.appendChild(btn.element);
  }

  // 6. 面部表情覆盖组
  for (const exprOpt of EXPRESSION_OPTIONS) {
    const btn = createChoiceButton({
      label: exprOpt.label,
      isPressed: exprOpt.key === studioState.expressionOverride,
      onClick: () => {
        studioState.expressionOverride = exprOpt.key;
        for (const [key, itemBtn] of expressionButtons.entries()) {
          itemBtn.setPressed(key === exprOpt.key);
        }
        if (stage) {
          stage.setExpressionOverride(exprOpt.key);
        }
      },
    });
    expressionButtons.set(exprOpt.key, btn);
    expressionGroupEl.appendChild(btn.element);
  }

  // 7. 播放暂停、倍速与单帧相位拖动
  playbackToggleBtn.addEventListener('click', () => {
    studioState.isPlaying = !studioState.isPlaying;
    syncPlaybackButton();
    if (stage) {
      stage.setPlaybackPlaying(studioState.isPlaying);
    }
  });

  for (const speedOpt of PLAYBACK_SPEED_OPTIONS) {
    const btn = createChoiceButton({
      label: speedOpt.label,
      isPressed: speedOpt.value === studioState.playbackSpeed,
      onClick: () => {
        studioState.playbackSpeed = speedOpt.value;
        for (const [val, itemBtn] of speedButtons.entries()) {
          itemBtn.setPressed(val === speedOpt.value);
        }
        if (stage) {
          stage.setPlaybackSpeed(speedOpt.value);
        }
      },
    });
    speedButtons.set(speedOpt.value, btn);
    playbackSpeedGroupEl.appendChild(btn.element);
  }

  const finishPhaseScrubbing = () => {
    studioState.isUserScrubbingPhase = false;
  };

  phaseSliderEl.addEventListener('pointerdown', () => {
    studioState.isUserScrubbingPhase = true;
  });

  window.addEventListener('pointerup', finishPhaseScrubbing);
  window.addEventListener('pointercancel', finishPhaseScrubbing);

  phaseSliderEl.addEventListener('input', () => {
    const sliderPercent = Number(phaseSliderEl.value);
    const normalizedPhase = sliderPercent / 100;
    phaseReadoutEl.textContent = `${sliderPercent}%`;

    if (studioState.isPlaying) {
      studioState.isPlaying = false;
      syncPlaybackButton();
      if (stage) {
        stage.setPlaybackPlaying(false);
      }
    }

    if (stage) {
      stage.setManualPhase(normalizedPhase);
    }
  });

  // 8. 造型试装控件：眼型、头饰、配件、阵营色、双主色
  for (const eyeOpt of EYE_STYLE_OPTIONS) {
    const btn = createChoiceButton({
      label: eyeOpt.label,
      isPressed: false,
      onClick: () => {
        const activeProfile = getActiveProfile();
        activeProfile.eyeStyle = eyeOpt.key;
        applyActiveProfileChange();
      },
    });
    eyeStyleButtons.set(eyeOpt.key, btn);
    eyeStyleGroupEl.appendChild(btn.element);
  }

  for (const hatOpt of HAT_TYPE_OPTIONS) {
    const btn = createChoiceButton({
      label: hatOpt.label,
      isPressed: false,
      onClick: () => {
        const activeProfile = getActiveProfile();
        activeProfile.outfit.hat = hatOpt.key;
        applyActiveProfileChange();
      },
    });
    hatTypeButtons.set(hatOpt.key, btn);
    hatTypeGroupEl.appendChild(btn.element);
  }

  for (const accOpt of ACCESSORY_TYPE_OPTIONS) {
    const btn = createChoiceButton({
      label: accOpt.label,
      isPressed: false,
      onClick: () => {
        const activeProfile = getActiveProfile();
        activeProfile.outfit.accessory = accOpt.key;
        applyActiveProfileChange();
      },
    });
    accessoryTypeButtons.set(accOpt.key, btn);
    accessoryTypeGroupEl.appendChild(btn.element);
  }

  for (const factionItem of FACTION_PRESETS) {
    const btn = createChoiceButton({
      label: factionItem.name,
      isPressed: factionItem.id === studioState.factionId,
      onClick: () => {
        studioState.factionId = factionItem.id;
        for (const [id, itemBtn] of factionButtons.entries()) {
          itemBtn.setPressed(id === factionItem.id);
        }
        if (stage) {
          stage.setFactionColor(factionItem.colorHex);
        }
      },
    });
    factionButtons.set(factionItem.id, btn);
    factionGroupEl.appendChild(btn.element);
  }

  coneColorInput.addEventListener('input', () => {
    const activeProfile = getActiveProfile();
    const nextHexNum = cssColorToHexNumber(coneColorInput.value);
    activeProfile.outfit.coneColor = nextHexNum;
    applyActiveProfileChange();
  });

  trimColorInput.addEventListener('input', () => {
    const activeProfile = getActiveProfile();
    const nextHexNum = cssColorToHexNumber(trimColorInput.value);
    activeProfile.outfit.trimColor = nextHexNum;
    applyActiveProfileChange();
  });

  resetOutfitBtn.addEventListener('click', () => {
    const baseProfile = AGENT_ARCHETYPES.find((item) => item.id === studioState.activeArchetypeId);
    if (!baseProfile) {
      return;
    }
    workingProfilesById.set(baseProfile.id, cloneArchetypeProfile(baseProfile));
    applyActiveProfileChange();
  });

  // 9. 辅助显示开关组
  for (const toggleOpt of HELPER_TOGGLE_OPTIONS) {
    const rowApi = createToggleRow({
      label: toggleOpt.label,
      description: toggleOpt.description,
      checked: toggleOpt.defaultChecked,
      onChange: (isChecked) => {
        if (stage) {
          stage.setHelperFlags({ [toggleOpt.key]: isChecked });
        }
      },
    });
    helperToggleListEl.appendChild(rowApi.element);
  }

  // 10. 复制当前角色配置片段（便于直接回填 shared/spec.js）
  copyConfigBtn.addEventListener('click', async () => {
    const profile = getActiveProfile();
    const coneLiteral = hexNumberToCodeLiteral(profile.outfit.coneColor);
    const trimLiteral = hexNumberToCodeLiteral(profile.outfit.trimColor);
    const configSnippet = [
      `// 角色原型: ${profile.name} (${profile.id})`,
      `eyeStyle: '${profile.eyeStyle}',`,
      `outfit: { coneColor: ${coneLiteral}, trimColor: ${trimLiteral}, accessory: '${profile.outfit.accessory}', hat: '${profile.outfit.hat}' },`,
    ].join('\n');

    if (studioState.copyResetTimerId !== null) {
      window.clearTimeout(studioState.copyResetTimerId);
      studioState.copyResetTimerId = null;
    }

    const iconContainer = copyConfigBtn.querySelector('[data-part="icon"]');
    const labelEl = copyConfigBtn.querySelector('[data-part="label"]');

    try {
      await navigator.clipboard.writeText(configSnippet);
      mountButtonIcon(iconContainer, 'check');
      labelEl.textContent = '已复制配置片段';
      exportFeedbackEl.dataset.severity = 'safe';
      exportFeedbackEl.textContent = '配置已写入剪贴板，可直接粘贴至 shared/spec.js。';
    } catch {
      exportFeedbackEl.dataset.severity = 'error';
      exportFeedbackEl.textContent = '当前环境未开放剪贴板权限，请手动从右侧读数记录。';
    }

    studioState.copyResetTimerId = window.setTimeout(() => {
      mountButtonIcon(iconContainer, 'copy');
      labelEl.textContent = '复制当前角色配置';
      studioState.copyResetTimerId = null;
    }, COPY_FEEDBACK_RESET_MS);
  });

  syncTopbarSubject();
  syncStylingControls();

  // 11. 初始化纯角色三维舞台
  try {
    stage = new CharacterStudioStage(canvasEl, {
      onPickArchetype: (pickedId) => {
        handleSelectArchetype(pickedId, true);
      },
      onFrameReport: ({ phase, clearance, stageMode }) => {
        const shouldSyncSlider = !studioState.isUserScrubbingPhase && studioState.isPlaying;
        if (shouldSyncSlider) {
          const percentInt = Math.round(phase * 100);
          phaseSliderEl.value = String(percentInt);
          phaseReadoutEl.textContent = `${percentInt}%`;
        }

        const isSingleStage = stageMode === 'single';
        if (isSingleStage) {
          updateClearanceHud(clearance);
        }
      },
    });

    stage.syncCharacters(
      getWorkingArchetypeList(),
      studioState.activeArchetypeId,
      getActiveFactionColorHex(),
    );
    window.__EPOCH_CHARACTER_STUDIO_READY__ = true;
  } catch (err) {
    hudBarEl.hidden = true;
    fallbackEl.hidden = false;
    const errorMessage = err instanceof Error ? err.message : String(err);
    fallbackMessageEl.textContent = `初始化失败：${errorMessage}`;
  }
}

bootstrapCharacterStudio();
