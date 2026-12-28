/**
 * The only words a recorded event may name. Shared by the game and the Worker, so it stays free of
 * imports. Account and save dialogs are left out on purpose: the recording never mentions them.
 */
const targets: ReadonlySet<string> = new Set(
  [
    // Buildings, tools and roads
    "kontor road road_start road_end woodcutter fishery sheep_farm weaver grain_farm windmill bakery iron_mine smithy",
    "orchard cider_press market chapel fire_station healer rose_garden linden fountain tavern",
    "guildhall school library observatory house demolish dirt stone",
    // Goods and treasury
    "wood tools fish wool cloth grain flour bread ore apples cider gold low normal high",
    // Dialogs, their tabs and the build dock
    "neighbors title newgame chart council shipping campaign audio calendar frontier discoveries",
    "trader menu harbor economy celebration atlas goals treasury chronicle maps medals",
    "dock village craft learning gardens",
    // Why a placement, trade, voyage, council or research choice was refused
    "out_of_bounds occupied invalid_terrain needs_coast outside_territory not_enough_gold",
    "not_enough_wood not_enough_tools research_required cannot_build_type not_burning",
    "trader_away ship_empty storage_full not_enough_goods",
    "unknown owned previous building points complete locked cost plans fleet",
    // Council threads, ambitions, landmarks, market stalls and gatherings
    "community garden sail trade study island quay academy harvest blossom music lanterns",
    // Research
    "tutors archives stars depots axles survey forestry markets",
    "focus upgrade recall none reserve on off finish supply auto deliver work",
    // Ports and ships
    "salzwiek birkenholm sonnenkap erzfoerde nebelmark jolle kogge fleute",
    // Modes and ways to visit the town
    "cozy classic challenge legacy walk cart orbit bay life",
    // Advice and quiet suggestions
    "build_woodcutter build_fishery build_house build_market expand_market build_sheep_farm",
    "build_weaver build_chapel build_building under_construction unpause need_fish more_houses",
    "wait_residents drought_wool weaving house_fill raise_satisfaction sparse_wool need_cloth",
    "need_good need_wood need_tools upgrading first_settlers skip_order buy_material wait_material",
    "stock_arriving input_arriving input_wait pickup blocked_pickup processing capacity wait_gold",
    "festival_wait deliver_order await_trader order_done resume_play first_batch tavern_homes",
    "guildhall_homes festival_houses prosperity_next prosperity_goods prosperity_flowing sandbox",
    "post meet stall dream resume",
    // Places and parts of the game
    "tutorial play move empty blocked invalid confirm placement controls map advice ui world",
    "runtime renderer",
  ]
    .join(" ")
    .split(" "),
);

export function isTarget(s: unknown): s is string {
  return typeof s === "string" && targets.has(s);
}
