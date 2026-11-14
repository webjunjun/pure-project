/**
 * 键盘几何布局与命中测试
 * 用纯几何计算代替 DOM 元素查询：Canvas 上没有可点的节点，
 * 且 pointer capture 下 elementFromPoint 结果不可靠。
 */

const WHITE_SEMITONES = [0, 2, 4, 5, 7, 9, 11];
/** 这些音级右侧存在黑键（E、B 之后没有） */
const BLACK_AFTER_PITCH_CLASS = [0, 2, 5, 7, 9];
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const pitchClassOf = (midi) => ((midi % 12) + 12) % 12;

/** MIDI 音高 → 科学音高记号（60 → C4） */
function midiToName(midi) {
  return NOTE_NAMES[pitchClassOf(midi)] + (Math.floor(midi / 12) - 1);
}

/**
 * 根据可用宽度决定白键数量。
 * 单键低于 35px 时多点触控命中率明显下降，宁可少显示几个键。
 */
function computeWhiteCount(width) {
  return Math.max(7, Math.min(21, Math.floor(width / 35)));
}

/**
 * 生成一个八度内的键盘布局
 * @param {object} options
 * @param {number} options.width 键盘宽度（CSS 像素）
 * @param {number} options.height 键盘高度（CSS 像素）
 * @param {number} options.startNote 起始音（必须是白键，通常为 C）
 * @param {number} options.whiteCount 白键数量
 */
function createKeyboardLayout({ width, height, startNote, whiteCount }) {
  const whiteWidth = width / whiteCount;
  const blackWidth = whiteWidth * 0.62;
  const blackHeight = height * 0.62;

  const whites = [];
  const blacks = [];

  let note = startNote;
  for (let i = 0; i < whiteCount; i++) {
    const x = i * whiteWidth;
    whites.push({ note, x, y: 0, width: whiteWidth, height });

    const pc = pitchClassOf(note);
    if (BLACK_AFTER_PITCH_CLASS.indexOf(pc) !== -1 && i < whiteCount - 1) {
      blacks.push({
        note: note + 1,
        x: x + whiteWidth - blackWidth / 2,
        y: 0,
        width: blackWidth,
        height: blackHeight,
      });
    }

    // 白键序列：E、B 之后只进 1 个半音，其余进 2 个
    note += pc === 4 || pc === 11 ? 1 : 2;
  }

  return {
    width,
    height,
    startNote,
    endNote: note - 1,
    whites,
    blacks,
    whiteWidth,
    blackWidth,
    blackHeight,
  };
}

/**
 * 命中测试：黑键优先。黑键叠在白键之上，顺序反了会出现"按黑键发白键音"。
 * @returns {number|null} MIDI 音高
 */
function hitTestKey(layout, x, y) {
  for (let i = 0; i < layout.blacks.length; i++) {
    const key = layout.blacks[i];
    if (x >= key.x && x <= key.x + key.width && y >= key.y && y <= key.y + key.height) {
      return key.note;
    }
  }
  for (let i = 0; i < layout.whites.length; i++) {
    const key = layout.whites[i];
    if (x >= key.x && x <= key.x + key.width && y >= 0 && y <= key.height) {
      return key.note;
    }
  }
  return null;
}
