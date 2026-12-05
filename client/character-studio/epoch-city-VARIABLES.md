# Epoch City 角色建模台 — 变量与意义文档

本文档记录 `client/character-studio.html` 及 `client/character-studio/` 下全部样式变量、模块常量、类字段、函数参数与局部变量的职责、单位与依赖关系。

---

## 1. `client/character-studio/studio.css`

### 1.1 色彩角色 Token (`:root`)
| 作用域 | 变量 | 意义 | 单位或依赖 |
|---|---|---|---|
| 全局 `:root` | `--color-workbench-bg` | 工作台整体承托底色 | 颜色 `#eef1ed` |
| 全局 `:root` | `--color-stage-bg` | 三维角色舞台背景底色 | 颜色 `#e7ece7` |
| 全局 `:root` | `--color-panel-bg` | 顶栏与右侧控制台主面板表面色 | 颜色 `#ffffff` |
| 全局 `:root` | `--color-surface-subtle` | 列表项、开关行与色块控件次级表面色 | 颜色 `#f5f7f3` |
| 全局 `:root` | `--color-surface-hover` | 可交互表面悬停态背景色 | 颜色 `#e7ece7` |
| 全局 `:root` | `--color-surface-active` | 列表选中项与按下态表面背景色 | 颜色 `#dce6e1` |
| 全局 `:root` | `--color-text-primary` | 标题、正文与读数主文字色 | 颜色 `#202c2a` |
| 全局 `:root` | `--color-text-secondary` | 辅助说明与标签文字色 | 颜色 `#56635d` |
| 全局 `:root` | `--color-divider-structural` | 面板与分区间的单侧共享结构分隔线色 | 颜色 `#cdd5ce` |
| 全局 `:root` | `--color-border-control` | 按钮与输入控件的可辨认边缘轮廓色 | 颜色 `#718078` |
| 全局 `:root` | `--color-accent-primary` | 主操作按钮、选中标记与焦点轮廓强调色 | 颜色 `#17634f` |
| 全局 `:root` | `--color-accent-primary-hover` | 强调色按钮悬停背景色 | 颜色 `#114d3d` |
| 全局 `:root` | `--color-accent-on-primary` | 强调色表面上的前景色 | 颜色 `#ffffff` |
| 全局 `:root` | `--color-status-safe` | 无穿模安全态前景色 | 颜色 `#17634f` |
| 全局 `:root` | `--color-status-safe-bg` | 无穿模安全态徽章底色 | 颜色 `#e3f0ea` |
| 全局 `:root` | `--color-status-warn` | 包络越界注意态前景色 | 颜色 `#8a5800` |
| 全局 `:root` | `--color-status-warn-bg` | 包络越界注意态徽章底色 | 颜色 `#f6ecd7` |
| 全局 `:root` | `--color-status-error` | 穿模告警与异常提示前景色 | 颜色 `#a13232` |
| 全局 `:root` | `--color-status-error-bg` | 穿模告警徽章底色 | 颜色 `#f7e4e4` |

