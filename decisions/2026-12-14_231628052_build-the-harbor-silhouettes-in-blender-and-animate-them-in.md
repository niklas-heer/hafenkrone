+++
schema_version = 1
id = "01M9VDFQ8M07KTDRP0HECB68F2"
title = "Build the harbor silhouettes in Blender and animate them in Three.js"
date = "2026-12-14"
status = "accepted"
tags = ["art", "rendering"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9V6GGKXBP83P7S1VKHADNS7"]
+++
## Decision

Use Blender to model the Kontor warehouse and the merchant hull. Keep the shape definitions in `tools/blender/`. Run `mise run models` to rebuild their OBJ files with Blender's Python module. Commit the meshes so contributors can build and play without installing Blender. Keep the posed Blender scene as an editable reference for artists.

## Context

The harbor is visible as soon as the game starts. Its buildings and vessels need recognizable silhouettes from the sea and from town. Players can also rotate the camera and inspect the quay up close. The existing renderer already moves the crane, sails and crew, groups static objects by material and handles touch selection.

## Consequences

Each OBJ object names a paint in the existing Three.js material bank. The renderer projects these textures in tile units and keeps moving parts separate. Vite bundles both models with the OBJ reader for offline play. The game makes no requests to external asset services.

A change to the Python shapes requires regenerating the meshes and checking the animated attachments from several angles. The reference scene uses simple colors and one pose. Edits to that file do not propagate to the game.
