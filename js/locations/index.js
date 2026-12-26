// W1: the locations of the island, in the order their stations are added. A new location: its data file next to
// this one, its models file, and one line here (docs/ARCHITECTURE.md, «Как добавить локацию»).
// Only data files are imported here: tools/tts.mjs reads this list in node.
import yaga from './yaga.js?v=dev';

export const LOCATIONS=[yaga];
