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
    offset_polyline_endpoints,
    parse_lane_endpoints,
    parse_lane_spec,
    parse_length,
    segment_intersects_obb,
    segments_intersect,
    step_compass,
    trim_polyline_to_hexes,
)
from rt_plot import (
    extend_icons,
    merge_tokens,
    serialize_map_yaml,
)
from rt_plot.model import _UniqueKeyLoader, load_map, parse_map_dict
from rt_plot.render_legend import render_legend_svg
from rt_plot.render_svg import has_rasterizer, render_map_svg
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
        self.assertEqual(parse_lane_endpoints("1/3"), (-0.75, -0.75))
        self.assertEqual(parse_lane_endpoints(0.5), (0.5, 0.5))
        self.assertEqual(parse_lane_endpoints({"at-start": "1/3", "at-end": "1/1"}), (-0.75, 0.0))
        self.assertEqual(parse_lane_endpoints({"at-start": "1/3"}), (-0.75, 0.0))
        self.assertEqual(parse_lane_endpoints({"at-end": "2/2"}), (0.0, 0.9))
        self.assertEqual(parse_lane_endpoints({"at-start": None, "at-end": None}), (0.0, 0.0))
        with self.assertRaises(ValueError):
            parse_lane_endpoints({"at-middle": "1/2"})

    def test_split_endpoint_offsets_stay_on_lattice(self) -> None:
        r = 26.0
        # Multi-segment E -> SE -> E fan-out (depart at slot, arrive centered)
        p0, p1, p2, p3 = (
            hex_to_px(0, 4, r),
            hex_to_px(1, 4, r),
            hex_to_px(2, 6, r),
            hex_to_px(5, 6, r),
        )
        out_fan, jog_fan = offset_polyline_endpoints([p0, p1, p2, p3], 7.125, 0.0)
        self.assertIsNone(jog_fan)
        self.assertEqual(out_fan[-1], p3)
        self.assertNotEqual(out_fan[0], p0)
        # Middle SE segment stays shifted by off_start until the final corner transition
        se_dx, se_dy = p2[0] - p1[0], p2[1] - p1[1]
        se_len = math.hypot(se_dx, se_dy)
        se_nx, se_ny = -se_dy / se_len, se_dx / se_len
        self.assertAlmostEqual(
            (out_fan[1][0] - p1[0]) * se_nx + (out_fan[1][1] - p1[1]) * se_ny,
            7.125,
            places=5,
        )
        for a, b in zip(out_fan, out_fan[1:]):
            self.assertTrue(is_lattice_angle(b[0] - a[0], b[1] - a[1]))

        # Multi-segment fan-in (depart centered, arrive offset)
        out_in, jog_in = offset_polyline_endpoints([p0, p1, p2, p3], 0.0, -7.125)
        self.assertIsNone(jog_in)
        self.assertEqual(out_in[0], p0)
        self.assertNotEqual(out_in[-1], p3)
        self.assertAlmostEqual(
            (out_in[1][0] - p1[0]) * se_nx + (out_in[1][1] - p1[1]) * se_ny,
            -7.125,
            places=5,
        )
        for a, b in zip(out_in, out_in[1:]):
            self.assertTrue(is_lattice_angle(b[0] - a[0], b[1] - a[1]))

        # Straight single-segment edges along E, NE, and S with centered arrival
        straight_cases = [
            (hex_to_px(0, 4, r), hex_to_px(6, 4, r)),
            (hex_to_px(0, 4, r), hex_to_px(*step_compass(0, 4, "NE", 4), r)),
            (hex_to_px(0, 0, r), hex_to_px(0, 6, r)),
        ]
        for sa, sb in straight_cases:
            out_s, jog_s = offset_polyline_endpoints([sa, sb], -7.125, 0.0)
            self.assertEqual(jog_s, 1)
            self.assertEqual(len(out_s), 4)
            self.assertNotEqual(out_s[0], sa)
            self.assertAlmostEqual(out_s[-1][0], sb[0], places=6)
            self.assertAlmostEqual(out_s[-1][1], sb[1], places=6)
            for a, b in zip(out_s, out_s[1:]):
                self.assertTrue(is_lattice_angle(b[0] - a[0], b[1] - a[1]))

        # 4-track 2E -> SE corridor bundle (1/4 collinear + 2/4..4/4 turning) has zero crossings
        tokens = load_tokens()
        bundle_spec = parse_map_dict(
            {
                "id": "bundle-4track",
                "title": "4-track bundle",
                "nodes": {
                    "api": {"at": [4, 4], "type": "api+"},
                    "s1": {"at": [9, 4], "type": "metadata"},
                    "s2": {"at": [9, 5], "type": "metadata"},
                    "s3": {"at": [10, 6], "type": "metadata"},
                    "s4": {"at": [10, 7], "type": "metadata"},
                },
                "edges": {
                    "api->s1": {"type": "rel/service-desc", "route": ["2E", "$"], "lane": {"at-start": "1/4"}, "label": False},
                    "api->s2": {"type": "rel/service-doc", "route": ["2E", "1SE", "$"], "lane": {"at-start": "2/4"}, "label": False},
                    "api->s3": {"type": "rel/service-meta", "route": ["2E", "2SE", "$"], "lane": {"at-start": "3/4"}, "label": False},
                    "api->s4": {"type": "rel/status", "route": ["2E", "3SE", "$"], "lane": {"at-start": "4/4"}, "label": False},
                },
            },
            tokens,
        )
        rep_bundle = validate_map(bundle_spec, tokens)
        self.assertTrue(rep_bundle.strict_ok, msg=str(rep_bundle.issues))
        assert rep_bundle.layout is not None
        diag_lines = [th.spans[1] for th in rep_bundle.layout.threads]
        diag_start_xs = [span[0][0] for span in diag_lines]
        self.assertEqual(len({round(x, 2) for x in diag_start_xs}), 4)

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

    def test_validator_rejects_invalid_zone_shade_and_unknown_nodes(self) -> None:
        for bad_shade in (0.5, True, 3):
            spec_bad = parse_map_dict(
                {
                    "id": "bad-zone",
                    "title": "Bad Zone",
                    "nodes": {"a": {"at": [0, 0], "type": "resource"}},
                    "zones": {"z": {"nodes": ["a"], "shade": bad_shade}},
                },
                self.tokens,
            )
            rep = validate_map(spec_bad, self.tokens)
            self.assertFalse(rep.ok)
            self.assertIn("semantic", {i.code for i in rep.issues})

        spec_missing_node = parse_map_dict(
            {
                "id": "bad-zone-node",
                "title": "Bad Zone Node",
                "nodes": {"a": {"at": [0, 0], "type": "resource"}},
                "zones": {"z": {"nodes": ["a", "ghost"], "shade": 1}},
            },
            self.tokens,
        )
        rep_node = validate_map(spec_missing_node, self.tokens)
        self.assertFalse(rep_node.ok)
        self.assertIn("semantic", {i.code for i in rep_node.issues})

    def test_pills_bulk_bundles_member_overrides_and_chevron_suppression(self) -> None:
        spec = parse_map_dict(
            {
                "id": "pill-bundle-test",
                "title": "Pill & Bundle Test",
                "layout": {"label": {"style": "pill", "bundle": "auto"}},
                "nodes": {
                    "hub": {"at": [5, 6], "type": "resource+", "label": {"text": "weblink", "pos": "W", "style": "pill"}},
                    "ls1": {"at": [0, 3], "type": "linkset"},
                    "ls2": {"at": [2, 0], "type": "linkset"},
                    "ls3": {"at": [4, 1], "type": "linkset"},
                    "alt1": {"at": [12, 4], "type": "representation"},
                    "alt2": {"at": [12, 8], "type": "representation"},
                    "solo": {"at": [5, 10], "type": "pid?"},
                },
                "edges": {
                    "hub->ls1": {"type": "rel/linkset", "route": ["3NW"]},
                    "hub->ls2": {"type": "rel/linkset", "route": ["3NW"]},
                    "hub->ls3": {"type": "rel/linkset", "route": ["3NW"]},
                    "hub->alt1": {
                        "type": "rel/alternate",
                        "route": ["6E"],
                        "label": {"bundle": "named_grp", "seg": 0, "badge": "ALT", "count": 2},
                    },
                    "hub->alt2": {
                        "type": "rel/alternate",
                        "route": ["6E"],
                        "label": {"bundle": "named_grp", "seg": 0},
                    },
                    "hub->solo": {"type": "rel/canonical?", "label": {"bundle": False}},
                },
            },
            self.tokens,
        )
        self.assertEqual(spec.stations["solo"].style, "missing")
        self.assertEqual(spec.stations["hub"].label_style, "pill")
        rep = validate_map(spec, self.tokens)
        self.assertTrue(rep.strict_ok, msg=str(rep.issues))
        assert rep.layout is not None
        bundle_pairs = sorted((bl.label.text, bl.label.badge_text, bl.label.count_text) for bl in rep.layout.bundle_labels)
        self.assertEqual(bundle_pairs, [("rel=alternate", "ALT", "2"), ("rel=linkset", None, "3")])
        # Fan-out edges sharing only the departing trunk keep their target ends centered (lane_end == 0)
        ls_edges = [th for th in spec.threads if th.tgt.startswith("ls")]
        self.assertTrue(all(abs(th.lane_end) < 1e-6 for th in ls_edges))

        # Solo edge keeps its own pill label, and no chevrons remain inside its pill OBB
        solo_tl = [tl for tl in rep.layout.threads if tl.thread.tgt == "solo"][0]
        self.assertIsNotNone(solo_tl.label)
        assert solo_tl.label is not None
        self.assertEqual(solo_tl.label.style, "pill")
        self.assertIsNotNone(solo_tl.label.pill_rect)
        for ch in solo_tl.chevrons:
            self.assertFalse(circle_intersects_obb(ch.cx, ch.cy, 3.5, solo_tl.label.obb, pad=1.5))

        svg_str = render_map_svg(spec, self.tokens, theme="light", layout=rep.layout)
        self.assertIn("bundle-label-pill", svg_str)
        self.assertIn("pill-count-cap", svg_str)
        self.assertIn("pill-badge-cap", svg_str)
        self.assertIn("node-hex-missing", svg_str)
        self.assertIn("station-label-pill", svg_str)

    def test_custom_families_curie_top_badge_dimmed_focus_and_serialize_roundtrip(self) -> None:
        custom_icons = extend_icons({"agent": '<circle class="icon-fill" cx="0" cy="0" r="4"/>'})
        custom_tokens = merge_tokens(
            self.tokens,
            {
                "node_types": {"agent": {"label": "Agent", "description": "Software agent"}},
            },
        )
        spec = parse_map_dict(
            {
                "id": "prov-focus-test",
                "title": "PROV & Focus",
                "layout": {"label": {"style": "pill"}},
                "theme": {
                    "families": {
                        "prov_flow": {
                            "label": "PROV Flow",
                            "types": ["prov:wasInformedBy"],
                            "light": "#a62c4b",
                            "dark": "#f07896",
                        }
                    }
                },
                "zones": {
                    "z1": {
                        "shape": "hex_hull",
                        "nodes": ["a1", "a2"],
                        "family": "prov_flow",
                        "label": {"badge": "STEP", "text": "Flow", "style": "pill", "edge": "NE", "side": "outside"},
                    }
                },
                "nodes": {
                    "ag": {"at": [0, 2], "type": "agent", "badge": {"text": "AGENT", "pos": "N"}, "label": {"text": "wrx-long-name", "pos": "W", "max_chars": 8}},
                    "a1": {"at": [4, 2], "type": "concept"},
                    "a2": {"at": [9, 2], "type": "concept", "state": "dimmed"},
                },
                "edges": {
                    "a1->ag": {"type": "prov:wasInformedBy"},
                    "a2->a1": {"type": "prov:wasInformedBy", "state": "dimmed"},
                },
            },
            custom_tokens,
        )
        rep = validate_map(spec, custom_tokens, icons=custom_icons)
        self.assertTrue(rep.strict_ok, msg=str(rep.issues))
        assert rep.layout is not None
        self.assertEqual(rep.layout.stations["ag"].station.badge_pos, "N")
        self.assertEqual(rep.layout.stations["ag"].label.text, "wrx-l...")

        svg_focused = render_map_svg(
            spec,
            custom_tokens,
            theme="dark",
            layout=rep.layout,
            icons=custom_icons,
            focus={"stations": ["ag"]},
        )
        self.assertIn('data-station-id="ag"', svg_focused)
        self.assertIn('data-zone-id="z1"', svg_focused)
        self.assertIn("zone-pill", svg_focused)
        self.assertIn("zone-pill-badge-bg", svg_focused)
        self.assertIn('opacity="0.22"', svg_focused)

        # Round-trip YAML serialization preserves canvas dimensions & thread geometry
        yaml_text = serialize_map_yaml(spec)
        reparsed = parse_map_dict(yaml.load(yaml_text, Loader=_UniqueKeyLoader), custom_tokens)
        rep2 = validate_map(reparsed, custom_tokens, icons=custom_icons)
        self.assertTrue(rep2.strict_ok, msg=str(rep2.issues))
        assert rep2.layout is not None
        self.assertEqual((rep2.layout.width, rep2.layout.height), (rep.layout.width, rep.layout.height))
        self.assertEqual(
            [tl.path_d for tl in rep2.layout.threads],
            [tl.path_d for tl in rep.layout.threads],
        )

    def test_station_indicator_badges_and_rect_zone_label_pos(self) -> None:
        spec = parse_map_dict(
            {
                "id": "indicator-badge-test",
                "title": "Indicator & Badge Test",
                "zones": {
                    "zrect": {
                        "shape": "rect",
                        "cells": [0, 0, 6, 4],
                        "label": {"badge": "LVL0", "text": "Rect", "style": "normal", "pos": "NE", "side": "outside", "offset": "14px"},
                    }
                },
                "nodes": {
                    "s_info": {"at": [1, 1], "type": "resource", "indicator": "i", "label": {"badge": "S1", "text": "Normal", "pos": "W"}},
                    "s_check": {"at": [5, 1], "type": "profile", "indicator": {"icon": "check", "tone": "ok"}, "label": {"badge": "S2", "text": "Pill", "style": "pill", "pos": "N"}},
                    "s_hide": {"at": [8, 1], "type": "pid?", "indicator": False},
                    "s_custom": {"at": [1, 3], "type": "api", "indicator": {"icon": "v2", "tone": "conformity"}},
                    "s_lock": {"at": [3, 3], "type": "metadata", "indicator": "lock"},
                    "s_clock": {"at": [5, 3], "type": "version", "indicator": {"icon": "clock", "tone": "warn"}},
                },
                "edges": {
                    "s_info->s_check": {"type": "rel/profile", "label": {"badge": "P", "text": "conforms", "style": "normal"}},
                },
            },
            self.tokens,
        )
        rep = validate_map(spec, self.tokens)
        self.assertTrue(rep.strict_ok, msg=str(rep.issues))
        assert rep.layout is not None
        self.assertIsNotNone(rep.layout.stations["s_info"].indicator_center)
        self.assertEqual(rep.layout.stations["s_check"].indicator_tone, "ok")
        self.assertIsNone(rep.layout.stations["s_hide"].indicator_center)
        self.assertIsNone(rep.layout.stations["s_hide"].missing_badge_center)
        # style: normal glues badge as "{badge} · {text}" across zone, station, and edge
        self.assertEqual(rep.layout.zones[0].label.text, "LVL0 \u00b7 Rect")
        self.assertEqual(rep.layout.stations["s_info"].label.text, "S1 \u00b7 Normal")
        self.assertEqual(rep.layout.threads[0].label.text, "P \u00b7 conforms")
        # style: pill preserves split badge_text + split_badge_w
        self.assertEqual(rep.layout.stations["s_check"].label.badge_text, "S2")
        self.assertEqual(rep.layout.stations["s_check"].label.text, "Pill")
        self.assertGreater(rep.layout.stations["s_check"].label.split_badge_w, 0)

        svg_str = render_map_svg(spec, self.tokens, theme="light", layout=rep.layout)
        self.assertIn('data-icon="i"', svg_str)
        self.assertIn('data-icon="check"', svg_str)
        self.assertIn('data-tone="ok"', svg_str)
        self.assertIn('data-icon="v2"', svg_str)
        self.assertIn('data-icon="lock"', svg_str)
        self.assertIn('data-icon="clock"', svg_str)
        self.assertIn("station-pill-badge-bg", svg_str)
        self.assertNotIn('class="missing-q-bg"', svg_str)

        # Round-trip YAML serializes canonical indicator, badge & normal/pill style
        yaml_text = serialize_map_yaml(spec)
        self.assertIn("indicator:", yaml_text)
        self.assertIn("badge: S1", yaml_text)
        self.assertIn("badge: LVL0", yaml_text)
        reparsed = parse_map_dict(yaml.load(yaml_text, Loader=_UniqueKeyLoader), self.tokens)
        self.assertFalse(reparsed.stations["s_hide"].indicator)
        self.assertEqual(reparsed.stations["s_check"].indicator.icon, "check")
        self.assertEqual(reparsed.stations["s_check"].indicator.tone, "ok")
        self.assertEqual(reparsed.stations["s_info"].label_badge, "S1")
        self.assertEqual(reparsed.threads[0].label_badge, "P")
        self.assertEqual(reparsed.zones[0].raw.get("label_pos"), "NE")

        # Invalid tone fails validation
        bad_spec = parse_map_dict(
            {
                "id": "bad-tone",
                "title": "Bad Tone",
                "nodes": {"a": {"at": [0, 0], "type": "resource", "indicator": {"icon": "i", "tone": "bogus"}}},
                "edges": {},
            },
            self.tokens,
        )
        bad_rep = validate_map(bad_spec, self.tokens)
        self.assertFalse(bad_rep.ok)
        self.assertIn("semantic", {i.code for i in bad_rep.issues})

    def test_rejects_removed_legacy_aliases_and_sections(self) -> None:
        for legacy_label_style in ("halo", "split_pill"):
            spec = parse_map_dict(
                {
                    "id": f"bad-{legacy_label_style}",
                    "title": "Legacy Rejected",
                    "zones": {
                        "z": {"shape": "rect", "cells": [0, 0, 2, 2], "label": {"text": "Z", "style": legacy_label_style}},
                    },
                    "nodes": {"a": {"at": [0, 0], "type": "resource", "label": {"text": "A", "style": legacy_label_style}}},
                    "edges": {},
                },
                self.tokens,
            )
            rep = validate_map(spec, self.tokens)
            self.assertFalse(rep.ok)
            self.assertIn("semantic", {i.code for i in rep.issues})

        # Legacy flat keys & alias positions fail or are ignored (no silent aliasing)
        bad_pos = parse_map_dict(
            {
                "id": "bad-pos",
                "title": "Bad Pos",
                "layout": {"label_style": "halo", "bundle_labels": "auto"},
                "families": {"f": {"label": "F", "relations": ["x:y"], "light": "#000", "dark": "#fff"}},
                "zones": {"z": {"shape": "rect", "cells": [0, 0, 2, 2], "label": {"text": "Z", "pos": "TR"}}},
                "nodes": {"a": {"at": [0, 0], "type": "resource", "badge": {"text": "B", "pos": "top"}, "info_pill": "i"}},
                "edges": {},
            },
            self.tokens,
        )
        self.assertEqual(bad_pos.layout.label_style, "pill")
        self.assertEqual(bad_pos.layout.bundle_labels, "false")
        self.assertEqual(bad_pos.custom_families, {})
        self.assertIsNone(bad_pos.stations["a"].indicator)
        rep_pos = validate_map(bad_pos, self.tokens)
        self.assertFalse(rep_pos.ok)
        self.assertIn("semantic", {i.code for i in rep_pos.issues})

        # Legacy token keys (`relations`, `node_kinds`) and `rel=...` prefixes are not accepted
        import json
        import tempfile

        legacy_tokens_raw = {
            "version": "0.0.0",
            "grid": {
                "r": 26.0,
                "node_r": 18.5,
                "hub_r": 21.5,
                "hub_outer_r": 26.0,
                "lane_step": 9.5,
                "fillet_r": 14.0,
                "chevron_step": 45.0,
            },
            "surfaces": {
                "light": {
                    "bg": "#ffffff",
                    "card_bg": "#ffffff",
                    "ink": "#000000",
                    "muted": "#555555",
                    "mesh_stroke": "#000000",
                    "mesh_opacity": 0.1,
                    "mesh_pin_opacity": 0.1,
                    "node_fill": "#ffffff",
                    "node_rim": "#000000",
                    "zone_fill": "#000000",
                    "zone_opacities": [0.05],
                    "zone_border_opacity": 0.2,
                    "halo": "#ffffff",
                }
            },
            "styles": {
                "declared": {"label": "Declared", "stroke_width": 2.5, "dasharray": None, "chevron_scale": 1.0}
            },
            "families": {
                "legacy_fam": {"label": "Legacy", "relations": ["profile"], "light": "#111111", "dark": "#eeeeee"}
            },
            "node_kinds": {"resource": {"label": "Resource", "description": "Res"}},
        }
        with tempfile.TemporaryDirectory() as tmpdir:
            tok_path = Path(tmpdir) / "tokens.json"
            tok_path.write_text(json.dumps(legacy_tokens_raw), encoding="utf-8")
            parsed_toks = load_tokens(tok_path)
            self.assertEqual(parsed_toks.families["legacy_fam"].types, ())
            self.assertEqual(parsed_toks.node_types, {})

        with self.assertRaises(KeyError):
            self.tokens.resolve_family("rel=profile")
        self.assertEqual(self.tokens.resolve_family("profile"), "conformity")

    def test_bridge_routes_theme_css_classes_ids_and_multi_svg_isolation(self) -> None:
        spec = parse_map_dict(
            {
                "id": "bridge-theme-py",
                "class": ["hero-map", "wide"],
                "title": "Bridge & Theme PY",
                "layout": {"label": {"style": "pill", "rotate": True, "bundle": "auto"}},
                "theme": {
                    "css": ".featured-node .node-hex { stroke-width: 4px; }",
                    "families": {
                        "prov_flow": {
                            "label": "PROV Flow",
                            "types": ["prov:wasInformedBy"],
                            "light": "#a62c4b",
                            "dark": "#f07896",
                        }
                    },
                },
                "zones": {
                    "z1": {
                        "shape": "hex_hull",
                        "nodes": ["a", "b"],
                        "class": "stage-zone",
                        "id": "zone-stage-1",
                    }
                },
                "nodes": {
                    "a": {"at": [0, 0], "type": "resource+", "class": ["featured-node"], "label": {"pos": "W"}},
                    "b": {"at": [6, 4], "type": "profile", "label": {"style": "normal", "pos": "E"}},
                },
                "edges": {
                    "a->b": {"type": "prov:wasInformedBy", "route": ["3E", "..", "1E"], "class": "primary-link"},
                },
            },
            self.tokens,
        )
        self.assertEqual(spec.layout.label_style, "pill")
        self.assertTrue(spec.layout.label_rotate)
        self.assertEqual(spec.layout.bundle_labels, "auto")
        self.assertEqual(spec.stations["b"].label_style, "normal")
        self.assertEqual(spec.css_classes, ("hero-map", "wide"))

        rep = validate_map(spec, self.tokens)
        self.assertTrue(rep.strict_ok, msg=str(rep.issues))
        assert rep.layout is not None
        self.assertEqual(len(rep.layout.threads[0].raw_grid_pts), 4)

        svg_a = render_map_svg(spec, self.tokens, theme="light", svg_id="diag-one", layout=rep.layout)
        svg_b = render_map_svg(spec, self.tokens, theme="dark", svg_id="diag-two", layout=rep.layout)
        self.assertIn('id="diag-one"', svg_a)
        self.assertIn("#diag-one .featured-node .node-hex", svg_a)
        self.assertIn("#diag-one .family-prov_flow", svg_a)
        self.assertIn('id="layer-tullegrond-diag-one"', svg_a)
        self.assertIn('id="zone-stage-1"', svg_a)
        self.assertIn("featured-node", svg_a)
        self.assertIn('id="diag-two"', svg_b)
        self.assertIn('id="layer-tullegrond-diag-two"', svg_b)
        self.assertNotIn('id="layer-tullegrond-diag-one"', svg_b)
        self.assertIsInstance(has_rasterizer(), bool)


class CanonicalMapsIntegrationTests(unittest.TestCase):
    def test_all_pattern_maps_and_examples_pass_strict_and_render_valid_svg(self) -> None:
        tokens = load_tokens()
        pattern_files = sorted((ROOT_DIR / "cartography" / "maps").glob("*.map.yaml"))
        example_files = sorted((ROOT_DIR / "cartography" / "examples").glob("*.map.yaml"))
        self.assertEqual(len(pattern_files), 9)
        self.assertEqual(len(example_files), 5)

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
