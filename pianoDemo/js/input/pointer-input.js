/**
 * 多点触控输入
 * 只使用 Pointer Events，鼠标 / 触摸 / 手写笔共用一套逻辑；
 * 用 pointerId → note 映射支持多指同时按键与跨键滑奏。
 *
 * @param {HTMLElement} el 接收事件的元素（Canvas）
 * @param {object} handlers
 * @param {(x:number, y:number) => (number|null)} handlers.hitTest
 * @param {(event:PointerEvent) => {x:number, y:number}} [handlers.toLocal] 屏幕坐标转画布局部坐标
 * @param {(note:number, velocity:number) => void} handlers.noteOn
 * @param {(note:number) => void} handlers.noteOff
 */
function attachPianoInput(el, handlers) {
  /** pointerId → 当前所在音（移出键盘时为 null） */
  const pointers = new Map();

  function localPoint(event) {
    if (typeof handlers.toLocal === "function") return handlers.toLocal(event);
    const rect = el.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function noteAt(event) {
    const point = localPoint(event);
    return handlers.hitTest(point.x, point.y);
  }

  function velocityOf(event) {
    if (event.pointerType !== "touch") return 0.72;
    const pressure = event.pressure;
    // 部分设备不支持压力，pressure 恒为 0 或 0.5
    return pressure > 0 && pressure < 1 ? 0.35 + pressure * 0.65 : 0.72;
  }

  function onDown(event) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const note = noteAt(event);
    if (note === null) return;

    event.preventDefault();
    if (el.setPointerCapture) {
      try {
        el.setPointerCapture(event.pointerId);
      } catch (e) {
        /* 某些浏览器在指针已离开时抛错，忽略即可 */
      }
    }

    pointers.set(event.pointerId, note);
    handlers.noteOn(note, velocityOf(event));
  }

  function onMove(event) {
    if (!pointers.has(event.pointerId)) return;
    const current = pointers.get(event.pointerId);
    const note = noteAt(event);
    if (note === current) return;

    // 滑奏：离开旧键、进入新键，各自触发一次
    if (current !== null) handlers.noteOff(current);
    pointers.set(event.pointerId, note);
    if (note !== null) handlers.noteOn(note, velocityOf(event));
  }

  function onEnd(event) {
    if (!pointers.has(event.pointerId)) return;
    const note = pointers.get(event.pointerId);
    pointers.delete(event.pointerId);
    if (note !== null) handlers.noteOff(note);
  }

  el.addEventListener("pointerdown", onDown);
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", onEnd);
  el.addEventListener("pointercancel", onEnd);
  el.addEventListener("lostpointercapture", onEnd);
  el.addEventListener("contextmenu", (event) => event.preventDefault());

  return {
    /** 页面隐藏 / 横竖屏切换时清空所有指针，避免"卡住的音" */
    reset() {
      pointers.forEach((note, pointerId) => {
        if (note !== null) handlers.noteOff(note);
        void pointerId;
      });
      pointers.clear();
    },
  };
}
