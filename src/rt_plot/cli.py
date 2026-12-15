"""Command-line interface for `rt-plot` (`render`, `check`, `export-icons`)."""

from __future__ import annotations

import argparse
import shutil
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Sequence

from rt_plot.icons import export_icons_json
from rt_plot.model import load_map
from rt_plot.render_legend import render_legend_svg
from rt_plot.render_svg import has_rasterizer, rasterize_png, render_map_svg
from rt_plot.tokens import Tokens, load_tokens
from rt_plot.validate import validate_map


def _default_cartography_dir() -> Path:
    return Path(__file__).resolve().parents[2] / "cartography"


def _iter_map_files(maps_dir: Path, map_stem: str | None) -> list[Path]:
    if not maps_dir.exists():
        return []
    paths = sorted(maps_dir.glob("*.map.yaml"))
    if map_stem is None:
        return paths
    return [p for p in paths if p.name.replace(".map.yaml", "") == map_stem]


def _render_yaml_set(
    yaml_files: list[Path],
    svg_dir: Path,
    png_dir: Path,
    tokens: Tokens,
    svg_only: bool,
) -> None:
    svg_dir.mkdir(parents=True, exist_ok=True)
    if not svg_only:
        png_dir.mkdir(parents=True, exist_ok=True)

    for yaml_path in yaml_files:
        stem = yaml_path.name.replace(".map.yaml", "")
        spec = load_map(yaml_path, tokens)
        for theme, suffix in (("light", ""), ("dark", "-inverse")):
            svg_str = render_map_svg(spec, tokens, theme=theme)
            ET.fromstring(svg_str)
            svg_path = svg_dir / f"{stem}{suffix}.svg"
            svg_path.write_text(svg_str, encoding="utf-8")
            print(f"Wrote {svg_path.name} ({len(svg_str)} bytes)")
            if not svg_only:
                png_path = png_dir / f"{stem}{suffix}.png"
                rasterize_png(svg_path, png_path, width=1400)
                print(f"Rendered {png_path.name}")


def _cmd_render(args: argparse.Namespace) -> int:
    cart_dir: Path = args.cart_dir
    tokens = load_tokens(args.tokens)
    maps_dir = args.maps_dir or (cart_dir / "maps")
    examples_dir = cart_dir / "examples"
    svg_dir = args.svg_dir or (cart_dir / "svg")
    png_dir = args.png_dir or (cart_dir / "png")

    svg_dir.mkdir(parents=True, exist_ok=True)
    if not args.svg_only:
        if not has_rasterizer():
            raise RuntimeError("rsvg-convert (or Edge/Chrome) is required for PNG rasterization (or pass --svg-only).")
        png_dir.mkdir(parents=True, exist_ok=True)

    export_icons_json(cart_dir / "icons.json")

    if args.map is None or args.map == "rt-cartography-legend":
        for theme, suffix in (("light", ""), ("dark", "-inverse")):
            svg_str = render_legend_svg(tokens, theme=theme)
            ET.fromstring(svg_str)
            svg_path = svg_dir / f"rt-cartography-legend{suffix}.svg"
            svg_path.write_text(svg_str, encoding="utf-8")
            print(f"Wrote {svg_path.name} ({len(svg_str)} bytes)")
            if not args.svg_only:
                png_path = png_dir / f"rt-cartography-legend{suffix}.png"
                rasterize_png(svg_path, png_path, width=1400)
                print(f"Rendered {png_path.name}")

    _render_yaml_set(_iter_map_files(maps_dir, args.map), svg_dir, png_dir, tokens, args.svg_only)
    if args.maps_dir is None and examples_dir.exists():
        _render_yaml_set(
            _iter_map_files(examples_dir, args.map),
            svg_dir / "examples",
            png_dir / "examples",
            tokens,
            args.svg_only,
        )

    return 0


def _cmd_check(args: argparse.Namespace) -> int:
    cart_dir: Path = args.cart_dir
    tokens: Tokens = load_tokens(args.tokens)
    maps_dir = args.maps_dir or (cart_dir / "maps")
    map_files = _iter_map_files(maps_dir, args.map)
    if args.maps_dir is None and (cart_dir / "examples").exists():
        map_files = [*map_files, *_iter_map_files(cart_dir / "examples", args.map)]

    if not map_files:
        print(f"No matching *.map.yaml files found in {maps_dir}", file=sys.stderr)
        return 2

    total_errors = 0
    total_warnings = 0
    for yaml_path in map_files:
        stem = yaml_path.name.replace(".map.yaml", "")
        spec = load_map(yaml_path, tokens)
        report = validate_map(spec, tokens)
        n_err = len(report.errors)
        n_warn = len(report.warnings)
        total_errors += n_err
        total_warnings += n_warn
        status = "PASS" if report.strict_ok else ("WARN" if report.ok else "FAIL")
        print(f"[{status}] {stem}: {n_err} errors, {n_warn} warnings")
        for issue in report.issues:
            print(f"       - ({issue.severity}/{issue.code}) {issue.message}")

    if total_errors > 0 or (args.strict and total_warnings > 0):
        return 1
    return 0


def _cmd_export_icons(args: argparse.Namespace) -> int:
    out_path = args.out or (args.cart_dir / "icons.json")
    export_icons_json(out_path)
    print(f"Wrote {out_path}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="rt-plot",
        description="Render and validate 60-degree Hex-Lace Transit Cartography maps.",
    )
    default_cart = _default_cartography_dir()
    sub = parser.add_subparsers(dest="command", required=True)

    p_render = sub.add_parser("render", help="Render SVG and PNG outputs.")
    p_render.add_argument("--cart-dir", type=Path, default=default_cart, help="Cartography directory.")
    p_render.add_argument("--tokens", type=Path, default=None, help="Path to tokens.json.")
    p_render.add_argument("--maps-dir", type=Path, default=None, help="Directory of *.map.yaml files.")
    p_render.add_argument("--svg-dir", type=Path, default=None, help="Output SVG directory.")
    p_render.add_argument("--png-dir", type=Path, default=None, help="Output PNG directory.")
    p_render.add_argument("--map", default=None, help="Render only a specific map stem.")
    p_render.add_argument("--svg-only", action="store_true", help="Skip PNG rasterization.")
    p_render.set_defaults(func=_cmd_render)

    p_check = sub.add_parser("check", help="Validate maps for lattice angles, crossings, and label overlaps.")
    p_check.add_argument("--cart-dir", type=Path, default=default_cart, help="Cartography directory.")
    p_check.add_argument("--tokens", type=Path, default=None, help="Path to tokens.json.")
    p_check.add_argument("--maps-dir", type=Path, default=None, help="Directory of *.map.yaml files.")
    p_check.add_argument("--map", default=None, help="Check only a specific map stem.")
    p_check.add_argument("--strict", action="store_true", help="Exit non-zero on warnings as well as errors.")
    p_check.set_defaults(func=_cmd_check)

    p_icons = sub.add_parser("export-icons", help="Export normalized station icons JSON.")
    p_icons.add_argument("--cart-dir", type=Path, default=default_cart, help="Cartography directory.")
    p_icons.add_argument("--out", type=Path, default=None, help="Target JSON file path.")
    p_icons.set_defaults(func=_cmd_export_icons)

    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    return int(args.func(args))


if __name__ == "__main__":
    raise SystemExit(main())
