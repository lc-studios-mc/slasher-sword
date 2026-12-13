import { clamp } from "@/lib/number";
import * as mc from "@minecraft/server";

const POWER_MAX = 150;

const POWER_REGEN_MAX = 30;
const POWER_REGEN_INTERVAL = 0;
const POWER_REGEN_PAUSE = 10;

const POWER_LOSS_MIN = 30;
const POWER_LOSS_INTERVAL = 8;
const POWER_LOSS_PAUSE = 70;

export class PowerState {
	private _currentPower = 0;
	private _regenPauseTtl = 0;
	private _regenIntervalTtl = 0;
	private _lossPauseTtl = 0;
	private _lossIntervalTtl = 0;

	constructor(public readonly player: mc.Player) {}

	get currentPower() {
		return this._currentPower;
	}

	set currentPower(value) {
		this._currentPower = clamp(Math.floor(value), 0, POWER_MAX);
	}

	addPower(value: number): number {
		this.currentPower += value;
		this._lossPauseTtl = POWER_LOSS_PAUSE;
		return this.currentPower;
	}

	consumePower(value: number): boolean {
		if (Math.floor(value) > this.currentPower) return false;
		this.currentPower -= value;
		this._lossPauseTtl = POWER_LOSS_PAUSE;
		this._regenPauseTtl = POWER_REGEN_PAUSE;
		return true;
	}

	tick() {
		if (this._currentPower < POWER_REGEN_MAX) {
			if (this._regenPauseTtl > 0) {
				this._regenPauseTtl--;
			} else if (this._regenIntervalTtl > 0) {
				this._regenIntervalTtl--;
			} else {
				this._currentPower++;
				if (this._currentPower < POWER_REGEN_MAX)
					this._regenIntervalTtl = POWER_REGEN_INTERVAL;
			}
		}

		if (this._currentPower > POWER_LOSS_MIN) {
			if (this._lossPauseTtl > 0) {
				this._lossPauseTtl--;
			} else if (this._lossIntervalTtl > 0) {
				this._lossIntervalTtl--;
			} else {
				this._currentPower--;
				if (this._currentPower > POWER_LOSS_MIN)
					this._lossIntervalTtl = POWER_LOSS_INTERVAL;
			}
		}
	}
}

const statesByPlayer = new Map<mc.Player, PowerState>();

function getOrCreateState(player: mc.Player): PowerState {
	const existing = statesByPlayer.get(player);
	if (existing) return existing;

	const state = new PowerState(player);
	statesByPlayer.set(player, state);
	return state;
}

export function getPowerState(player: mc.Player): PowerState {
	return getOrCreateState(player);
}

mc.world.afterEvents.worldLoad.subscribe(() => {
	mc.world.getAllPlayers().forEach(getOrCreateState);
});

mc.world.afterEvents.playerSpawn.subscribe((ev) => {
	getOrCreateState(ev.player);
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
