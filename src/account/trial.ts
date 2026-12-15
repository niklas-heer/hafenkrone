import { activeTown, decodeArchive } from "./archive.ts";
import { Profile, request, type User } from "./profile.ts";
import { examples } from "./insights.ts";

// Never read or replace a captain or guest slot while playing an example.
export class Trial extends Profile {
  override save() {
    return true;
  }
  override replaceArchive() {
    return false;
  }
  override async sync() {}
  override async resolve() {}
  override async signOut() {}
}

export async function openTrial(user: User | null, id: string): Promise<Trial> {
  if (!user?.admin) throw Error("Unavailable");
  const world = /^world-([0-9a-f-]{36})$/.exec(id)?.[1];
  if (!world && !examples.some((name) => name === id)) throw Error("Unavailable");
  const route = world ? "admin/world?id=" + world : "admin/example?id=" + encodeURIComponent(id);
  const data = await request<{ archive: string }>(route, "GET", undefined, user);
  const archive = decodeArchive(data.archive);
  if (!archive) throw Error("Invalid example");
  activeTown(archive).speed = 0;
  return new Trial(null, archive);
}