### 1.2 字体、空间、尺寸与动效 Token (`:root`)
| 作用域 | 变量 | 意义 | 单位或依赖 |
|---|---|---|---|
| 全局 `:root` | `--font-family-ui` | 界面中文与拉丁文主字体栈 | 字体栈 |
| 全局 `:root` | `--font-family-mono` | 净空数值、相位百分比与色值用等宽字体栈 | 字体栈 |
| 全局 `:root` | `--font-size-title` | 顶栏标题与回退面板主标题字号 | `1rem` |
| 全局 `:root` | `--font-size-section` | 控制台分区标题字号 | `0.875rem` |
| 全局 `:root` | `--font-size-body` | 角色名称与主要按钮正文文字字号 | `0.875rem` |
| 全局 `:root` | `--font-size-caption` | 控件标签、辅助说明与读数字号 | `0.75rem` |
| 全局 `:root` | `--line-height-ui` | 页面基础正文行高 | `1.375rem` |
| 全局 `:root` | `--line-height-caption` | 辅助文字与反馈提示行高 | `1.125rem` |
| 全局 `:root` | `--space-unit` | 基础网格空间单位 | `0.25rem` |
| 全局 `:root` | `--space-inline-tight` | 紧密相邻同类控件间的间距 | `0.375rem` |
| 全局 `:root` | `--space-control-gap` | 常规控件与同行元素间距 | `0.5rem` |
| 全局 `:root` | `--space-group-gap` | 分组与相邻字段区间距 | `0.75rem` |
| 全局 `:root` | `--space-section-gap` | 大分区之间的视觉留白 | `1rem` |
| 全局 `:root` | `--space-panel-inline` | 面板行内方向内边距 | `1rem` |
| 全局 `:root` | `--space-panel-block` | 面板块向内边距 | `0.875rem` |
| 全局 `:root` | `--space-topbar-inline` | 顶栏行内方向内边距 | `1rem` |
| 全局 `:root` | `--space-topbar-block` | 顶栏块向内边距 | `0.5rem` |
| 全局 `:root` | `--radius-control` | 控制台按钮、列表项与面板小圆角半径 | `4px` |
| 全局 `:root` | `--radius-swatch` | 色块、状态徽章与开关滑块圆角半径 | `2px` |
| 全局 `:root` | `--border-width-thin` | 通用结构分隔线与描边宽度 | `1px` |
| 全局 `:root` | `--indicator-bar-width` | 角色列表左侧预留选中指示条宽度 | `3px` |
| 全局 `:root` | `--focus-ring-width` | 键盘可见焦点轮廓线宽 | `2px` |
| 全局 `:root` | `--focus-ring-offset` | 键盘焦点轮廓与控件边界的外偏移 | `2px` |
| 全局 `:root` | `--icon-size-control` | 控件内 SVG 图标统一边长 | `1.125rem` |
| 全局 `:root` | `--console-line-size` | 单行控件内部文字行盒高度 | `1.25rem` |
| 全局 `:root` | `--console-control-pad-block` | 单行控件单侧块向内边距 | `0.375rem` |
| 全局 `:root` | `--console-control-pad-inline` | 单行控件单侧行内内边距 | `0.625rem` |
| 全局 `:root` | `--console-control-border` | 单行控件单侧边框宽度 | `1px` |
| 全局 `:root` | `--console-control-target-min` | 单行控件可操作高度下限 | `2.125rem` |
| 全局 `:root` | `--console-control-pad-total` | 单行控件双侧块向内边距总和 | `calc(--console-control-pad-block * 2)` |
| 全局 `:root` | `--console-control-border-total` | 单行控件双侧边框厚度总和 | `calc(--console-control-border * 2)` |
| 全局 `:root` | `--console-control-natural-size` | 单行文字加内边距与边框的自然高度 | 三项相加派生 |
| 全局 `:root` | `--console-control-min-size` | 最终生效的单行控件最小高度 | `max(--console-control-target-min, --console-control-natural-size)` |
| 全局 `:root` | `--inspector-width` | 右侧控制台抽屉展开时的定宽 | `22.5rem` |
| 全局 `:root` | `--motion-duration-feedback` | 悬停、选中与开关切换反馈过渡时长 | `120ms` |
| 全局 `:root` | `--motion-duration-panel` | 右侧控制台抽屉收起与展开过渡时长 | `200ms` |
| 全局 `:root` | `--motion-easing-standard` | 控制台过渡统一缓动曲线 | `cubic-bezier(0.2, 0, 0, 1)` |
| 全局 `:root` | `--shadow-hud-light` | 浮于舞台之上的轻量提示条阴影 | 阴影值 |

### 1.3 基础模板与局部派生变量
| 作用域 | 变量 | 意义 | 单位或依赖 |
|---|---|---|---|
| 布局模板 `.layout-*` | `--layout-gap` | 当前排列容器内相邻子项间距 | 由实例覆盖，默认引用空间 Token |
| 网格模板 `.layout-grid` | `--grid-columns` | 等宽列网格列数 | 无单位整数，默认 `3` |
| 表面模板 `.console-surface` | `--surface-background` | 当前表面背景色 | 引用色彩 Token |
| 表面模板 `.console-surface` | `--surface-foreground` | 当前表面前景色 | 引用色彩 Token |
| 表面模板 `.console-surface` | `--surface-padding-inline` | 当前表面行内内边距 | 引用空间 Token |
| 表面模板 `.console-surface` | `--surface-padding-block` | 当前表面块向内边距 | 引用空间 Token |
| `.stage-fallback` | `--fallback-max-width` | 异常回退卡片最大宽度 | `32rem` |
| `.stage-fallback` | `--fallback-viewport-margin` | 回退卡片在窄屏下保留的双侧水平留白总量 | `2rem` |
| `.stage-fallback` | `--fallback-available-width` | 扣除留白后的当前可用宽度 | `calc(100% - --fallback-viewport-margin)` |
| `.stage-fallback` | `--fallback-resolved-width` | 回退卡片最终宽度 | `min(--fallback-max-width, --fallback-available-width)` |
| `.toggle-switch` | `--toggle-track-width` | 开关轨道总宽度 | `2.25rem` |
| `.toggle-switch` | `--toggle-track-height` | 开关轨道总高度 | `1.25rem` |
| `.toggle-switch` | `--toggle-track-pad` | 开关轨道单侧内边距 | `0.125rem` |
| `.toggle-switch` | `--toggle-track-border` | 开关轨道单侧边框宽度 | `1px` |
| `.toggle-switch` | `--toggle-thumb-size` | 开关内部滑块边长 | `0.875rem` |
| `.toggle-switch` | `--toggle-track-pad-total` | 开关轨道双侧内边距总和 | `calc(--toggle-track-pad * 2)` |
| `.toggle-switch` | `--toggle-track-border-total` | 开关轨道双侧边框总和 | `calc(--toggle-track-border * 2)` |
| `.toggle-switch` | `--toggle-track-inset-total` | 轨道内部双侧内边距与边框总占位 | 两者相加派生 |
| `.toggle-switch` | `--toggle-thumb-travel` | 滑块从关到开移动的精确水平行程 | 轨道宽减双侧总占位减滑块边长 |

