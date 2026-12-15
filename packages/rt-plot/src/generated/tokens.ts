// Auto-generated from cartography/tokens.json by scripts/sync-assets.mjs

export const DEFAULT_TOKENS_RAW = {
  "version": "1.2.0",
  "description": "Canonical visual tokens for Radical Transparency 60-degree Hex-Lace Transit Cartography.",
  "grid": {
    "r": 26,
    "node_r": 18.5,
    "hub_r": 21.5,
    "hub_outer_r": 26,
    "lane_step": 9.5,
    "fillet_r": 14,
    "chevron_step": 45
  },
  "surfaces": {
    "light": {
      "bg": "#ffffff",
      "card_bg": "#f8f9ff",
      "ink": "#0b1c30",
      "muted": "#455264",
      "mesh_stroke": "#0b1c30",
      "mesh_opacity": 0.085,
      "mesh_pin_opacity": 0.135,
      "node_fill": "#ffffff",
      "node_rim": "#0b1c30",
      "zone_fill": "#0b1c30",
      "zone_opacities": [
        0.032,
        0.062,
        0.095
      ],
      "zone_border_opacity": 0.16,
      "halo": "#ffffff",
      "pill_bg": "#ffffff",
      "pill_border_width": 1.35,
      "missing_rim": "#7d8b9e",
      "dimmed_opacity": 0.22,
      "zone_tint_opacities": [
        0.08,
        0.14,
        0.21
      ]
    },
    "dark": {
      "bg": "#0b1c30",
      "card_bg": "#0b1c30",
      "ink": "#eef4ff",
      "muted": "#9db0ca",
      "mesh_stroke": "#dbe8ff",
      "mesh_opacity": 0.1,
      "mesh_pin_opacity": 0.155,
      "node_fill": "#0b1c30",
      "node_rim": "#eaf1ff",
      "zone_fill": "#dbe8ff",
      "zone_opacities": [
        0.045,
        0.082,
        0.125
      ],
      "zone_border_opacity": 0.24,
      "halo": "#0b1c30",
      "pill_bg": "#0b1c30",
      "pill_border_width": 1.35,
      "missing_rim": "#7386a1",
      "dimmed_opacity": 0.22,
      "zone_tint_opacities": [
        0.12,
        0.19,
        0.27
      ]
    }
  },
  "styles": {
    "declared": {
      "label": "Declared link (explicit)",
      "stroke_width": 2.9,
      "dasharray": null,
      "chevron_scale": 1,
      "opacity": 1,
      "label_opacity": 1
    },
    "inferred": {
      "label": "Inferred / composed link",
      "stroke_width": 2.5,
      "dasharray": "7 5",
      "chevron_scale": 0.92,
      "opacity": 0.58,
      "label_opacity": 0.78
    },
    "transport": {
      "label": "HTTP / crawl mechanics",
      "stroke_width": 1.85,
      "dasharray": "2.5 4.5",
      "chevron_scale": 0.85,
      "opacity": 1,
      "label_opacity": 1
    },
    "deprecated": {
      "label": "Deprecated anti-pattern",
      "stroke_width": 2.1,
      "dasharray": "3 4",
      "chevron_scale": 0.9,
      "opacity": 0.78,
      "label_opacity": 0.85
    }
  },
  "families": {
    "conformity": {
      "label": "Conformity & Typing",
      "relations": [
        "profile",
        "http://schema.org/hasPart",
        "schema:hasPart",
        "type"
      ],
      "light": "#1c4ed8",
      "dark": "#729eff"
    },
    "conneg": {
      "label": "Content Negotiation",
      "relations": [
        "alternate"
      ],
      "light": "#037599",
      "dark": "#4cc9f0"
    },
    "identity": {
      "label": "Identity & Citation",
      "relations": [
        "cite-as",
        "self",
        "canonical"
      ],
      "light": "#0e7c61",
      "dark": "#43d1a8"
    },
    "description": {
      "label": "Description & Service",
      "relations": [
        "describedby",
        "describes",
        "service-desc",
        "service-doc",
        "service-meta",
        "status"
      ],
      "light": "#527a26",
      "dark": "#97c95c"
    },
    "structure": {
      "label": "Structure & Membership",
      "relations": [
        "collection",
        "item"
      ],
      "light": "#b85d19",
      "dark": "#f09a4e"
    },
    "lifecycle": {
      "label": "Lifecycle & Versioning",
      "relations": [
        "latest-version",
        "predecessor-version",
        "version-history"
      ],
      "light": "#a62c4b",
      "dark": "#f07896"
    },
    "discovery": {
      "label": "Linksets & Discovery",
      "relations": [
        "linkset",
        "api-catalog",
        "rs:ln"
      ],
      "light": "#7a3b8c",
      "dark": "#c98bdb"
    },
    "transport": {
      "label": "HTTP & Crawl Mechanics",
      "relations": [
        "redirect",
        "robots",
        "loc"
      ],
      "light": "#5c6778",
      "dark": "#9aa6ba"
    },
    "deprecated": {
      "label": "Deprecated Anti-pattern",
      "relations": [
        "deprecated"
      ],
      "light": "#b4232c",
      "dark": "#f2747c"
    }
  },
  "node_types": {
    "resource": {
      "label": "Web Resource",
      "description": "Generic addressable web resource or core data payload"
    },
    "concept": {
      "label": "Conceptual Hub",
      "description": "Abstract resource identity or ontology concept (interchange)"
    },
    "representation": {
      "label": "Representation",
      "description": "Concrete format/schema variant (HTML, JSON-LD, Turtle, CSV)"
    },
    "pid": {
      "label": "Persistent Identifier",
      "description": "Long-lived citation anchor (DOI, Handle, URN, w3id)"
    },
    "profile": {
      "label": "Profile",
      "description": "Machine-verifiable specification, schema, or conformance contract"
    },
    "metadata": {
      "label": "Metadata / Description",
      "description": "Descriptive metadata record or machine-actionable profile doc"
    },
    "linkset": {
      "label": "Linkset (RFC 9264)",
      "description": "Standalone collection of typed web links"
    },
    "api": {
      "label": "API Endpoint",
      "description": "Base service endpoint or queryable interface"
    },
    "subset": {
      "label": "Query / Subset",
      "description": "Filtered slice, bounding-box query, or sub-resource view"
    },
    "catalog": {
      "label": "Catalog / Registry",
      "description": "RFC 9727 api-catalog, DCAT, OGC Records, or STAC entry point"
    },
    "sitemap": {
      "label": "Sitemap / Index",
      "description": "XML sitemap or sitemapindex feed (optionally ResourceSync)"
    },
    "robots": {
      "label": "Host / Robots Gate",
      "description": "Origin root or /robots.txt crawl entry directive"
    },
    "version": {
      "label": "Version / History",
      "description": "Snapshot release, current state, or version-history resource"
    }
  },
  "node_styles": {
    "hub": {
      "label": "Interchange Hub (type+)",
      "description": "Double lace rim with corner pins for central anchors"
    },
    "deprecated": {
      "label": "Deprecated / Retired (type-)",
      "description": "Dashed crimson rim with muted resource icon"
    },
    "missing": {
      "label": "Missing / Expected (type?)",
      "description": "Dashed muted rim with ? corner badge and muted icon"
    }
  }
} as const;
