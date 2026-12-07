"""Unit and integration tests for `rt-plot` (`rt-linkmap/v1`)."""

from __future__ import annotations

import math
import sys
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

import yaml

ROOT_DIR = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT_DIR / "src"
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from rt_plot.lattice import (
    OrientedBox,
    build_filleted_path,
    circle_intersects_obb,
    clip_half_planes,
    hex_to_px,
    is_lattice_angle,
    obbs_intersect,
    parse_lane_spec,
    parse_length,
    segment_intersects_obb,
    segments_intersect,
    step_compass,
    trim_polyline_to_hexes,
)
from rt_plot.model import _UniqueKeyLoader, load_map, parse_map_dict
from rt_plot.render_legend import render_legend_svg
from rt_plot.render_svg import render_map_svg
from rt_plot.tokens import load_tokens
from rt_plot.validate import validate_map


class LatticeGeometryTests(unittest.TestCase):
    def test_odd_r_exact_lattice_angles_and_compass_steps(self) -> None:
        r = 26.0
        p0 = hex_to_px(0, 0, r)
        p1 = hex_to_px(4, 0, r)
        self.assertTrue(is_lattice_angle(p1[0] - p0[0], p1[1] - p0[1]))
        p2 = hex_to_px(0, 2, r)
        self.assertAlmostEqual(p0[0], p2[0], places=6)
        self.assertTrue(is_lattice_angle(p2[0] - p0[0], p2[1] - p0[1]))

        # Compass steps from (0, 4) -> 4NE -> (2, 0) at exact -60°
        c_ne = step_compass(0, 4, "NE", 4)
        self.assertEqual(c_ne, (2.0, 0.0))
        px0 = hex_to_px(0, 4, r)
        px_ne = hex_to_px(*c_ne, r)
        ang = math.degrees(math.atan2(px_ne[1] - px0[1], px_ne[0] - px0[0]))
        self.assertAlmostEqual(ang, -60.0, places=5)

        # Vertical jump 1S = +2 rows
        self.assertEqual(step_compass(3, 2, "S", 2), (3.0, 6.0))
        self.assertFalse(is_lattice_angle(100.0, 23.0))

    def test_units_and_lane_slots(self) -> None:
        dx = math.sqrt(3) * 26.0
        self.assertAlmostEqual(parse_length("38px", dx), 38.0)
        self.assertAlmostEqual(parse_length("1dx", dx), dx)
        self.assertAlmostEqual(parse_length(0.5, dx), 0.5 * dx)
        self.assertAlmostEqual(parse_lane_spec("1/2"), -0.9)
        self.assertAlmostEqual(parse_lane_spec("2/2"), 0.9)
        self.assertAlmostEqual(parse_lane_spec("2/3"), 0.0)

    def test_trim_polyline_to_hex_rims(self) -> None:
        src = (0.0, 0.0)
        tgt = (180.0, 0.0)
        pts = trim_polyline_to_hexes([src, tgt], src, 18.5, tgt, 18.5)
        self.assertEqual(len(pts), 2)
        expected_x_offset = 18.5 * math.cos(math.radians(30))
        self.assertAlmostEqual(pts[0][0], expected_x_offset, delta=0.1)
        self.assertAlmostEqual(pts[1][0], 180.0 - expected_x_offset, delta=0.1)

    def test_filleted_path_spans(self) -> None:
        d, spans = build_filleted_path([(0.0, 0.0), (100.0, 0.0), (150.0, 86.6)], fillet_r=14.0)
        self.assertIn("Q ", d)
        self.assertEqual(len(spans), 2)

    def test_clip_half_planes_hexagon(self) -> None:
        planes = [
            ("E", (1.0, 0.0), 40.0),
            ("SE", (0.5, math.sqrt(3) / 2), 40.0),
            ("SW", (-0.5, math.sqrt(3) / 2), 40.0),
            ("W", (-1.0, 0.0), 40.0),
            ("NW", (-0.5, -math.sqrt(3) / 2), 40.0),
            ("NE", (0.5, -math.sqrt(3) / 2), 40.0),
        ]
        pts, edge_map = clip_half_planes(planes)
        self.assertEqual(len(pts), 6)
        self.assertEqual(set(edge_map.keys()), {"E", "SE", "SW", "W", "NW", "NE"})

    def test_intersection_and_obb_primitives(self) -> None:
        hit = segments_intersect((0.0, 0.0), (100.0, 100.0), (0.0, 100.0), (100.0, 0.0))
        self.assertIsNotNone(hit)
        self.assertAlmostEqual(hit[0], 50.0, places=4)
        self.assertIsNone(segments_intersect((0.0, 0.0), (100.0, 0.0), (0.0, 20.0), (100.0, 20.0)))

        box = OrientedBox(cx=50.0, cy=50.0, half_w=20.0, half_h=8.0, angle_deg=0.0)
        self.assertTrue(segment_intersects_obb((50.0, 0.0), (50.0, 100.0), box))
        self.assertFalse(segment_intersects_obb((0.0, 0.0), (0.0, 100.0), box))
        self.assertTrue(circle_intersects_obb(50.0, 60.0, 5.0, box))
        self.assertFalse(circle_intersects_obb(50.0, 75.0, 5.0, box))

        box2 = OrientedBox(cx=65.0, cy=52.0, half_w=10.0, half_h=6.0, angle_deg=30.0)
        self.assertTrue(obbs_intersect(box, box2))


class ModelAndValidatorTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tokens = load_tokens()

    def test_duplicate_keys_rejected_across_nodes_zones_edges(self) -> None:
        dup_yaml = """
schema: rt-linkmap/v1
id: dup
title: Dup
nodes:
  a: { at: [0, 0], type: resource }
edges:
  a->a: rel/self
  a->a: rel/profile
"""
        with self.assertRaises(ValueError):
            yaml.load(dup_yaml, Loader=_UniqueKeyLoader)

    def test_modifiers_route_dollar_and_auto_pair_lanes(self) -> None:
        spec = parse_map_dict(
            {
                "schema": "rt-linkmap/v1",
                "id": "dsl-test",
                "title": "DSL Test",
                "layout": {"spacing": 1.1, "text_scale": 1.1, "margin": "1dx"},
                "nodes": {
                    "a": {"at": [0, 4], "type": "concept+", "label": {"text": "<a>", "pos": "W"}},
                    "b": {"at": [6, 0], "type": "representation-", "label": {"text": "<b>", "pos": "E"}},
                },
                "edges": {
                    "a->b": [
                        {"type": "rel/alternate?", "route": ["4NE", "$", "4E"], "params": "type=text/html"},
                        {"type": "redirect-", "label": "«no more»"},
                    ],
                    "b->a": {"type": "rel/self", "route": ["$", "4W"]},
                },
            },
            self.tokens,
        )
        self.assertEqual(spec.stations["a"].style, "hub")
        self.assertEqual(spec.stations["b"].style, "deprecated")
        self.assertEqual(spec.threads[0].family, "conneg")
        self.assertEqual(spec.threads[0].style, "inferred")
        self.assertEqual(spec.threads[0].label_seg, 1)
        self.assertEqual(spec.threads[0].label, "rel=alternate;\ntype=text/html")
        self.assertEqual(spec.threads[1].family, "deprecated")
        self.assertEqual(spec.threads[1].style, "deprecated")

    def test_corridor_bundler_handles_fanout(self) -> None:
        spec = parse_map_dict(
            {
                "id": "fanout",
                "title": "Fanout",
                "nodes": {
                    "api": {"at": [0, 4], "type": "api+"},
                    "d1": {"at": [4, 0], "type": "metadata"},
                    "d2": {"at": [6, 2], "type": "metadata"},
                },
                "edges": {
                    "api->d1": {"type": "rel/service-desc", "route": ["2E", "$"]},
                    "api->d2": {"type": "rel/service-doc", "route": ["5E", "$"]},
                },
            },
            self.tokens,
        )
        # Shorter trunk (2E) peeling NE (left of E) gets negative lane, longer (5E) gets positive
        self.assertLess(spec.threads[0].lane, spec.threads[1].lane)

    def test_validator_catches_crossing_off_lattice_and_overlap(self) -> None:
        spec_cross = parse_map_dict(
            {
                "id": "cross",
                "title": "Cross",
                "nodes": {
                    "a": {"at": [0, 0], "type": "resource"},
                    "b": {"at": [4, 2], "type": "resource"},
                    "c": {"at": [4, 0], "type": "resource"},
                    "d": {"at": [0, 2], "type": "resource"},
                },
                "edges": {
                    "a->b": "rel/profile",
                    "c->d": "rel/cite-as",
                },
            },
            self.tokens,
        )
        rep = validate_map(spec_cross, self.tokens)
        codes = {i.code for i in rep.issues}
        self.assertIn("off_lattice", codes)
        self.assertIn("crossing", codes)

        spec_lbl = parse_map_dict(
            {
                "id": "lbl-overlap",
                "title": "Label Overlap",
                "nodes": {
                    "a": {"at": [0, 0], "type": "resource", "label": {"text": "<very-long-overlapping-uri>", "pos": "E"}},
                    "b": {"at": [4, 0], "type": "profile", "label": {"text": "<profile>", "pos": "E"}},
                },
                "edges": {
                    "a->b": "rel/profile",
                },
            },
            self.tokens,
        )
        rep_lbl = validate_map(spec_lbl, self.tokens)
        self.assertIn("label_overlap", {i.code for i in rep_lbl.issues})


class CanonicalMapsIntegrationTests(unittest.TestCase):
    def test_all_pattern_maps_and_examples_pass_strict_and_render_valid_svg(self) -> None:
        tokens = load_tokens()
        pattern_files = sorted((ROOT_DIR / "cartography" / "maps").glob("*.map.yaml"))
        example_files = sorted((ROOT_DIR / "cartography" / "examples").glob("*.map.yaml"))
        self.assertEqual(len(pattern_files), 9)
        self.assertEqual(len(example_files), 3)

        for yaml_path in [*pattern_files, *example_files]:
            with self.subTest(map=yaml_path.name):
                spec = load_map(yaml_path, tokens)
                report = validate_map(spec, tokens)
                self.assertTrue(
                    report.strict_ok,
                    msg=f"{yaml_path.name} failed strict check:\n"
                    + "\n".join(f"  [{i.code}] {i.message}" for i in report.issues),
                )
                for theme in ("light", "dark"):
                    svg_str = render_map_svg(spec, tokens, theme=theme, layout=report.layout)
                    root = ET.fromstring(svg_str)
                    self.assertTrue(root.tag.endswith("svg"))

    def test_legend_renders_valid_svg(self) -> None:
        tokens = load_tokens()
        for theme in ("light", "dark"):
            svg_str = render_legend_svg(tokens, theme=theme)
            root = ET.fromstring(svg_str)
            self.assertTrue(root.tag.endswith("svg"))


if __name__ == "__main__":
    unittest.main()
