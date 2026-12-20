import type { StateContext } from "./shared";
import { Fsm } from "@/lib/fsm";
import { InputBuffer } from "@/lib/input_buffer";
import { ItemSession, registerItemSession } from "@/lib/item_session";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";
import { getOrCreateChargeState } from "./charge";
import {
	clearPendingDamage,
	FLUSH_IDLE_TICKS,
	flushPendingDamage,
	getEnchantmentLevel,
	isBroken,
} from "./durability";
import { ActionName, SLASHER_TYPE_ID, StateName } from "./shared";
import { IdleState } from "./states/idle";
import { SawFinishState, SawLoopState } from "./states/saw";
import { SlamClashState, SlamReadyState } from "./states/slam";
import { SlashState } from "./states/slash";
import { StabThrustState, StabWindupState } from "./states/stab";
import { UppercutState, UppercutWindupState } from "./states/uppercut";

/** Pitch in degrees (positive is down) from which an airborne attack becomes a slam. */
const SLAM_MIN_PITCH = 55;
const SLAM_BUFFER_TICKS = 8;
/** Min ticks between "broken" feedback sounds. */
const BROKEN_FEEDBACK_COOLDOWN = 10;

registerItemSession(SLASHER_TYPE_ID, (ctx) => new SlasherSession(ctx));

export class SlasherSession extends ItemSession {
	readonly fsm = new Fsm<StateContext>(
		{
			[StateName.Idle]: IdleState,
			[StateName.Slash]: SlashState,
			[StateName.UppercutWindup]: UppercutWindupState,
			[StateName.Uppercut]: UppercutState,
			[StateName.SlamReady]: SlamReadyState,
			[StateName.SlamClash]: SlamClashState,
			[StateName.StabWindup]: StabWindupState,
			[StateName.StabThrust]: StabThrustState,
			[StateName.SawLoop]: SawLoopState,
			[StateName.SawFinish]: SawFinishState,
		},
		StateName.Idle,
	);

	readonly inputBuffer = new InputBuffer<ActionName>();
	readonly chargeState = getOrCreateChargeState(this.player);

	highestSlamHeight = -999;
	slamLocation: mc.Vector3 = vec3.ZERO;
	stabRotation: mc.Vector2 = { x: 0, y: 0 };
	stabPowerful = false;
	stabAlreadyScanned: mc.Entity[] = [];
	stabPending = false;
	sawTarget: mc.Entity | null = null;
	sawTargetLockAt: mc.Vector3 = vec3.ZERO;
	sawTargetRotation: mc.Vector2 = vec3.ZERO;
	sawAttackerLockAt: mc.Vector3 = vec3.ZERO;
	sawAttackerRotation: mc.Vector2 = vec3.ZERO;
	sawLoopSound: mc.SoundInstance | null = null;
	isUsingItem = false;
	private lastBrokenFeedbackTick = -999;

	override start() {
		this.fsm.start({ s: this });

		this.player.startItemCooldown("slasher_reset", 2);
	}

	override tick() {
		this.inputBuffer.prune();

		this.fsm.tick({ s: this });

		if (
			this.fsm.currentState === IdleState &&
			!this.isUsingItem &&
			this.fsm.currentTick >= FLUSH_IDLE_TICKS
		) {
			flushPendingDamage(this.player, this.slotIndex);
		}

		if (this.isBroken()) {
			this.player.onScreenDisplay.setActionBar({ translate: "slasher.slasher.broken" });
		} else {
			this.chargeState.updateDisplay();
		}
	}

	override kill() {
		// Best effort; whatever doesn't land stays on the player for the next slasher
		if (flushPendingDamage(this.player, this.slotIndex)) return;

		// If the slasher vanished on death, its debt goes with it
		const isAlive = !!this.player.getComponent(mc.EntityComponentTypes.Health)?.currentValue;
		if (!isAlive && getEnchantmentLevel(this.itemStack, "vanishing") > 0) {
			clearPendingDamage(this.player);
		}
	}

	isBroken(): boolean {
		return isBroken(this.player, this.slotIndex);
	}

	private playBrokenFeedback() {
		const now = mc.system.currentTick;
		if (now - this.lastBrokenFeedbackTick < BROKEN_FEEDBACK_COOLDOWN) return;
		this.lastBrokenFeedbackTick = now;

		this.player.playSound("random.break");
	}

	override onSwing(ev: mc.PlayerSwingStartAfterEvent) {
		if (ev.swingSource !== mc.EntitySwingSource.Attack) return;

		if (this.isBroken()) {
			this.playBrokenFeedback();
			return;
		}

		if (!ev.player.isOnGround && ev.player.getRotation().x >= SLAM_MIN_PITCH) {
			if (this.fsm.currentState === IdleState) {
				this.fsm.changeState(StateName.SlamReady, { s: this });
			} else {
				this.inputBuffer.push(ActionName.Slam, SLAM_BUFFER_TICKS);
			}
			return;
		}

		if (this.isSneakInputActive()) {
			if (this.fsm.currentState === IdleState) {
				this.fsm.changeState(StateName.UppercutWindup, { s: this });
			} else {
				this.inputBuffer.push(ActionName.Uppercut);
			}
			return;
		}

		if (this.fsm.currentState === IdleState) {
			this.fsm.changeState(StateName.Slash, { s: this });
		} else {
			this.inputBuffer.push(ActionName.Slash);
		}
	}

	override onStartUse(_ev: mc.ItemStartUseAfterEvent) {
		this.isUsingItem = true;

		if (this.isBroken()) {
			this.playBrokenFeedback();
			return;
		}

		if (this.fsm.currentState === IdleState) {
			this.fsm.changeState(StateName.StabWindup, { s: this });
		} else {
			this.stabPending = true;
		}
	}

	override onStopUse(_ev: mc.ItemStopUseAfterEvent) {
		this.isUsingItem = false;
		this.stabPending = false;
	}

	/** Checks the raw button too, in case it's held without the player actually crouching (e.g. while flying). */
	private isSneakInputActive(): boolean {
		return (
			this.player.isSneaking ||
			this.player.inputInfo.getButtonState(mc.InputButton.Sneak) === mc.ButtonState.Pressed
		);
	}

	processInputBuffer() {
		if (this.isBroken()) {
			// buffered actions expire on their own; stabPending lasts while use is held
			this.stabPending = false;
			return;
		}

		// A buffered slam is dropped if the player has landed in the meantime
		if (this.inputBuffer.consume(ActionName.Slam) && !this.player.isOnGround) {
			this.fsm.changeState(StateName.SlamReady, { s: this });
			return;
		}

		if (this.stabPending) {
			this.fsm.changeState(StateName.StabWindup, { s: this });
			return;
		}

		if (this.inputBuffer.consume(ActionName.Uppercut)) {
			this.fsm.changeState(StateName.UppercutWindup, { s: this });
			return;
		}

		if (this.inputBuffer.consume(ActionName.Slash)) {
			this.fsm.changeState(StateName.Slash, { s: this });
			return;
		}
	}
}
