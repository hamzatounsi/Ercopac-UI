// tesseract.js typings mention Node's Buffer in an input union; the browser build has no @types/node.
// Merges with Node's own Buffer interface if those typings are ever added.
interface Buffer extends Uint8Array {}
