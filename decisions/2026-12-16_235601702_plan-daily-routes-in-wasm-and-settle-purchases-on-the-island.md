+++
schema_version = 1
id = "01M9Y24W96PFJKCSN0WEVRZQ3G"
title = "Plan daily routes in Wasm and settle purchases on the island clock"
date = "2026-12-16"
status = "accepted"
tags = ["simulation", "rendering", "saves"]
supersedes = []
superseded_by = []
depends_on = []
related_to = ["01M9VAW5E6AEW5TZF7TMJPJSKT", "01M9VC072V4K787YMWFVRNVZKB"]
+++
## Decision

A Rust planner compiled to WebAssembly assigns each household member a daily route. The browser runs it in a worker. TypeScript owns the island clock, freight, inventory and saves. Three.js draws the same positions that the traffic simulation uses.

The game identifies each resident by their home and their place in the household. It saves purchases, expected returns, meals and cart stops. A new plan can reorder residents without charging someone twice. The game rebuilds walking schedules from the island seed and layout.

Workshops keep their base production. Attendance adds up to 10% while assigned workers are present. A resident can shop at the Kontor before the first market opens. A worker can commute without a shopping trip. Open ground connects buildings on islands with few roads.

## Why

The first road-only experiment assigned nobody in the standard town. The first woodcutter also stopped before the tutorial had a single home. Requiring every trip to include a job and a market would have broken these islands.

The renderer already has detailed residents, animated carts and an island map. Keeping it lets players follow the new routes in the same game and lets the simulation replay without a graphics device.

## Consequences

Island time waits for a new plan after changes to streets, population or available buildings. The camera still responds. Synchronous replays use the same Wasm module. If the worker cannot start, the game tries the planner on the main thread. If the module also fails, the ordinary economy keeps the island running.

A cart can now wait for a crossing, so existing milestones may take longer. Check early progress with the same seeds before adjusting the economy. Keep generated Wasm in sync with the Rust source and test the offline build under the deployed content security policy.