---

## 2. `client/character-studio.html`（异常回退诊断内联脚本）
| 作用域 | 变量 | 意义 | 类型/单位 |
|---|---|---|---|
| `setupFallbackDiagnostics` | `showFallback` | 隐藏 HUD 并展示异常回退卡片与原因文案的回调 | 函数 |
| `showFallback` | `reasonText` | 展示在异常面板中的具体原因描述 | 字符串 |
| `showFallback` | `fallbackNode` | 异常提示面板根元素 `#stage-fallback` | HTMLElement \| null |
| `showFallback` | `messageNode` | 异常原因文本节点 `#stage-fallback-message` | HTMLElement \| null |
| `showFallback` | `hudNode` | 舞台底部操作与净空条 `#stage-hud-bar` | HTMLElement \| null |
| `setupFallbackDiagnostics` | `isFileProtocol` | 当前页面是否通过 `file:` 本地协议打开 | 布尔值 |
| `error` 监听器 | `errEvent` / `isStudioReady` / `errText` | 全局脚本错误事件、工作台是否已就绪的标志及规范化错误文案 | ErrorEvent / 布尔值 / 字符串 |
| 全局 `window` | `__EPOCH_CHARACTER_STUDIO_READY__` | 三维舞台完成初始化后的就绪标记，供错误兜底脚本判定状态 | 布尔值 |

---

## 3. `client/character-studio/studio-icons.js`
| 作用域 | 变量或参数 | 意义 | 类型/单位 |
|---|---|---|---|
| 模块 | `SVG_NAMESPACE` | SVG 元素创建用 W3C XML 命名空间 URI | 字符串 |
| 模块 | `ICON_VIEWBOX` | 统一逻辑画布视口规格 `0 0 20 20` | 字符串 |
| 模块 | `ICON_STROKE_WIDTH` | 统一线条描边宽度 | 字符串 `1.6` |
| 模块 | `ICON_DEFINITIONS` | 全部控制台图标的几何图元声明字典 | 对象映射 |
| `createStudioIcon` | `iconKey` | 请求创建的图标标识键名 | 字符串 |
| `createStudioIcon` | `svgElement` | 生成的内联 SVG 根节点 | SVGSVGElement |
| `createStudioIcon` | `primitives` | 图标键对应的图元列表 | 数组 \| undefined |
| `createStudioIcon` | `hasPrimitives` | 目标图标是否存在有效图元定义 | 布尔值 |
| `createStudioIcon` | `primitive` | 单条图元配置对象（含 `tag` 与 `attrs`） | 对象 |
| `createStudioIcon` | `shapeElement` | 创建的单个 SVG 几何子元素 | SVGElement |
| `createStudioIcon` | `attributeEntries` | 图元属性键值对数组 | 数组 |
| `createStudioIcon` | `attrName` / `attrValue` | 单个属性名称与属性值 | 字符串 |

---

## 4. `client/character-studio/studio-scene.js`

