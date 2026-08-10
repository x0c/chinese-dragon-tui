#!/usr/bin/env node
/** 在支持 24 位色的终端中显示中国龙方格点阵。 */
import { readFileSync } from 'node:fs';

const RESET = '\x1b[0m';
const CLEAR = '\x1b[2J\x1b[H';
const HORIZONTAL_CORRECTION = 1.25;
const args = new Set(process.argv.slice(2));
const allowedArgs = new Set(['--help', '--json', '--render', '--status']);

function envelope(ok, data = null, error = null, meta = {}) {
  return JSON.stringify({ ok, data, error, meta });
}

function fail(code, message, exitCode = 1) {
  const body = envelope(false, null, { code, message }, { version: 1 });
  process.stdout.write(`${body}\n`);
  process.exit(exitCode);
}

function showHelp() {
  process.stdout.write(`中国龙方格点阵 TUI\n\n用法：dragon-tui [--render | --status | --json]\n\n默认：在交互终端进入全屏预览，按 q 或 Esc 退出。\n--render：直接输出彩色画面，不进入全屏。\n--status：显示资源信息。\n--json：输出机器可读的资源信息。\n`);
}

if ([...args].some((arg) => !allowedArgs.has(arg)) || args.size > 1) {
  fail('invalid_arguments', '参数无效，请使用 --help 查看用法。', 2);
}
if (args.has('--help')) {
  showHelp();
  process.exit(0);
}

let source;
try {
  source = JSON.parse(readFileSync(new URL('./dragon-grid.json', import.meta.url), 'utf8'));
} catch {
  fail('asset_unavailable', '无法读取中国龙点阵数据。');
}
if (source.format !== 'tui-square-grid-rle/v1') {
  fail('unsupported_format', '中国龙点阵数据格式不受支持。');
}

let grid;
try {
  grid = source.rows.map((runs) => {
    const row = [];
    for (const [colorIndex, length] of runs) {
      if (!Number.isInteger(colorIndex) || !Number.isInteger(length) || length < 1 || colorIndex < 0 || colorIndex >= source.palette.length) {
        throw new Error('invalid_grid');
      }
      row.push(...Array(length).fill(colorIndex));
    }
    if (row.length !== source.width) throw new Error('invalid_width');
    return row;
  });
  if (grid.length !== source.height) throw new Error('invalid_height');
} catch {
  fail('invalid_asset', '中国龙点阵数据不完整。');
}

const status = {
  name: source.name,
  width: source.width,
  height: source.height,
  paletteColors: source.palette.length,
  terminalGlyph: source.renderingHint.terminalGlyph,
  horizontalCorrection: HORIZONTAL_CORRECTION,
};
if (args.has('--json')) {
  process.stdout.write(`${envelope(true, status, null, { version: 1 })}\n`);
  process.exit(0);
}
if (args.has('--status')) {
  process.stdout.write(`中国龙点阵：${status.width}×${status.height}，${status.paletteColors} 色，横向校正 ${HORIZONTAL_CORRECTION}×，使用 ${status.terminalGlyph} 渲染。\n`);
  process.exit(0);
}

function ansiColor(colorIndex, background) {
  const hex = source.palette[colorIndex];
  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  return `\x1b[${background ? 48 : 38};2;${red};${green};${blue}m`;
}

function dimensions() {
  const columns = process.stdout.columns ?? 80;
  const rows = process.stdout.rows ?? 24;
  const availableColumns = columns - 2;
  const availableLogicalRows = Math.max(2, (rows - 3) * 2);
  const scale = Math.min(
    1,
    availableColumns / (source.width * HORIZONTAL_CORRECTION),
    availableLogicalRows / source.height,
  );
  const width = Math.max(1, Math.floor(source.width * scale * HORIZONTAL_CORRECTION));
  const height = Math.max(2, Math.floor(source.height * scale / 2) * 2);
  return { columns, rows, width, height };
}

function renderArt(width, height) {
  const lines = [];
  for (let y = 0; y < height; y += 2) {
    let line = '';
    let foreground = -1;
    let background = -1;
    const topY = Math.min(source.height - 1, Math.floor((y + 0.5) * source.height / height));
    const bottomY = Math.min(source.height - 1, Math.floor((y + 1.5) * source.height / height));
    for (let x = 0; x < width; x += 1) {
      const sourceX = Math.min(source.width - 1, Math.floor((x + 0.5) * source.width / width));
      const top = grid[topY][sourceX];
      const bottom = grid[bottomY][sourceX];
      if (top !== foreground) {
        line += ansiColor(top, false);
        foreground = top;
      }
      if (bottom !== background) {
        line += ansiColor(bottom, true);
        background = bottom;
      }
      line += '▀';
    }
    lines.push(`${line}${RESET}`);
  }
  return lines.join('\n');
}

function render(interactive) {
  const { columns, rows, width, height } = dimensions();
  if (columns < 30 || rows < 10) {
    process.stdout.write(`${CLEAR}${RESET}终端窗口太小，请至少调整为 30 列 × 10 行。\n`);
    return;
  }
  const title = ` 中国龙方格点阵 · ${source.width}×${source.height} · 当前 ${width}×${height} · 横向校正 ${HORIZONTAL_CORRECTION}× · q / Esc 退出 `;
  const left = Math.max(0, Math.floor((columns - width) / 2));
  const padding = ' '.repeat(left);
  const art = renderArt(width, height).split('\n').map((line) => `${padding}${line}`).join('\n');
  const footer = interactive ? ' 终端尺寸变化会自动缩放；按 q 或 Esc 退出。' : '';
  process.stdout.write(`${CLEAR}${RESET}${title}\n${art}\n${footer}${RESET}`);
}

if (args.has('--render')) {
  const { width, height } = dimensions();
  process.stdout.write(`${renderArt(width, height)}\n`);
  process.exit(0);
}
if (!process.stdout.isTTY) {
  process.stdout.write(`${envelope(true, status, null, { version: 1, interactive: false })}\n`);
  process.exit(0);
}

let restored = false;
function restore() {
  if (restored) return;
  restored = true;
  process.stdin.setRawMode?.(false);
  process.stdout.write(`\x1b[?25h\x1b[?1049l${RESET}`);
}

process.stdout.write('\x1b[?1049h\x1b[?25l');
process.stdin.setRawMode(true);
process.stdin.resume();
render(true);
process.stdin.on('data', (chunk) => {
  const key = chunk.toString('utf8');
  if (key === 'q' || key === 'Q' || key === '\u001b' || key === '\u0003') {
    restore();
    process.exit(0);
  }
});
process.stdout.on('resize', () => render(true));
process.on('SIGINT', () => {
  restore();
  process.exit(130);
});
process.on('exit', restore);
