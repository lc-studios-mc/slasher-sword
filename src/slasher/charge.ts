import type { HitMove } from "./shared";
import * as mc from "@minecraft/server";
import { SLASHER_TYPE_ID } from "./shared";

export class ChargeState {
	static readonly SLOT_COUNT = 5;
	static readonly SEGMENTS_PER_SLOT = 3;
	static readonly SEGMENT_COUNT = this.SEGMENTS_PER_SLOT * this.SLOT_COUNT;
	private static readonly SEGMENT_REGEN_LIMIT = 2 * this.SEGMENTS_PER_SLOT;
	private static readonly SEGMENT_REGEN_INTERVAL = 4;
	private static readonly SEGMENT_REGEN_WAIT = 20;
	private static readonly SEGMENT_DECAY_INTERVAL = 50;
	private static readonly KEEP_PARTIAL_ON_CONSUME = true;

	/** Max ticks since the previous hit for a different move to earn the variety bonus. */
	private static readonly COMBO_WINDOW = 60;
	static readonly KILL_REFUND_SEGMENTS = 1;
	static readonly SAW_KILL_REFUND_SEGMENTS = 2;

	private _chargedSegments = 0;
	private _segmentRegenTtl = ChargeState.SEGMENT_REGEN_INTERVAL;
	private _segmentDecayTtl = ChargeState.SEGMENT_DECAY_INTERVAL;
	private _lastHitMove: HitMove | null = null;
	private _lastHitTick = 0;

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

	gainSegments(count: number) {
		for (let i = 0; i < count; i++) this.gainSegment();
	}

	/** Records a landed hit; switching moves within the combo window earns a bonus segment. */
	registerHit(move: HitMove) {
		const now = mc.system.currentTick;

		if (
			this._lastHitMove !== null &&
			this._lastHitMove !== move &&
			now - this._lastHitTick <= ChargeState.COMBO_WINDOW
		) {
			this.gainSegment();
		}

		this._lastHitMove = move;
		this._lastHitTick = now;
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

// refund charge on kills made with the slasher
mc.world.afterEvents.entityDie.subscribe((ev) => {
	const killer = ev.damageSource.damagingEntity;
	if (!(killer instanceof mc.Player) || !killer.isValid) return;
	if (ev.deadEntity === killer) return;

	const mainhand = killer
		.getComponent(mc.EntityComponentTypes.Equippable)
		?.getEquipment(mc.EquipmentSlot.Mainhand);
	if (mainhand?.typeId !== SLASHER_TYPE_ID) return;

	const state = statesByPlayer.get(killer);
	if (!state) return;

	const sawKill = killer.getItemCooldown("slasher_saw_damage") > 0;
	state.gainSegments(
		sawKill ? ChargeState.SAW_KILL_REFUND_SEGMENTS : ChargeState.KILL_REFUND_SEGMENTS,
	);
});

mc.world.beforeEvents.playerLeave.subscribe((ev) => {
	statesByPlayer.delete(ev.player);
});

mc.system.runInterval(() => {
	for (const state of statesByPlayer.values()) state.tick();
});
