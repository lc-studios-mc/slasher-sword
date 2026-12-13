import type { StateContext } from "./shared";
import { Fsm } from "@/lib/fsm";
import { InputBuffer } from "@/lib/input_buffer";
import { ItemSession, registerItemSession } from "@/lib/item_session";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";
import { getPowerState } from "./power";
import { ActionName, SLASHER_TYPE_ID, StateName } from "./shared";
import { IdleState } from "./states/idle";
import { SawFinishState, SawLoopState } from "./states/saw";
import { SlamClashState, SlamReadyState } from "./states/slam";
import { SlashState } from "./states/slash";
import { StabThrustState, StabWindupState } from "./states/stab";

registerItemSession(SLASHER_TYPE_ID, (ctx) => new SlasherSession(ctx));

export class SlasherSession extends ItemSession {
	readonly fsm = new Fsm<StateContext>(
		{
			[StateName.Idle]: IdleState,
			[StateName.Slash]: SlashState,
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

	readonly powerState = getPowerState(this.player);

	highestSlamHeight = -999;
	slamLocation: mc.Vector3 = vec3.ZERO;
	stabRotation: mc.Vector2 = { x: 0, y: 0 };
	stabAttackWindow = 0;
	stabAlreadyScanned: mc.Entity[] = [];
	stabPending = false;
	sawTarget: mc.Entity | null = null;
	sawTargetLockAt: mc.Vector3 = vec3.ZERO;
	sawTargetRotation: mc.Vector2 = vec3.ZERO;
	sawAttackerLockAt: mc.Vector3 = vec3.ZERO;
	sawAttackerRotation: mc.Vector2 = vec3.ZERO;
	sawLoopSound: mc.SoundInstance | null = null;
	isUsingItem = false;

	override start() {
		this.fsm.start({ s: this });

		this.player.startItemCooldown("slasher_reset", 1);
	}

	override tick() {
		this.inputBuffer.prune();

		this.fsm.tick({ s: this });

		this.player.onScreenDisplay.setActionBar(`§6POWER: §l${this.powerState.currentPower}`);
	}

	override onSwing(ev: mc.PlayerSwingStartAfterEvent) {
		if (
			!ev.player.isOnGround &&
			(ev.player.isSneaking ||
				ev.player.inputInfo.getButtonState(mc.InputButton.Sneak) === mc.ButtonState.Pressed)
		) {
			if (this.fsm.currentState === IdleState)
				this.fsm.changeState(StateName.SlamReady, { s: this });
			return;
		}

		if (ev.swingSource !== mc.EntitySwingSource.Attack) return;

		if (this.fsm.currentState === IdleState) {
			this.fsm.changeState(StateName.Slash, { s: this });
		} else {
			this.inputBuffer.push(ActionName.Slash);
		}
	}

	override onStartUse(_ev: mc.ItemStartUseAfterEvent) {
		this.isUsingItem = true;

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

	processInputBuffer() {
		if (this.stabPending) {
			this.fsm.changeState(StateName.StabWindup, { s: this });
			return;
		}

		if (this.inputBuffer.consume(ActionName.Slash)) {
			this.fsm.changeState(StateName.Slash, { s: this });
			return;
		}
	}
}
