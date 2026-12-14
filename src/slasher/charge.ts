import * as mc from "@minecraft/server";

export class ChargeState {
	static readonly SLOT_COUNT = 5;
	static readonly SEGMENTS_PER_SLOT = 3;
	static readonly SEGMENT_COUNT = this.SEGMENTS_PER_SLOT * this.SLOT_COUNT;
	private static readonly SEGMENT_REGEN_LIMIT = 2 * this.SEGMENTS_PER_SLOT;
	private static readonly SEGMENT_REGEN_INTERVAL = 5;
	private static readonly SEGMENT_REGEN_WAIT = 20;
	private static readonly SEGMENT_DECAY_INTERVAL = 50;
	private static readonly KEEP_PARTIAL_ON_CONSUME = false;

	private _chargedSegments = 0;
	private _segmentRegenTtl = ChargeState.SEGMENT_REGEN_INTERVAL;
	private _segmentDecayTtl = ChargeState.SEGMENT_DECAY_INTERVAL;

	constructor(public readonly player: mc.Player) {}

	get chargedSegments() {
		return this._chargedSegments;
	}

	get chargedSlots() {
		return Math.floor(this._chargedSegments / ChargeState.SEGMENTS_PER_SLOT);
	}

	get slotProgress() {
		return this._chargedSegments % ChargeState.SEGMENTS_PER_SLOT;
	}

	gainSegment() {
		if (this._chargedSegments >= ChargeState.SEGMENT_COUNT) return;

		this._chargedSegments++;
		this._segmentDecayTtl = ChargeState.SEGMENT_DECAY_INTERVAL;
	}

	consumeSegment() {
		if (this._chargedSegments <= 0) return;

		this._chargedSegments--;
		this._segmentRegenTtl = ChargeState.SEGMENT_REGEN_INTERVAL + ChargeState.SEGMENT_REGEN_WAIT;
		this._segmentDecayTtl = ChargeState.SEGMENT_DECAY_INTERVAL;
	}

	consumeSlot(): boolean {
		if (this._chargedSegments < ChargeState.SEGMENTS_PER_SLOT) return false;

		if (ChargeState.KEEP_PARTIAL_ON_CONSUME) {
			this._chargedSegments -= ChargeState.SEGMENTS_PER_SLOT;
		} else {
			this._chargedSegments = (this.chargedSlots - 1) * ChargeState.SEGMENTS_PER_SLOT;
		}

		this._segmentRegenTtl = ChargeState.SEGMENT_REGEN_INTERVAL + ChargeState.SEGMENT_REGEN_WAIT;
		this._segmentDecayTtl = ChargeState.SEGMENT_DECAY_INTERVAL;
		return true;
	}

	tick() {
		if (this._chargedSegments < ChargeState.SEGMENT_REGEN_LIMIT) {
			if (this._segmentRegenTtl > 0) this._segmentRegenTtl--;
			else {
				this._chargedSegments++;
				this._segmentRegenTtl = ChargeState.SEGMENT_REGEN_INTERVAL;
			}
			return;
		}

		if (this.slotProgress > 0) {
			if (this._segmentDecayTtl > 0) this._segmentDecayTtl--;
			else {
				this._chargedSegments--;
				this._segmentDecayTtl = ChargeState.SEGMENT_DECAY_INTERVAL;
			}
		}
	}

	updateDisplay() {
		let text = "";

		for (let i = 0; i < ChargeState.SEGMENT_COUNT; i++) {
			// space between slots
			if (i > 0 && i % ChargeState.SEGMENTS_PER_SLOT === 0) text += " ";

			const filled = i < this._chargedSegments;
			const inFullSlot = i < this.chargedSlots * ChargeState.SEGMENTS_PER_SLOT;

			text += !filled ? "\uE602" : inFullSlot ? "\uE600" : "\uE601";
		}

		this.player.onScreenDisplay.setActionBar(text);
	}
}

const statesByPlayer = new Map<mc.Player, ChargeState>();

export function getOrCreateChargeState(player: mc.Player): ChargeState {
	const existing = statesByPlayer.get(player);
	if (existing) return existing;

	const state = new ChargeState(player);
	statesByPlayer.set(player, state);
	return state;
}

mc.world.afterEvents.worldLoad.subscribe(() => {
	mc.world.getAllPlayers().forEach(getOrCreateChargeState);
});

mc.world.afterEvents.playerSpawn.subscribe((ev) => {
	getOrCreateChargeState(ev.player);
});

mc.world.afterEvents.entityDie.subscribe(
	(ev) => {
		const player = ev.deadEntity as mc.Player;
		statesByPlayer.delete(player);
	},
	{ entityTypes: ["minecraft:player"] },
);

mc.world.beforeEvents.playerLeave.subscribe((ev) => {
	statesByPlayer.delete(ev.player);
});

mc.system.runInterval(() => {
	for (const state of statesByPlayer.values()) state.tick();
});