### 4.1 模块常量与纯函数
| 作用域 | 变量或参数 | 意义 | 类型/单位 |
|---|---|---|---|
| 模块 | `STAGE_BACKGROUND_HEX` | 棚拍舞台背景与雾效颜色十六进制值 | `0xe7ece7` |
| 模块 | `FLOOR_SHADOW_OPACITY` | 透明阴影接收地面的投影不透明度 | 无单位 `0.16` |
| 模块 | `LINEUP_SPACING_METERS` | 全员队列模式下相邻角色中心间距 | 米 `1.65` |
| 模块 | `CAMERA_TRANSITION_MS` | 相机预设平滑插值持续时间 | 毫秒 `320` |
| 模块 | `CLICK_DRAG_THRESHOLD_PX` | 区分点击选人与拖拽旋转的指针位移阈值 | 像素 `5` |
| 模块 | `TURNTABLE_RAD_PER_SEC` | 开启慢速转台时的角色角速度 | 弧度/秒 `0.55` |
| 模块 | `CLEARANCE_SAFE_MIN_RAD` | 锥身安全径向净空参考圆半径 | 米 `0.42` |
| 模块 | `CAMERA_PRESETS_SINGLE` | 单人模式下各快捷视角的目标相机坐标与注视点 | 对象映射（米） |
| 模块 | `CAMERA_PRESETS_LINEUP` | 全员队列模式下各快捷视角的目标相机坐标与注视点 | 对象映射（米） |
| `disposeObjectTree` | `rootObject` / `node` / `hasGeometry` / `materialRef` / `isMaterialArray` / `singleMat` / `hasSingleMaterial` | 遍历释放 Three.js 对象子树几何与材质显存所用的中间变量 | Three.js 对象与布尔值 |
| `createVirtualArmHelper` | `group` / `rightLineMat` / `leftLineMat` / `jointGeo` / `rightJointMat` / `leftJointMat` / `initialRightPositions` / `initialLeftPositions` / `rightLineGeo` / `leftLineGeo` / `rightLine` / `leftLine` / `rightJoints` / `leftJoints` | 左右隐形双骨臂折线和肩/肘/腕 6 个关节点参考网格及几何属性 | Three.js 网格与 TypedArray |
| `syncFromKinematics` | `kinematics` / `bodyPivot` / `hasInputs` / `rightPoints` / `leftPoints` / `rightAttr` / `leftAttr` / `idx` / `rp` / `lp` | 将 `VirtualArmSolver` 解算结果逐帧写入左右折线缓冲区与关节点位置 | Three.js Vector3 与 BufferAttribute |
| `createCircleLoop` | `radius` / `colorHex` / `yPos` / `segments` / `points` / `stepAngle` / `idx` / `angle` / `px` / `pz` / `geometry` / `material` | 生成水平参考圆线环的采样几何参数 | 半径(米)、弧度、颜色 |
| `createReferenceGuides` | `pedestalGroup` / `gridHelper` / `standOuterLoop` / `envelopeGroup` / `coneSafeRing` / `collisionRing` / `waistRingHeight` / `waistSafeRing` | 地台参考网格与防穿模净空参考环组（`waistRingHeight` 为肩高减 `0.14m`） | Three.js Group 与 LineLoop |

