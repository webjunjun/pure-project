/**
 * Canvas 键盘渲染
 * 只在状态变化时重绘一帧，静止时不跑 rAF（省电、防发热）。
 * 高分屏按 devicePixelRatio 放大，但上限 2，避免 3x 屏填充率翻倍。
 *
 * @param {HTMLCanvasElement} canvas
 */
function createKeyboardRenderer(canvas) {
  const ctx = canvas.getContext("2d");
  let cssWidth = 0;
  let cssHeight = 0;

  /** 支持四角独立圆角，兼容不支持 roundRect 的浏览器 */
  function roundRect(x, y, width, height, radii) {
    const [tl, tr, br, bl] = radii;
    ctx.beginPath();
    ctx.moveTo(x + tl, y);
    ctx.lineTo(x + width - tr, y);
    ctx.arcTo(x + width, y, x + width, y + tr, tr);
    ctx.lineTo(x + width, y + height - br);
    ctx.arcTo(x + width, y + height, x + width - br, y + height, br);
    ctx.lineTo(x + bl, y + height);
    ctx.arcTo(x, y + height, x, y + height - bl, bl);
    ctx.lineTo(x, y + tl);
    ctx.arcTo(x, y, x + tl, y, tl);
    ctx.closePath();
  }

  function resize(width, height) {
    cssWidth = Math.max(1, width);
    cssHeight = Math.max(1, height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawWhiteKey(key, pressed, sustained) {
    const sink = pressed ? 2 : 0;
    const x = key.x + 1;
    const y = key.y + sink;
    const width = key.width - 2;
    const height = key.height - sink;

    const gradient = ctx.createLinearGradient(0, y, 0, y + height);
    if (pressed) {
      gradient.addColorStop(0, "#e8f4ff");
      gradient.addColorStop(0.45, "#a9d2f8");
      gradient.addColorStop(1, "#6fa9e6");
    } else {
      gradient.addColorStop(0, "#ffffff");
      gradient.addColorStop(0.68, "#f2f6fa");
      gradient.addColorStop(1, "#dde5ee");
    }

    roundRect(x, y, width, height, [0, 0, 6, 6]);
    ctx.fillStyle = gradient;
    ctx.fill();

    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(15, 23, 42, 0.24)";
    ctx.stroke();

    if (!pressed && sustained) {
      const barWidth = Math.max(6, width * 0.42);
      ctx.fillStyle = "#38bdf8";
      roundRect(x + width / 2 - barWidth / 2, y + height - 6, barWidth, 3, [2, 2, 2, 2]);
      ctx.fill();
    }

    if (key.note % 12 === 0) {
      ctx.fillStyle = pressed ? "#1d4ed8" : "#94a3b8";
      ctx.font = "500 10px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(midiToName(key.note), x + width / 2, y + height - 8);
    }
  }

  function drawBlackKey(key, pressed, sustained) {
    const sink = pressed ? 1 : 0;
    const x = key.x;
    const y = key.y + sink;
    const width = key.width;
    const height = key.height - sink;

    const gradient = ctx.createLinearGradient(0, y, 0, y + height);
    if (pressed) {
      gradient.addColorStop(0, "#64748b");
      gradient.addColorStop(0.6, "#334155");
      gradient.addColorStop(1, "#1e293b");
    } else {
      gradient.addColorStop(0, "#3b4a5f");
      gradient.addColorStop(0.55, "#1e293b");
      gradient.addColorStop(1, "#0b1220");
    }

    ctx.save();
    ctx.shadowColor = "rgba(2, 6, 23, 0.55)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 3;
    roundRect(x, y, width, height, [0, 0, 5, 5]);
    ctx.fillStyle = gradient;
    ctx.fill();
    ctx.restore();

    if (pressed) {
      ctx.fillStyle = "rgba(56, 189, 248, 0.7)";
      roundRect(x + width * 0.2, y + height - 5, width * 0.6, 2.5, [2, 2, 2, 2]);
      ctx.fill();
    } else if (sustained) {
      ctx.fillStyle = "rgba(56, 189, 248, 0.45)";
      roundRect(x + width * 0.2, y + height - 5, width * 0.6, 2.5, [2, 2, 2, 2]);
      ctx.fill();
    }
  }

  /**
   * @param {object} layout createKeyboardLayout 的返回值
   * @param {{pressed:Set<number>, sustained:Set<number>}} state
   */
  function draw(layout, state) {
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const backdrop = ctx.createLinearGradient(0, 0, 0, cssHeight);
    backdrop.addColorStop(0, "#111c2e");
    backdrop.addColorStop(1, "#0b1220");
    ctx.fillStyle = backdrop;
    ctx.fillRect(0, 0, cssWidth, cssHeight);

    layout.whites.forEach((key) => {
      drawWhiteKey(key, state.pressed.has(key.note), state.sustained.has(key.note));
    });

    layout.blacks.forEach((key) => {
      drawBlackKey(key, state.pressed.has(key.note), state.sustained.has(key.note));
    });

    // 顶部阴影：明确键面与上盖的分界
    const topShade = ctx.createLinearGradient(0, 0, 0, 16);
    topShade.addColorStop(0, "rgba(2, 6, 23, 0.55)");
    topShade.addColorStop(1, "rgba(2, 6, 23, 0)");
    ctx.fillStyle = topShade;
    ctx.fillRect(0, 0, cssWidth, 16);
  }

  return { resize, draw, get width() { return cssWidth; }, get height() { return cssHeight; } };
}
