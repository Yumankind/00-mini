// Nothing here knows what a room is, what an SFU is, or what a component is. The transport is the
// `TransferChannel` interface of wire.ts, which `apps/infinite/src/transfer/sfu.ts` implements over
// WebRTC and every test implements with an array.

export * from "./wire.js";
export * from "./crypto.js";
export * from "./stream.js";