### 4.2 `CharacterStudioStage` 类状态与方法参数
| 作用域 | 变量或参数 | 意义 | 类型/单位 |
|---|---|---|---|
| 实例属性 | `canvas` | 绑定的 WebGL 渲染画布元素 | HTMLCanvasElement |
| 实例属性 | `onFrameReport` | 周期性向控制台回传相位与净空核验数据的回调 | 函数 \| null |
| 实例属性 | `onPickArchetype` | 队列模式下点击角色触发的选中回调 | 函数 \| null |
| 实例属性 | `stageMode` | 当前舞台展示模式（`'single'` 或 `'lineup'`） | 字符串 |
| 实例属性 | `activeArchetypeId` | 当前聚焦的角色原型标识 | 字符串 \| null |
| 实例属性 | `activeState` | 当前应用的战斗姿态状态键 | 字符串 |
| 实例属性 | `expressionOverride` | 当前表情覆盖模式（`'auto'` 或具体表情名） | 字符串 |
| 实例属性 | `isPlaying` | 动画是否处于自动播放状态 | 布尔值 |
| 实例属性 | `playbackSpeed` | 播放时间倍率（`0.25` / `0.5` / `1.0`） | 无单位倍率 |
| 实例属性 | `manualPhase` | 归一化动作相位 `[0, 1]` | 无单位浮点数 |
| 实例属性 | `showVirtualArms` / `showEnvelope` / `showPedestal` / `autoRotateTurntable` | 4 项检视辅助与转台开关状态 | 布尔值 |
| 实例属性 | `rigEntries` | 当前在场角色映射表（键为原型 ID，值为 `{ rig, slotOffsetX }`） | Map |
| 实例属性 | `characterLayer` | 承载所有角色根节点的场景图层组 | THREE.Group |
| 实例属性 | `pointerDownPos` / `raycaster` / `pointerNdc` | 队列模式点击拾取角色用指针起点与射线检测器 | 坐标与 Three.js 实例 |
| 实例属性 | `cameraTween` | 进行中的视角平滑插值任务描述，用户手动操作时清零 | 对象 \| null |
| 实例属性 | `lastFrameTime` / `animationFrameId` / `lastHudSyncTime` | 渲染循环时间戳（ms）、帧句柄与 HUD 节流时间戳 | 数值 |
| 方法局部变量 | `initialWidth` / `initialHeight` / `initialAspect` / `maxPixelRatio` / `shadowPlaneGeo` / `shadowPlaneMat` / `shadowPlane` / `hemiLight` / `keyLight` / `rimLight` / `fillLight` | 渲染器、阴影接收面与三点棚拍照明初始化参数 | 像素、比例与 Three.js 对象 |
| 方法局部变量 | `deltaX` / `deltaY` / `pointerMoveDist` / `isClickAction` / `canvasRect` / `localPointerX` / `localPointerY` / `ratioX` / `ratioY` / `normalizedX` / `normalizedY` / `hitList` / `hasHit` / `cursorObj` / `pickedId` | 画布点击判定与 NDC 射线拾取角色标识的计算变量 | 像素、NDC `[-1, 1]`、字符串 |
| 方法局部变量 | `preservedYawById` / `visibleList` / `totalVisible` / `halfSpanIndex` / `relativeSlotIndex` / `lineupOffsetX` / `slotOffsetX` / `previousYaw` / `savedYaw` / `savedOffsetX` | 单人/全员重建及就地替换角色时保持旋转角与横向站位槽位的变量 | 弧度、米 |
| 方法局部变量 | `focusOffsetX` / `targetPosX` / `targetLookAtX` / `lineupFocusCamX` / `prefersReducedMotion` / `elapsedMs` / `rawProgress` / `clampedProgress` / `invProgress` / `invProgressCubed` / `easedProgress` | 视角预设与队列聚焦的三次缓出插值计算变量 | 米、毫秒、`[0, 1]` |
| 方法局部变量 | `nowMs` / `rawDeltaSec` / `deltaSec` / `scaledDelta` / `yawStep` / `rawPhaseFraction` / `normalizedPhase` / `elapsedSinceHudSync` / `shouldEmitReport` / `clearanceReport` | 帧循环步进与净空状态上报节流变量 | 秒、毫秒、对象 |

---

## 5. `client/character-studio/studio-ui.js`

### 5.1 配置映射与工具函数变量
| 作用域 | 变量或参数 | 意义 | 类型/单位 |
|---|---|---|---|
| 模块 | `WEAPON_LABELS` | 武器代码标识到中文展示名的映射表 | 对象映射 |
| 模块 | `COMBAT_STATE_LABELS` | 9 种战斗姿态键到中文按钮标签的映射表 | 对象映射 |
| 模块 | `STAGE_MODE_OPTIONS` | 单人/队列检视模式选项数组 | 数组 |
| 模块 | `CAMERA_PRESET_OPTIONS` | 顶栏 6 项快捷视角预设配置数组 | 数组 |
| 模块 | `EXPRESSION_OPTIONS` | 面部表情覆盖选项数组 | 数组 |
| 模块 | `PLAYBACK_SPEED_OPTIONS` | 播放速度倍速档位数组 | 数组 |
| 模块 | `EYE_STYLE_OPTIONS` / `HAT_TYPE_OPTIONS` / `ACCESSORY_TYPE_OPTIONS` | 试装区眼型、头饰与躯干配件可选列表 | 数组 |
| 模块 | `HELPER_TOGGLE_OPTIONS` | 4 项辅助检视开关的文案与初始状态定义 | 数组 |
| 模块 | `COPY_FEEDBACK_RESET_MS` | 复制配置成功后按钮文案复原等待时长 | 毫秒 `2200` |
| 颜色工具 | `hexNum` / `safeNum` / `paddedHex` / `cssColor` / `cleanedHex` / `parsedValue` / `validHexNumber` / `codeLiteral` | 十六进制整数、`#rrggbb` 与 `0xrrggbb` 代码字面量互转变量 | 数值与字符串 |
| 原型克隆 | `sourceArchetype` | 待深拷贝的原型配置对象 | 对象 |

