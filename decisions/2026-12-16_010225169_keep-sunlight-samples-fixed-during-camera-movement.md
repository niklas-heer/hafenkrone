+++
schema_version = 1
id = "01M9Y5YECH4ZM9SKSPQXG9V27X"
title = "Keep sunlight samples fixed during camera movement"
date = "2026-12-16"
status = "accepted"
tags = ["rendering"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9XTJFQNS84A52RQXJ0GXQFS"]
+++
## Decision

Keep the five filtered shadow samples in a fixed pattern on the sun’s shadow map. Apply the [shader change](../src/render/threeSunFilter.ts) once before Three.js compiles the island materials. Leave the point light filter alone.

Anchor the shadow grid at the island centre. Keep its scale fixed within each zoom range and move the sun in steps of one island minute. The sky and ambient colours still change continuously. Keep pacing animated shadow updates by display time.

## Why

With the sun and crate held still, a camera pan changed the brightness of the quay. Three.js rotated the filter according to the screen pixel. Moving to the next pixel changed the sample pattern even though the same patch of ground remained in shadow.

In a local Chrome test at the original filter radius of 2.2, 51,826 of 300,000 comparisons changed by more than ten levels in the red channel. Reducing the radius to 1 still left 20,541. Holding the pattern fixed brought that count to zero at both 2.2 and 1.1.

The cargo lids also flickered with shadows disabled. The lid and its trim occupied the same plane. Recessing the lid fixed that separately.

## Consequences

The filter uses the same number of texture samples. A fixed pattern can reveal bands at soft edges. Check low sunlight and changes of zoom in play. The island renderer shares the shader change across its materials, and a Three.js upgrade can change the shader source. Run [the model check](../DEVELOPMENT.md#inspect-the-street-models) and the shader test after upgrades. The pan test covers a stationary shadow in Chrome. It cannot establish how moving shadows look on an iPad.
