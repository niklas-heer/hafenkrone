import type { Release } from "../de/releases.ts";
export type { Release };

// Newest first. Keep version, date, illustration and icons aligned across languages.
export const releases = [
  {
    version: "1.5.0",
    date: "2026-12-28",
    title: "Smoother play, longer voyages",
    art: "trader_ship",
    changes: [
      ["island", "In step on slow tablets too", "On slow devices the island clock used to fall behind. It now keeps time even at a few pictures per second. If your device is too slow, the game first drops costly effects and only then draws the island softer. Text and buttons stay sharp."],
      ["compass", "More to do after the town charter", "The goal card now suggests your first discovery, your first ship and the Great Harbour Voyage, one after the other. You can skip each step. After that it names your next island dream."],
      ["market", "Trade faster", "The trader remembers your amount, even after you reload the game. After a trade, larger amounts appear right beside it with their price. When you sell, enough stays for deliveries and town projects."],
      ["road", "Move both ends of a road", "Drag the start or destination of a planned road, or tap it and pick a new spot. Until now you had to cancel and start over. Only “Build road” spends coins."],
      ["people", "Easier to find and to understand", "The start screen tells new players in one sentence what the game is about, and lets you switch language right there. In English, the game now has its own address: hafenkrone.heer.family/en/. Shared links show a picture."],
      ["chart", "One optional question", "After a longer game, the start screen asks at most once a week why you stopped. You don't have to answer. The game also counts anonymously how smoothly it runs and whether someone plays again after a day or a week. Saves and costs stay the same."],
    ],
  },
  {
    version: "1.4.1",
    date: "2026-12-28",
    title: "Build it, then take a look",
    art: "woodcutter",
    changes: [
      ["house", "Open buildings right after building", "After you build something, it stays selected for the next spot. If you now tap another building, it opens. Until now you only saw a note that the tile was taken. On free land you keep building as before. Saves, costs and timing stay the same."],
    ],
  },
  {
    version: "1.4.0",
    date: "2026-12-28",
    title: "Counting what works",
    art: "library",
    changes: [
      ["chart", "More anonymous daily totals", "The game now counts in more detail how it is used: as a guest or with an account, roughly for how long, which goals people reach and which parts of the game they use. Device type, graphics mode, language and errors are counted too. This shows us where the island is fun and where it gets stuck."],
      ["shield", "Still no names or IDs", "Only totals per day are stored. They contain no names, IDs or saved games. If your browser turns on Do Not Track or Global Privacy Control, the game counts nothing. The voluntary playtest remains a separate choice. Saves, costs and timing stay the same."],
    ],
  },
  {
    version: "1.3.1",
    date: "2026-12-28",
    title: "Whole clouds on the horizon",
    art: "windmill",
    changes: [
      ["island", "Clouds without a straight edge", "A cloud on the horizon could end at an upright edge, most visibly on a winter evening. Now every cloud shows in full, so the clouds stand in new places. Saves, costs and timing stay the same."],
    ],
  },
  {
    version: "1.3.0",
    date: "2026-12-23",
    title: "Music for every hour",
    art: "trader_ship",
    changes: [
      ["music", "The music now plays on real instruments", "Lute, flutes, strings, horn, bells and drums are recordings instead of artificial sounds. Three pieces are new: Harbour Fair, Winter Light and The Night Watch. The game picks music to suit the time of day and the season. It downloads the instruments separately, just under 3 MB in total."],
      ["gauge", "Smoother motion", "Your device has less to compute for each frame. On screens above 100 Hz, such as many laptops and the iPad Pro, the game now aims for 100 frames per second. If your device can’t keep up, it draws the island a little more coarsely for a while."],
      ["house", "New pictures in the build menu", "The pictures now show exactly the buildings that stand on your island. The merchant ship, the handcart and the trees have new pictures too."],
    ],
  },
  {
    version: "1.2.0",
    date: "2026-12-23",
    title: "The island in a new light",
    art: "kontor",
    changes: [
      ["island", "Repainted sea, meadows and woods", "Waves break on the beach, grass and flowers move in the wind, and the shore follows smooth lines instead of tile edges. Windows mirror the sky by day. Lanterns light the streets in the evening."],
      ["people", "New islanders in 19th-century clothes", "The people of the island wear frock coats, dresses, aprons or work clothes and have names to match. Walkers and handcarts turn corners cleanly and use the doors. The musicians and sellers at the festivals are new too."],
      ["compass", "New buildings for the council, festival hall and mine", "The Harbour Garden has a new greenhouse. The Clock Tower Workshop and the Sailors’ Rest are rebuilt too. The floating festival hall shows each of its five stages and looks different for each of the ten guilds. The Iron Mine now sits in a rock face with a visible vein of ore."],
      ["gauge", "New loading screen, slightly more work for your device", "You now see life in the harbour while the island loads. The first start after the update can take a few seconds longer. The new graphics ask a little more of your device than before. Saves, costs and timing stay the same."],
    ],
  },
  {
    version: "1.1.0",
    date: "2026-12-17",
    title: "A fresh wind over the harbour",
    art: "kontor",
    changes: [
      ["island", "New graphics engine and sculpted buildings", "Hafenkrone now renders the island with its own Rust engine on WebGPU or WebGL. Roofs, timber framing, the Chapel, Guildhall, Windmill and woods show sharper detail and stay smooth even in large towns."],
      ["people", "Closer street life and softer shores", "Walkers and handcarts stay grounded on cobbles, footways and grass with soft contact shadows and glowing handheld lanterns at night. Coves fade gently into the sand, and seasons tint meadows and trees as time passes."],
      ["road", "Drag roads on touch and smoother trading", "In road mode on a tablet, drag directly across open tiles with one finger and confirm before spending. The merchant now remembers your chosen trade quantity between visits."],
      ["gauge", "Live performance view and smooth resume", "Tap the new gauge button in the top bar or press F8 to inspect frame rate and render stats in-game. Returning from another app on iPad or recovering WebGL keeps your island running without a reload."],
    ],
  },
  {
    version: "1.1.0-rust.11",
    date: "2026-12-17",
    title: "Close-up craftwork and touch polish",
    art: "kontor",
    changes: [
      ["people", "Grounded footsteps and smooth close shadows", "Walkers, cart wheels and cart pushers now follow exact road, footway and grass heights independently, paired with soft contact shadows and cleaner close-zoom sun shadows."],
      ["island", "Clean models, animations and shorelines", "Fixed flickering doors, floating smithy posts, intersecting windmill sails, banners, sheep and road-blocking trees. Added forged iron for the smithy and woodcutter, softer chimney smoke and feathered beach shorelines."],
      ["road", "Drag roads directly on touch", "Drag across open tiles in road mode to preview a path without panning the map, with accurate sub-tile snapping and explicit confirmation before spending."],
      ["gauge", "Cleaner performance overlay", "The bar overlay now sits clear of the top-left chips on landscape screens and clears stale readings while paused."],
    ],
  },
  {
    version: "1.1.0-rust.10",
    date: "2026-12-16",
    title: "Brighter stone, sculpted people, live stats",
    art: "kontor",
    changes: [
      ["people", "Smoother townsfolk and fixed night lanterns", "Street walkers and handcart pushers now use smooth sculpted figures, and only the handheld lantern glows at night rather than the whole person."],
      ["road", "Cleaner cobbles and sunlit stonework", "Removed the muddy brown spots on cobblestone paving and brightened masonry on the Guildhall, Chapel and house plinths."],
      ["gauge", "Translucent in-game performance overlay", "Tap the new gauge button in the top bar (or press F8) to cycle Off, FPS, Bar and Details live, showing frame times, draw calls, triangles and crowd size."],
      ["ship", "Smoother trading and road laying", "The Merchant now remembers your chosen trade quantity between visits, and road taps near tight corners snap cleanly to an adjacent open tile."],
    ],
  },
  {
    version: "1.1.0-rust.9",
    date: "2026-12-16",
    title: "Craftwork down to the rafters",
    art: "kontor",
    changes: [
      ["island", "Sculpted buildings across the town", "The Windmill, Chapel, Market, Tavern, Guildhall and all twelve house styles have new detailed silhouettes with stepped gables, jetty corbels, arches and baked crevice shadows."],
      ["compass", "Sharper stonework and dappled woods", "Roofs, timber framing, cobbles and planks now render at four times the texture detail on WebGPU, while forest canopies show dappled foliage rather than smooth shapes."],
    ],
  },
  {
    version: "1.1.0-rust.8",
    date: "2026-12-16",
    title: "Full speed through the market",
    art: "kontor",
    changes: [
      ["compass", "Sharper picture at 60 FPS", "The Rust engine now caches static shadows, streamlines water and reflections, and trims distant building details. Busy towns stay crisp and smooth on Retina screens."],
      ["people", "Lighter crowds and effects", "Yard residents, chimney smoke, and celebrations now skip off-screen work, keeping the frame rate steady even past 10,000 residents."],
    ],
  },
  {
    version: "1.1.0-rust.7",
    date: "2026-12-16",
    title: "Back to the island",
    art: "kontor",
    changes: [
      ["island", "Keep your place", "When you return from another app, the game gives the island view time to come back. Turning your tablet also frees memory used by the previous view."],
      ["people", "Garden previews", "Try a garden on different plots. The flowers above nearby houses keep their colours even after many previews."],
    ],
  },
  {
    version: "1.1.0-rust.6",
    date: "2026-12-16",
    title: "Keep an eye on the frame rate",
    art: "kontor",
    changes: [
      ["chart", "Performance overlay", "Open Menu and choose FPS or Details. The graph shows the last 120 frames. On a keyboard, F8 cycles through the views."],
      ["road", "Smoother journeys", "Carts now account for freshly paved streets straight away when reserving space at crossings."],
      ["island", "Restore the view", "If WebGL stops drawing the island, you can retry without reloading the game."],
    ],
  },
  {
    version: "1.1.0-rust.5",
    date: "2026-12-16",
    title: "A turn through the market",
    art: "cart",
    changes: [
      ["road", "Smaller sections, fewer stalls", "When you turn the camera in a busy town, WebGL can now skip more streets and houses outside the view. The cobbles and rooftops keep all their detail."],
    ],
  },
  {
    version: "1.1.0-rust.4",
    date: "2026-12-16",
    title: "One island, two ways to draw it",
    art: "kontor",
    changes: [
      ["island", "The island has a new engine", "Hafenkrone now builds its own scenery. Take a close look at the harbour clock, the mill sails and the roof tiles as you turn the camera."],
      ["anchor", "The same harbour on older devices", "If your browser needs WebGL, Rust draws the same ships, waves and reflections you see with WebGPU. The offline download includes both versions."],
      ["compass", "Compare the views", "In the Rust preview, open a test island and restart it with WebGL. You can compare the same view without changing your saved towns."],
    ],
  },
  {
    version: "1.1.0-rust.3",
    date: "2026-12-16",
    title: "From ship to market",
    art: "cart",
    changes: [
      ["road", "A smoother start at the market", "The market district now opens with its pavements in place. The game used to redraw every road just as the first shoppers set off."],
      ["people", "Follow a handcart", "Zoom in as a cart leaves the harbour. Rust now animates the wheels and the carter’s steps, right down to the pause at a crossing."],
      ["anchor", "Tap the island", "Try selecting the merchant ship or a landmark, then turn your tablet and place a building. Rust now works out where you tapped in both orientations."],
      ["ship", "A changing shoreline", "Look for the foam where the waves meet the quay. Rust now calculates the distance to the beach and quay."],
    ],
  },
  {
    version: "1.1.0-rust.2",
    date: "2026-12-16",
    title: "Across the bay",
    art: "trader_ship",
    changes: [
      ["ship", "A changing sea", "Look down from the quay to see waves break along the beach. At dusk, the ship and the lights from the waterfront ripple across the bay."],
      ["people", "A walk through town", "Zoom out over a busy street. You can still see people swing their arms as they walk, and gusts of wind pass through the treetops."],
      ["anchor", "A smoother harbour", "The game now sends the movements of people and carts to the graphics chip together. If WebGPU stops, WebGL picks up where you left off."],
      ["book", "Test the market rush", "In the Rust preview, choose Test island to compare both renderers on a 72-second trip through town. The test leaves your saved islands alone."],
    ],
  },
  {
    version: "1.1.0-rust.1",
    date: "2026-12-16",
    title: "Try Hafenkrone with Rust",
    art: "kontor",
    changes: [
      ["anchor", "Evening at the quay", "Look for reflections of carts, people and sails on the water. The menu shows whether your device is drawing the island with Rust and WebGPU or WebGL."],
      ["music", "When the ship’s bell rings", "The browser prepares sounds in the background to keep animations moving when you resume play or a ship arrives."],
      ["book", "Separate saves", "The Rust preview used separate accounts and saves. Each sample island started afresh."],
    ],
  },
  {
    version: "1.0.0",
    date: "2026-12-16",
    title: "A day in the harbour",
    art: "kontor",
    changes: [
      ["people", "Walk to market", "Tap an occupied house to follow a neighbour. The food they buy comes out of storage and feeds the household when they get home."],
      ["handcart", "Busy crossings", "Carts wait for pedestrians and take detours. Deliveries can take longer, so your first festival may start a little later. Storage & economy shows how many workshops you need."],
      ["compass", "Explore with one thumb", "On a tablet, hold the arrows or the plus and minus buttons to turn and zoom. Visit the quay at dusk to see the lanterns on the water."],
      ["music", "Your island in two languages", "Continue your saved town in English or German. Choose on the start screen. The harbour master speaks both languages offline, accompanied by five new arrangements."],
    ],
  },
  {
    version: "1.0.0-next.8",
    date: "2026-12-16",
    title: "The island at your fingertips",
    art: "observatory",
    changes: [
      ["compass", "One thumb is enough", "On a tablet, tap or hold the plus, minus and turn arrows on the right. Tap the compass to raise or lower the camera."],
      ["anchor", "Keep the quay in sight", "Drag the map with one finger. When you pinch, the view follows the spot between your fingers. A slight twist no longer makes the camera jump."],
    ],
  },
  {
    version: "1.0.0-next.7",
    date: "2026-12-16",
    title: "Down by the quay",
    art: "kontor",
    changes: [
      ["anchor", "A steadier waterfront", "Pan around the harbour to see the new landing, crane and cargo. The stone rim of the quay no longer flickers as you move the camera."],
      ["ship", "Coming alongside", "Watch the trader gather the sails in port and spread them again on departure. Once you finish the Harbour Charter, look for the lanterns and lighthouse reflected in the bay at night."],
      ["people", "A closer look", "Follow a resident through town to see striped hems, brass buttons and the sky reflected in the windows."],
      ["music", "A little harbour orchestra", "All five pieces have new arrangements. Listen for cello and oboe answering the flute. Choose Next piece in Music & sound to hear another."],
    ],
  },
  {
    version: "1.0.0-next.6",
    date: "2026-12-16",
    title: "Supplies for growing towns",
    art: "woodcutter",
    changes: [
      ["fish", "Families first", "Before suggesting more workshops for bread or cider, the adviser checks whether your town can also afford a Fishing Hut, Sheep Farm or Weaver. You still decide what to build."],
      ["wood", "A head start on materials", "If wood or tools would run short, the goal card suggests how to get them in time. It counts workshops under construction and points out paused suppliers you can restart."],
    ],
  },
  {
    version: "1.0.0-next.5",
    date: "2026-12-16",
    title: "From grain to bread",
    art: "windmill",
    changes: [
      ["bread", "Plan all six production chains", "Open Storage & economy to see how many buildings you need at each step. Bread and cider include supplies for Town Festivals. Tap a suggested building to find a site."],
      ["tools", "Budget for construction", "See how much wood and how many tools you need for home upgrades in progress and suggested workshops. As soon as you confirm a site, its cost drops out of the estimate."],
    ],
  },
  {
    version: "1.0.0-next.4",
    date: "2026-12-16",
    title: "From wool to cloth",
    art: "sheep_farm",
    changes: [
      ["cloth", "Plan both workshops", "If cloth is running low, the goal card shows how many Sheep Farms and Weavers to add. Tap either building to find a site. Each confirmed site counts straight away."],
      ["book", "A day’s supplies", "Open Storage & economy to see how much cloth and food your residents need each day and how many buildings can supply them."],
    ],
  },
  {
    version: "1.0.0-next.3",
    date: "2026-12-16",
    title: "A town in motion",
    art: "house_2",
    changes: [
      ["people", "New neighbours", "When a family moves in, walkers and carts keep moving while the town works out new routes. This fixes a pause you could see during the Harbour Master’s announcements."],
    ],
  },
  {
    version: "1.0.0-next.2",
    date: "2026-12-16",
    title: "Faces in the crowd",
    art: "house_3",
    changes: [
      ["people", "A closer walk", "Open the Island Map and choose “Explore the Island Routes”. You can now see your neighbours’ faces up close. Look for feathered berets and pleated aprons."],
      ["house", "Harbour craftsmanship", "Look for painted shutters, window boxes and carved wooden fans on the houses. The Trading Post has new decorations too."],
      ["anchor", "Steady on the quay", "Crates have recessed lids and wooden braces. The lids no longer flicker as you turn the camera, and shadows stay steadier as you move through town."],
    ],
  },
  {
    version: "1.0.0-next.1",
    date: "2026-12-16",
    title: "One harbour, two languages",
    art: "trader_ship",
    changes: [
      ["book", "English or German", "Pick your language on the start screen. You can now read every letter, order and tip in English, right down to these notes."],
      ["anchor", "A familiar voice", "The harbour master greets you and calls out news in your language, even offline. Listen to a sample in Music & sound."],
      ["save", "Same island, same crew", "Your saved games stay with you when you change languages. Each device remembers its own choice."],
    ],
  },
  {
    version: "0.2.0-next.1",
    date: "2026-12-16",
    title: "Island Routes",
    art: "market",
    changes: [
      ["people", "Walk with a neighbour", "Open the Island Map and choose “Explore the Island Routes”. Follow someone to work, on to the market and back home."],
      ["house", "What's for dinner?", "Tap a house. Today's shopping shows what's on the way and how many meals are already in the pantry."],
      ["handcart", "A lane for carts", "People walk along the edges of the street, leaving the middle free for carts. Ride along to see where traffic builds up and which shortcuts drivers take."],
      ["clock", "When deliveries take longer", "Carts have to wait at busy junctions. You may light your Lighthouse or hold your first festival a little later."],
    ],
  },
  {
    version: "0.1.0",
    title: "From trading post to harbour town",
    art: "kontor",
    changes: [
      ["island", "Your first island", "Build houses and workshops around your Trading Post. The Harbour Book guides you towards your Lighthouse."],
      ["ship", "Trade across the sea", "Sell goods on the quay and send your own ships to distant ports as the town grows."],
      ["book", "Letters from the neighbourhood", "Read letters from your neighbours and open the family album to see how your choices shaped their lives."],
    ],
  },
] as const satisfies readonly Release[];

export const NEWS = {
  title: "What's new?",
  current: "Your version",
  preview: "Preview",
  badge: "New",
  earlier: "Earlier versions",
  updates: "How do updates reach my island?",
  steps: [
    ["download", "When you open the game or come back to it, Hafenkrone checks for updates online. Keep building while the download runs."],
    ["save", "Choose “Start menu” from the game menu. Leave just one Hafenkrone window open. As soon as the game can save, it loads the new version."],
    ["anchor", "Offline, you can keep playing the version on this device. These notes are always available too."],
  ],
} as const;
