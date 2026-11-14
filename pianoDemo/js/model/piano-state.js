/**
 * 钢琴按键状态
 * 负责"按下 / 抬起 / 踏板延音"的语义，不关心键画在哪、声音怎么发。
 * 渲染只读快照，音频只收 noteOn / noteOff。
 *
 * @param {object} handlers
 * @param {(note:number, velocity:number) => void} handlers.noteOn
 * @param {(note:number) => void} handlers.noteOff
 */
function createPianoState(handlers = {}) {
  /** note → 按下该键的手指数（两指按同一个键时不会互相干扰） */
  const pressed = new Map();
  /** 踏板踩下期间抬起、但仍在发声的音 */
  const sustained = new Set();
  let pedal = false;
  const listeners = new Set();

  function snapshot() {
    return {
      pressed: new Set(pressed.keys()),
      sustained: new Set(sustained),
      pedal,
    };
  }

  function emit() {
    if (!listeners.size) return;
    const state = snapshot();
    listeners.forEach((listener) => listener(state));
  }

  function noteOn(note, velocity) {
    if (typeof handlers.noteOn === "function") handlers.noteOn(note, velocity);
  }

  function noteOff(note) {
    if (typeof handlers.noteOff === "function") handlers.noteOff(note);
  }

  function press(note, velocity = 0.72) {
    const count = pressed.get(note) || 0;
    pressed.set(note, count + 1);
    if (count > 0) return;

    // 踏板延音中的音被再次弹响：先止住旧声部，再重新起音
    if (sustained.has(note)) {
      sustained.delete(note);
      noteOff(note);
    }
    noteOn(note, velocity);
    emit();
  }

  function release(note) {
    const count = pressed.get(note);
    if (!count) return;
    if (count > 1) {
      pressed.set(note, count - 1);
      return;
    }

    pressed.delete(note);
    if (pedal) {
      sustained.add(note);
    } else {
      noteOff(note);
    }
    emit();
  }

  function setPedal(down) {
    down = !!down;
    if (pedal === down) return;
    pedal = down;

    if (!pedal) {
      sustained.forEach(noteOff);
      sustained.clear();
    }
    emit();
  }

  function releaseAll() {
    const notes = new Set(pressed.keys());
    sustained.forEach((note) => notes.add(note));
    pressed.clear();
    sustained.clear();
    notes.forEach(noteOff);
    emit();
  }

  function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    press,
    release,
    setPedal,
    releaseAll,
    onChange,
    snapshot,
    get pedalDown() {
      return pedal;
    },
  };
}
