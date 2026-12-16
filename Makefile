PYTHON ?= python3
NPM ?= npm
PORT ?= 4173
.DEFAULT_GOAL := help

.PHONY: help check test render render-svg \
	ts-install ts-build ts-test \
	playground-install playground-dev playground-test playground-build \
	site-stage serve verify

help: ## Show available targets
	@awk 'BEGIN {FS = ":.*##"; printf "Usage:\n  make <target>\n\nTargets:\n"} /^[a-zA-Z0-9_-]+:.*?##/ {printf "  %-20s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

check: ## Run strict cartography schema and geometry validation
	PYTHONPATH=src $(PYTHON) -m rt_plot check --strict

test: ## Run Python unit and parity test suite
	PYTHONPATH=src $(PYTHON) -m unittest discover -s tests -v

render: ## Regenerate all SVG, PNG, ICO, and JSON assets
	$(PYTHON) logo/generate_logo.py
	$(PYTHON) slideware/generate_slideware.py
	$(PYTHON) diagrams/generate_diagrams.py
	PYTHONPATH=src $(PYTHON) -m rt_plot render

render-svg: ## Regenerate only SVG masters and variants (no PNG/ICO)
	$(PYTHON) logo/generate_logo.py --svg-only
	$(PYTHON) slideware/generate_slideware.py --svg-only
	$(PYTHON) diagrams/generate_diagrams.py --svg-only
	PYTHONPATH=src $(PYTHON) -m rt_plot render --svg-only

ts-install: ## Install dependencies for @radical-transparency/rt-plot
	cd packages/rt-plot && $(NPM) ci

ts-build: ## Build and typecheck @radical-transparency/rt-plot
	cd packages/rt-plot && $(NPM) run build && $(NPM) run typecheck

ts-test: ## Run @radical-transparency/rt-plot unit and Python parity tests
	cd packages/rt-plot && $(NPM) test

playground-install: ## Install dependencies for rt-plot-playground
	cd packages/rt-plot-playground && $(NPM) ci

playground-dev: ## Start interactive playground Vite dev server
	cd packages/rt-plot-playground && $(NPM) run dev

playground-test: ## Typecheck and test rt-plot-playground
	cd packages/rt-plot-playground && $(NPM) run typecheck && $(NPM) test

playground-build: ## Build static playground bundle into cartography/playground/
	cd packages/rt-plot-playground && $(NPM) run build

site-stage: playground-build ## Assemble static site output in _site/ for local preview
	rm -rf _site && mkdir -p _site
	cp index.html .nojekyll _site/
	cp -R logo slideware cartography diagrams _site/
	rm -f _site/logo/generate_logo.py _site/slideware/generate_slideware.py \
		_site/diagrams/generate_diagrams.py \
		_site/cartography/icons.py _site/cartography/render_map.py

serve: site-stage ## Serve the staged _site/ directory over HTTP
	$(PYTHON) -m http.server $(PORT) --directory _site

verify: ## Run full CI-mirrored check, tests, builds, and asset generation
	PYTHONPATH=src $(PYTHON) -m rt_plot check --strict
	PYTHONPATH=src $(PYTHON) -m unittest discover -s tests -v
	cd packages/rt-plot && $(NPM) run build && $(NPM) run typecheck && $(NPM) test
	cd packages/rt-plot-playground && $(NPM) run typecheck && $(NPM) test && $(NPM) run build
	$(MAKE) render
