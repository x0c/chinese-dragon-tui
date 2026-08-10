#!/usr/bin/env python3
"""将像素龙图片压缩为适合 TUI 的方格点阵 RLE 数据。"""

import argparse
import json
from collections import Counter
from pathlib import Path

from PIL import Image


def color_hex(color):
    return "#{:02X}{:02X}{:02X}".format(*color)


def encode_row(row):
    runs = []
    current = row[0]
    count = 1
    for value in row[1:]:
        if value == current:
            count += 1
        else:
            runs.append([current, count])
            current = value
            count = 1
    runs.append([current, count])
    return runs


def main():
    parser = argparse.ArgumentParser(description="生成 TUI 方格点阵数据")
    parser.add_argument("source")
    parser.add_argument("--output", required=True)
    parser.add_argument("--preview", required=True)
    parser.add_argument("--width", type=int, default=256)
    parser.add_argument("--height", type=int, default=170)
    parser.add_argument("--colors", type=int, default=64)
    args = parser.parse_args()

    if args.width <= 0 or args.height <= 0 or args.colors < 2:
        raise ValueError("宽高必须为正数，调色板至少保留两种颜色")

    source = Image.open(args.source).convert("RGB")
    # 像素画必须以最近邻抽样，避免色块在缩小过程中混色。
    grid_image = source.resize((args.width, args.height), Image.Resampling.NEAREST)
    source_pixels = list(grid_image.get_flattened_data())
    foreground_positions = [
        position
        for position, color in enumerate(source_pixels)
        if not all(channel >= 244 for channel in color)
    ]
    foreground = [source_pixels[position] for position in foreground_positions]
    color_count = min(args.colors - 1, len(set(foreground)))
    foreground_image = Image.new("RGB", (len(foreground), 1))
    foreground_image.putdata(foreground)
    quantized = foreground_image.quantize(colors=color_count, method=Image.Quantize.MEDIANCUT)
    raw_palette = quantized.getpalette()
    quantized_pixels = list(quantized.get_flattened_data())
    frequencies = Counter(quantized_pixels)
    ordered = [index for index, _ in frequencies.most_common()]
    palette = [(255, 255, 255)] + [
        tuple(raw_palette[index * 3 : index * 3 + 3]) for index in ordered
    ]
    palette_indices = {index: position + 1 for position, index in enumerate(ordered)}

    rows = []
    grid = [0] * (args.width * args.height)
    for position, color_index in zip(foreground_positions, quantized_pixels):
        grid[position] = palette_indices[color_index]
    for y in range(args.height):
        start = y * args.width
        rows.append(grid[start : start + args.width])

    data = {
        "format": "tui-square-grid-rle/v1",
        "name": "中国龙像素点阵",
        "width": args.width,
        "height": args.height,
        "cellAspectRatio": 1,
        "backgroundIndex": 0,
        "palette": [color_hex(color) for color in palette],
        "encoding": "按行 RLE；每个二元数组为 [调色板索引, 连续格子数量]",
        "rows": [encode_row(row) for row in rows],
        "renderingHint": {
            "terminalGlyph": "▀",
            "terminalMode": "上半块前景色，下半块背景色",
            "terminalColumns": args.width,
            "terminalRows": args.height // 2,
        },
    }

    output_path = Path(args.output)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    preview = Image.new("RGB", (args.width, args.height))
    preview.putdata([palette[index] for row in rows for index in row])
    preview.resize((args.width * 8, args.height * 8), Image.Resampling.NEAREST).save(args.preview)


if __name__ == "__main__":
    main()