### 5.2 完整组件实例化工厂与主控制器变量
| 作用域 | 变量或参数 | 意义 | 类型/单位 |
|---|---|---|---|
| 模块 | `choiceButtonTemplate` / `archetypeItemTemplate` / `toggleRowTemplate` | 文档内 3 个原生 `<template>` 节点引用 | HTMLTemplateElement |
| `mountButtonIcon` | `iconContainer` / `iconKey` / `hasIcon` / `iconSvg` | 向按钮图标槽位挂载或隐藏 SVG 图标的中间变量 | DOM 元素与布尔值 |
| `createChoiceButton` | `label` / `iconKey` / `isToggle` / `isPressed` / `onClick` / `fragment` / `buttonEl` / `iconEl` / `labelEl` / `nextPressed` | 按钮组件实例化与按下态更新接口参数 | 字符串、布尔值、DOM |
| `createArchetypeItem` | `archetype` / `weaponLabel` / `isSelected` / `onSelect` / `itemButton` / `primarySwatch` / `accentSwatch` / `nameEl` / `detailEl` / `detailText` / `coneColorHex` / `trimColorHex` / `nextSelected` | 角色列表项实例化及就地更新双色样本与选中态接口参数 | 对象、十六进制色值、DOM |
| `createToggleRow` | `label` / `description` / `checked` / `onChange` / `rowEl` / `labelEl` / `descEl` / `inputEl` | 检视开关行组件实例化参数与控件引用 | 字符串、布尔值、DOM |
| `bootstrapCharacterStudio` | `workingProfilesById` | 按原型 ID 索引的实时试装工作副本表，隔离原始 `AGENT_ARCHETYPES` | Map |
| `bootstrapCharacterStudio` | `studioState` | 控制台集中状态（舞台模式、选中原型、姿态、表情、阵营、播放、倍速、面板折叠、滑块拖动、复制计时器） | 对象 |
| `bootstrapCharacterStudio` | `stageModeButtons` / `archetypeItems` / `combatStateButtons` / `expressionButtons` / `speedButtons` / `eyeStyleButtons` / `hatTypeButtons` / `accessoryTypeButtons` / `factionButtons` | 已挂载组件实例引用表，用于原位更新属性而不重建节点 | Map |
| `bootstrapCharacterStudio` | `stage` | `CharacterStudioStage` 三维舞台实例 | 对象 \| null |
| `bootstrapCharacterStudio` | `radialText` / `headText` / `envelopeText` / `allClear` / `hasHardClip` | 净空状态栏实时数值格式化与三态严重度判断变量 | 字符串与布尔值 |
| `bootstrapCharacterStudio` | `finishPhaseScrubbing` / `sliderPercent` / `normalizedPhase` / `shouldSyncSlider` / `percentInt` | 相位滑块跟手拖动与播放同步防冲突变量 | 回调函数、整数 `[0, 100]` |
| `bootstrapCharacterStudio` | `coneLiteral` / `trimLiteral` / `configSnippet` / `errorMessage` | 参数导出代码片段构造与异常回退文本 | 字符串 |

---

## 6. `client/character-studio/serve.mjs`（本地静态服务脚本）
| 作用域 | 变量 | 意义 | 类型/单位 |
|---|---|---|---|
| 模块 | `currentFilePath` / `currentDirPath` / `PROJECT_ROOT` | 当前脚本路径、所在目录及解析后的项目根目录路径 | 字符串 |
| 模块 | `DEFAULT_PORT` / `envPortNumber` / `listenPort` | 默认端口 `8080`、环境变量端口解析值及最终监听端口 | 正整数 |
| 模块 | `MIME_TYPE_BY_EXT` | 文件扩展名到明确 MIME 类型的映射字典（确保 `.js`/`.mjs` 为 `text/javascript`） | 对象映射 |
| 请求处理器 | `req` / `res` / `rawUrlPath` / `decodedPath` / `isRootPath` / `targetRelPath` / `resolvedFilePath` / `rootPrefix` / `isInsideProject` | 请求 URL 解码、根路径跳转判断、目标文件解析与目录越界防护变量 | HTTP 对象、字符串、布尔值 |
| 文件回调 | `readErr` / `fileBuffer` / `fileExt` / `contentType` | 文件读取结果、扩展名及响应 `Content-Type` | Buffer / 字符串 |
