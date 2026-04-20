import { str } from "@sergei-dyshel/typescript";
import {
  arrayIter,
  arrayUniq,
  removeFirst,
} from "@sergei-dyshel/typescript/array";
import { check, checkNotNull } from "@sergei-dyshel/typescript/error";
import {
  Commands,
  DisposableHolder,
  getActiveTextEditor,
  QuickPickLocations,
  rangeAsSelection,
  URI,
} from "@sergei-dyshel/vscode";
import { When } from "@sergei-dyshel/vscode/when";
import { type ExtensionContext, type Location, type Uri } from "vscode";
import { baseCommandsMetadata } from "../common";
import { logger } from "../logging";
import { workspaceResolveSymlink } from "../utils/workspace";
import { mapAsync } from "./async";
import { peekLocations, quickPickLocations } from "./fileUtils";
import { updateHistory } from "./history";
import { LiveLocation, LiveLocationArray } from "./liveLocation";
import { setPanelLocations } from "./locationTree";
import { Modules } from "./module";
import { getCurrentLocation } from "./utils";

const MAX_SAVED_SEARCHES = 20;

export function dedupeLocations(locations: Location[]): Location[] {
  return arrayUniq(locations, (loc1, loc2) => loc1.range.isEqual(loc2.range));
}

export async function resolveLocations(locations: Location[]) {
  return mapAsync(locations, async (loc) => {
    loc.uri = await workspaceResolveSymlink(loc.uri);
  }).then(() => {});
}

export async function saveAndPeekSearch(
  name: string,
  func: () => Promise<Location[]>,
  location?: Location,
) {
  let locations = await func();
  if (locations.length === 0) {
    return;
  }
  await resolveLocations(locations);

  // sometimes ccls inserts / to list of paths
  locations = locations.filter((loc) => loc.uri.path !== "/");

  locations = dedupeLocations(locations);
  if (locations.length > 1) {
    lastName = name;
    locations = await setLastLocations(locations);
    savedSearches.unshift({
      name,
      func,
      location,
      details: {
        numLocations: locations.length,
        numFiles: calcNumFiles(locations),
      },
    });
    if (savedSearches.length > MAX_SAVED_SEARCHES) savedSearches.pop();
  }
  // if peekLocations opens peek window it will return immediately and
  // choosen location will not be pushed to history here but in qcfg.peek.openReference* commands
  await updateHistory(peekLocations(locations));
}

//
// Private
//

async function setLastLocations(locations: Location[]) {
  const newLocs = new LiveLocationArray();
  const filteredLocs: Location[] = [];
  await mapAsync(locations, async (loc) => {
    try {
      newLocs.push(await LiveLocation.fromLocation(loc));
      filteredLocs.push(loc);
    } catch (err) {
      logger.error(str`Failed to create live location from ${loc}: ${err}`);
    }
  });
  lastLocations.set(newLocs);
  return filteredLocs;
}

function calcNumFiles(locations: Location[]): number {
  const set = new Set<Uri>(arrayIter(locations.map((loc) => loc.uri)));
  return set.size;
}

interface SavedSearch {
  name: string;
  func: () => Promise<Location[]>;
  location?: Location;
  details: {
    numLocations: number;
    numFiles: number;
  };
}

async function showLastLocationsInPanel() {
  if (!lastName) {
    throw new Error("No search was issued yet");
  }
  return updateHistory(
    setPanelLocations(lastName, lastLocations.get()!.locations()),
  );
}

async function quickPickLastLocations() {
  if (!lastName) {
    throw new Error("No search was issued yet");
  }
  return updateHistory(quickPickLocations(lastLocations.get()!.locations()));
}

function selectLastLocationsInCurrentEditor() {
  const editor = getActiveTextEditor();
  const lastLoc = lastLocations.get();
  checkNotNull(lastLoc, "No last locations");
  const selections = lastLoc
    .locations()
    .filter((loc) => URI.equals(loc.uri, editor.document.uri))
    .map((loc) => rangeAsSelection(loc.range));
  check(selections.length > 0, "No results in current file");
  editor.selections = selections;
  editor.revealRange(selections[0]);
}

async function rerunPreviousSearch() {
  const currLoc = getCurrentLocation();
  const qp = new QuickPickLocations<SavedSearch>(
    (search) => ({
      label: search.name,
      description: `${search.details.numLocations} locations in ${search.details.numFiles} files`,
    }),
    (search) => search.location ?? currLoc,
    savedSearches,
  );
  const prevSearch = await qp.select();
  if (!prevSearch) return;
  removeFirst(savedSearches, prevSearch);
  await saveAndPeekSearch(
    prevSearch.name,
    async () => prevSearch.func(),
    prevSearch.location,
  );
}

async function rerunLastSearch() {
  const prevSearch = savedSearches[0];
  checkNotNull(prevSearch, "No saved searches");
  savedSearches.shift();
  await saveAndPeekSearch(
    prevSearch.name,
    async () => prevSearch.func(),
    prevSearch.location,
  );
}

const savedSearches: SavedSearch[] = [];

let lastName: string | undefined;
const lastLocations = new DisposableHolder<LiveLocationArray>();

// eslint-disable-next-line unicorn/no-null
@Commands.Global({ ...baseCommandsMetadata, nameInfix: null })
// eslint-disable-next-line @typescript-eslint/no-extraneous-class
export class SavedSearchCommands {
  @Commands.GlobalCommand({
    title: "Show search last locations in panel",
    keybinding: { key: "alt+g", when: When.editorTextFocus },
  })
  static async showLastLocationsInPanel() {
    return showLastLocationsInPanel();
  }

  @Commands.GlobalCommand({
    title: "Show search last locations in quick pick",
    keybinding: { key: "alt+shift+g", when: When.editorTextFocus },
  })
  static async quickPickLastLocations() {
    return quickPickLastLocations();
  }

  @Commands.GlobalCommand({
    title: "Select search last locations in current editor",
  })
  static selectLastLocations() {
    selectLastLocationsInCurrentEditor();
  }

  @Commands.GlobalCommand({
    title: "Rerun last search",
    keybinding: { key: "cmd+g", when: When.editorTextFocus },
  })
  static async rerunLastSearch() {
    return rerunLastSearch();
  }

  @Commands.GlobalCommand({
    title: "Rerun one of previous searches",
    keybinding: { key: "cmd+shift+g", when: When.editorTextFocus },
  })
  static async rerunPreviousSearch() {
    return rerunPreviousSearch();
  }
}

// eslint-disable-next-line @typescript-eslint/no-empty-function
function activate(_context: ExtensionContext) {}

Modules.register(activate);
