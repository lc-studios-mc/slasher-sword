import type { SlasherState } from "../shared";
import { applyCameraShake, getFaceFrontLocation, getLookAtRotation } from "@/lib/misc";
import { randomFloat } from "@/lib/number";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";
import { addPendingDamage, SAW_DAMAGE_PER_TICK } from "../durability";
import { StateName } from "../shared";

export function isValidSawTarget(entity: mc.Entity): boolean {
	if (!entity.isValid) return false;
	if (entity instanceof mc.Player) return false;

	const health = entity.getComponent(mc.EntityComponentTypes.Health);
	return health !== undefined && health.currentValue > 0;
}

const CHARGE_SEGMENT_CONSUMPTION_INTERVAL = 4;

export const SawLoopState: SlasherState = {
	name: StateName.SawLoop,

	onEnter({ s }) {
		const target = s.sawTarget;
		if (!target || !isValidSawTarget(target)) return StateName.SawFinish;

		s.player.startItemCooldown("slasher_saw_start", 2);

		s.player.playAnimation("animation.slasher.slasher.player.saw.loop");

		s.sawTargetLockAt = target.location;
		s.sawTargetRotation = target.getRotation();

		const attackerLockAt = vec3.create();
		const dirToAttacker = vec3.subtract(vec3.create(), s.player.location, target.location);
		vec3.normalize(dirToAttacker, dirToAttacker);
		vec3.add(attackerLockAt, target.location, dirToAttacker);
		s.sawAttackerLockAt = attackerLockAt;

		s.sawAttackerRotation =
			getLookAtRotation(s.player.getHeadLocation(), target.getAABB().center) ?? vec3.ZERO;
	},

	onExit({ s }) {
		s.sawTarget = null;

		if (s.sawLoopSound) {
			s.sawLoopSound.stop();
			s.sawLoopSound = null;
		}
	},

	onTick({ s }) {
		if (s.fsm.currentTick > 0 && !s.isUsingItem) return StateName.SawFinish;
		if (s.isBroken()) return StateName.SawFinish;

		if (s.fsm.currentTick % CHARGE_SEGMENT_CONSUMPTION_INTERVAL === 0) {
			s.chargeState.consumeSegment();
		}

		if (s.chargeState.chargedSegments <= 0) return StateName.SawFinish;

		const target = s.sawTarget;
		if (!target || !isValidSawTarget(target)) return StateName.SawFinish;

		s.player.startItemCooldown("slasher_saw_damage", 5);

		if (s.fsm.currentTick % 8 === 0) {
			s.sawLoopSound = s.dimension.playSound(
				"slasher.slasher.saw.loop",
				getFaceFrontLocation(s.player),
				{
					volume: 1.3,
					pitch: randomFloat(1, 1.01),
				},
			);

			s.player.playAnimation("animation.slasher.slasher.player.saw.loop");
		}

		if (s.fsm.currentTick % 2 === 0) {
			s.dimension.playSound("slasher.slasher.thud", getFaceFrontLocation(s.player), {
				volume: 0.3,
				pitch: 1.05,
			});

			s.dimension.spawnParticle("slasher:saw_burst_emitter", target.getAABB().center);

			applyCameraShake(s.player, 0.08, 0.15, "rotational");
		}

		const damage = s.fsm.currentTick > 12 ? 2 : 1;

		let damaged = false;
		try {
			target.teleport(s.sawTargetLockAt, { rotation: s.sawTargetRotation });
			s.player.teleport(s.sawAttackerLockAt, { rotation: s.sawAttackerRotation });

			damaged = target.applyDamage(damage, {
				cause: mc.EntityDamageCause.override,
				damagingEntity: s.player,
			});
		} catch {}

		if (damaged) addPendingDamage(s.player, SAW_DAMAGE_PER_TICK);

		if (!damaged || !isValidSawTarget(target)) return StateName.SawFinish;
	},
};

export const SawFinishState: SlasherState = {
	name: StateName.SawFinish,

	onEnter({ s }) {
		s.dimension.playSound("slasher.slasher.slash", getFaceFrontLocation(s.player), {
			pitch: randomFloat(0.88, 0.98),
			volume: 1.5,
		});

		s.dimension.playSound("slasher.slasher.saw.finish", getFaceFrontLocation(s.player), {
			volume: 1.4,
			pitch: randomFloat(0.95, 1.05),
		});

		s.player.startItemCooldown("slasher_saw_finish", 2);

		s.player.playAnimation("animation.slasher.slasher.player.saw.finish");
	},

	onTick({ s }) {
		if (s.fsm.currentTick === 0) {
			applyCameraShake(s.player, 0.11, 0.12, "rotational");

			const viewDir = s.player.getViewDirection();
			const force = vec3.create();
			vec3.set(force, 0, 0.03, 0.5);
			vec3.setDirection(force, force, viewDir);

			s.player.applyImpulse(force);
		}

		if (s.fsm.currentTick >= 8) return StateName.Idle;
	},
};
