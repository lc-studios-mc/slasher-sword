import type { FsmState } from "@/lib/fsm";
import type { SlasherSession } from "./session";

export const SLASHER_TYPE_ID = "slasher:slasher";

export type ActionName = (typeof ActionName)[keyof typeof ActionName];
export const ActionName = {
	Slash: "slash",
	Slam: "slam",
	Uppercut: "uppercut",
} as const;

/** Moves that count toward the charge variety bonus. */
export type HitMove = (typeof HitMove)[keyof typeof HitMove];
export const HitMove = {
	Slash: "slash",
	Uppercut: "uppercut",
	Slam: "slam",
	Stab: "stab",
} as const;

export type StateName = (typeof StateName)[keyof typeof StateName];
export const StateName = {
	Idle: "idle",
	Slash: "slash",
	UppercutWindup: "uppercutWindup",
	Uppercut: "uppercut",
	SlamReady: "slamReady",
	SlamClash: "slamClash",
	StabWindup: "stabWindup",
	StabThrust: "stabThrust",
	SawLoop: "sawLoop",
	SawFinish: "sawFinish",
} as const;

export type StateContext = {
	s: SlasherSession;
};

export type SlasherState = FsmState<StateContext>;
