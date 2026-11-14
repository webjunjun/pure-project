/**
 * 移动端钢琴入口
 * 组装：音频引擎 + 状态 + Canvas 渲染 + Pointer 输入 + 工具栏
 */
(function () {
  const stageWrap = document.getElementById("stageWrap");
  const stage = document.getElementById("stage");
  const canvas = document.getElementById("keys");
  const octaveLabel = document.getElementById("octaveLabel");
  const octaveDown = document.getElementById("octDown");
  const octaveUp = document.getElementById("octUp");
  const pedalButton = document.getElementById("pedal");
  const volumeInput = document.getElementById("volume");
  const hint = document.getElementById("hint");

  const MIN_START_NOTE = 12;
  const MAX_START_NOTE = 96;
  /** 桌面端试弹：A W S E D F T G Y H U J K 对应一个半音阶 */
  const KEYBOARD_MAP = {
    a: 0, w: 1, s: 2, e: 3, d: 4, f: 5,
    t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12,
  };

  const engine = createAudioEngine();
  const renderer = createKeyboardRenderer(canvas);

  let startNote = 60; // C4
  let layout = null;
  const heldKeys = new Set();

  const state = createPianoState({
    noteOn: (note, velocity) => engine.noteOn(note, velocity),
    noteOff: (note) => engine.noteOff(note),
  });

  const input = attachPianoInput(canvas, {
    hitTest: (x, y) => (layout ? hitTestKey(layout, x, y) : null),
    // 竖屏强制旋转后，画布坐标系也跟着转了 90°
    toLocal: (event) => {
      const rect = canvas.getBoundingClientRect();
      if (document.body.classList.contains("landscape-forced")) {
        return { x: event.clientY - rect.top, y: rect.right - event.clientX };
      }
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    },
    noteOn: (note, velocity) => state.press(note, velocity),
    noteOff: (note) => state.release(note),
  });

  state.onChange((snapshot) => {
    if (!layout) return;
    renderer.draw(layout, snapshot);
    if (snapshot.pressed.size && hint) hint.classList.add("hidden");
  });

  function rebuildLayout() {
    const width = stage.clientWidth; // 已扣除左右留白
    const available = stageWrap.clientHeight;
    if (width < 1 || available < 1) return;

    const whiteCount = computeWhiteCount(width);
    // 键长 ≈ 键宽 × 6.2（接近真实钢琴比例），再夹在可用高度内，
    // 竖屏时不会被撑成细长条，横屏时也不会顶出容器
    const height = Math.max(120, Math.min(available, (width / whiteCount) * 6.2));
    stage.style.height = height + "px";

    layout = createKeyboardLayout({ width, height, startNote, whiteCount });
    renderer.resize(width, height);
    renderer.draw(layout, state.snapshot());
  }

  function updateOctaveUI() {
    octaveLabel.textContent = midiToName(startNote);
    octaveDown.disabled = startNote <= MIN_START_NOTE;
    octaveUp.disabled = startNote >= MAX_START_NOTE;
  }

  function stopEverything() {
    input.reset();
    heldKeys.clear();
    state.releaseAll();
    engine.panic();
  }

  function shiftOctave(direction) {
    const next = startNote + direction * 12;
    if (next < MIN_START_NOTE || next > MAX_START_NOTE) return;
    stopEverything();
    startNote = next;
    updateOctaveUI();
    rebuildLayout();
  }

  octaveDown.addEventListener("click", () => shiftOctave(-1));
  octaveUp.addEventListener("click", () => shiftOctave(1));

  pedalButton.addEventListener("click", () => {
    const down = !state.pedalDown;
    state.setPedal(down);
    pedalButton.classList.toggle("active", down);
    pedalButton.setAttribute("aria-pressed", String(down));
  });

  volumeInput.addEventListener("input", (event) => {
    engine.setVolume(Number(event.target.value));
  });

  // 桌面端：键盘试弹
  window.addEventListener("keydown", (event) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    const offset = KEYBOARD_MAP[key];
    if (offset === undefined || heldKeys.has(key)) return;
    heldKeys.add(key);
    state.press(startNote + offset, 0.72);
    event.preventDefault();
  });

  window.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();
    const offset = KEYBOARD_MAP[key];
    if (offset === undefined) return;
    heldKeys.delete(key);
    state.release(startNote + offset);
  });

  window.addEventListener("blur", () => {
    heldKeys.forEach((key) => state.release(startNote + KEYBOARD_MAP[key]));
    heldKeys.clear();
  });

  // 切后台 / 来电会中断音频上下文，回来时先清空再等下一次手势恢复
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopEverything();
  });

  let resizeFrame = 0;
  function scheduleRebuild() {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      if (layout) stopEverything();
      rebuildLayout();
      updateOctaveUI();
    });
  }

  const coarsePointer = window.matchMedia("(pointer: coarse)");

  /** 移动端竖屏时强制旋转成横屏；桌面端不旋转，由 CSS 限制画框尺寸 */
  function syncOrientation() {
    const portrait = window.innerHeight > window.innerWidth;
    document.body.classList.toggle("landscape-forced", coarsePointer.matches && portrait);
  }

  if (window.ResizeObserver) {
    new ResizeObserver(scheduleRebuild).observe(stageWrap);
  }

  window.addEventListener("resize", () => {
    syncOrientation();
    scheduleRebuild();
  });
  window.addEventListener("orientationchange", () => {
    syncOrientation();
    scheduleRebuild();
  });

  syncOrientation();
  updateOctaveUI();
  rebuildLayout();
})();
