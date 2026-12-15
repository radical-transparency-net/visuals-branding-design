import {
  DEFAULT_TOKENS,
  effectiveTokens,
  type ComputedLayout,
  type MapSpec,
} from "@radical-transparency/rt-plot";
import type { Selection } from "../types/selection.js";
import { AnchorInspector } from "./inspector/AnchorInspector.js";
import { BundleInspector } from "./inspector/BundleInspector.js";
import { EdgeInspector } from "./inspector/EdgeInspector.js";
import { MapSettingsInspector } from "./inspector/MapSettingsInspector.js";
import { MultiStationInspector, StationInspector } from "./inspector/StationInspector.js";
import { ZoneInspector } from "./inspector/ZoneInspector.js";
import type { CommitOptions } from "./inspector/shared.js";

interface InspectorProps {
  spec: MapSpec;
  layout: ComputedLayout;
  selection: Selection;
  onSelect: (sel: Selection) => void;
  onCommitSpec: (spec: MapSpec, opts?: CommitOptions) => void;
}

export function Inspector(props: InspectorProps) {
  const { spec, layout, selection, onSelect, onCommitSpec } = props;
  const effTokens = effectiveTokens(spec, DEFAULT_TOKENS);
  const familyKeys = Object.keys(effTokens.families);
  const stationIds = Object.keys(spec.stations);
  const anchorIds = Object.keys(spec.anchors);

  if (selection?.kind === "station" && selection.extraIds && selection.extraIds.length > 0) {
    return (
      <MultiStationInspector
        spec={spec}
        selectedIds={[selection.id, ...selection.extraIds]}
        onSelect={onSelect}
        onCommitSpec={onCommitSpec}
      />
    );
  }

  if (selection?.kind === "station" && spec.stations[selection.id]) {
    return (
      <StationInspector
        spec={spec}
        station={spec.stations[selection.id]!}
        familyKeys={familyKeys}
        labelActive={Boolean(selection.labelActive)}
        onSelect={onSelect}
        onCommitSpec={onCommitSpec}
      />
    );
  }

  if (selection?.kind === "edge" && spec.threads[selection.index]) {
    return (
      <EdgeInspector
        spec={spec}
        layout={layout}
        thread={spec.threads[selection.index]!}
        stationIds={stationIds}
        familyKeys={familyKeys}
        labelActive={Boolean(selection.labelActive)}
        onSelect={onSelect}
        onCommitSpec={onCommitSpec}
      />
    );
  }

  if (selection?.kind === "anchor" && spec.anchors[selection.id]) {
    return (
      <AnchorInspector
        spec={spec}
        anchor={spec.anchors[selection.id]!}
        stationIds={stationIds}
        onSelect={onSelect}
        onCommitSpec={onCommitSpec}
      />
    );
  }

  const foundZone = selection?.kind === "zone" ? spec.zones.find((z) => z.id === selection.id) : undefined;
  if (selection?.kind === "zone" && foundZone) {
    return (
      <ZoneInspector
        spec={spec}
        layout={layout}
        zone={foundZone}
        stationIds={stationIds}
        familyKeys={familyKeys}
        labelActive={Boolean(selection.labelActive)}
        onSelect={onSelect}
        onCommitSpec={onCommitSpec}
      />
    );
  }

  const foundBundle =
    selection?.kind === "bundle" ? layout.bundleLabels.find((b) => b.id === selection.id) : undefined;
  if (selection?.kind === "bundle" && foundBundle) {
    return (
      <BundleInspector
        spec={spec}
        bundle={foundBundle}
        onSelect={onSelect}
        onCommitSpec={onCommitSpec}
      />
    );
  }

  return (
    <MapSettingsInspector
      spec={spec}
      stationIds={stationIds}
      anchorIds={anchorIds}
      onSelect={onSelect}
      onCommitSpec={onCommitSpec}
    />
  );
}
