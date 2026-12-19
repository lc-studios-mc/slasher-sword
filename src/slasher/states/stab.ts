import type { SlasherState } from "../shared";
import { calculateReducedDamage } from "@/lib/damage";
import { applyCameraShake, getFaceFrontLocation } from "@/lib/misc";
import { randomFloat } from "@/lib/number";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";
import { addPendingDamage, DAMAGE_PER_HIT } from "../durability";
import { scanForAttackTargets } from "../scan";
import { HitMove, StateName } from "../shared";
import { isValidSawTarget } from "./saw";

const WINDUP_DURATION = 0.3 * mc.TicksPerSecond;
const THRUST_DURATION = 0.35 * mc.TicksPerSecond;
const ATTACK_DAMAGE = 10;
const ATTACK_DAMAGE_POWERFUL = 15;
const ATTACK_WINDOW = 0.15 * mc.TicksPerSecond;
const ATTACK_WINDOW_POWERFUL = 0.25 * mc.TicksPerSecond;

const scanSphereOffsets: mc.Vector3[] = Array.from({ length: 11 }, (_, i) => ({
	x: 0,
	y: 0,
	z: 0.3 + i * 0.4,
}));
const sphereSize = 0.7;

export const StabWindupState: SlasherState = {
	name: StateName.StabWindup,

	onEnter({ s }) {
		s.stabPending = false;

		s.player.startItemCooldown("slasher_stab_windup", 2);

		s.dimension.playSound("slasher.slasher.stab.windup", getFaceFrontLocation(s.player), {
			pitch: randomFloat(0.95, 1.05),
			volume: 1.5,
		});

		s.player.playAnimation("animation.slasher.slasher.player.stab.windup");
	},

	onTick({ s }) {
		if (s.fsm.currentTick >= WINDUP_DURATION) return StateName.StabThrust;
	},
};

export const StabThrustState: SlasherState = {
	name: StateName.StabThrust,

	onEnter({ s }) {
		s.stabAlreadyScanned = [];
		s.stabRotation = s.player.getRotation();

		const moveVec = s.player.inputInfo.getMovementVector();
		const powerLunge = !s.player.isOnGround && moveVec.y > 0.3 && s.chargeState.consumeSlot();

		const viewDir = s.player.getViewDirection();
		const force = vec3.create();
		force.z = powerLunge ? 1.5 : 0.4;
		force.y = 0.05;
		vec3.setDirection(force, force, viewDir);

		const yVel = s.player.getVelocity().y;
		if (powerLunge && !s.player.isGliding && yVel < 0) {
			s.player.applyImpulse({ x: 0, y: -yVel, z: 0 });
		}
		s.player.applyImpulse(force);

		s.stabPowerful = powerLunge;

		if (powerLunge) {
			s.player.playSound("slasher.slasher.dash", { pitch: randomFloat(0.95, 1.0) });
			s.player.startItemCooldown("slasher_stab_power_lunge", 8);
		}

		s.dimension.playSound("slasher.slasher.slash", getFaceFrontLocation(s.player), {
			pitch: randomFloat(0.84, 0.98),
			volume: 1.4,
		});

		s.player.startItemCooldown("slasher_stab_thrust", 2);

		s.player.playAnimation("animation.slasher.slasher.player.stab.thrust");

		applyCameraShake(s.player, 0.07, 0.17, "rotational");
	},

	onExit({ s }) {
		s.stabAlreadyScanned = [];
	},

	onTick({ s }) {
		if (s.fsm.currentTick >= THRUST_DURATION) {
			if (s.stabPending) return StateName.StabWindup;
			else return StateName.Idle;
		}

		if (s.fsm.currentTick < 3) {
			s.stabRotation = s.player.getRotation();
		}

		const attackWindow = s.stabPowerful ? ATTACK_WINDOW_POWERFUL : ATTACK_WINDOW;

		if (s.fsm.currentTick > attackWindow) return;

		const targets = scanForAttackTargets(s.player, {
			maxDistance: 8,
			sphereOffsets: scanSphereOffsets,
			sphereSize,
			rotation: s.stabRotation,
			isValidTarget: (entity) => !s.stabAlreadyScanned.includes(entity),
		});

		if (targets.length <= 0) return;

		s.dimension.spawnParticle("slasher:flash_particle", getFaceFrontLocation(s.player, 1.3));

		s.dimension.playSound("slasher.slasher.thud", getFaceFrontLocation(s.player), {
			pitch: randomFloat(0.93, 1.07),
			volume: 1.4,
		});

		applyCameraShake(s.player, 0.09, 0.11, "rotational");

		const baseDamage = s.stabPowerful ? ATTACK_DAMAGE_POWERFUL : ATTACK_DAMAGE;

		let damagedCount = 0;

		for (const target of targets) {
			s.stabAlreadyScanned.push(target);

			let damaged = false;

			try {
				const damage = calculateReducedDamage(target, baseDamage);
				damaged = target.applyDamage(damage, {
					cause: mc.EntityDamageCause.override,
					damagingEntity: s.player,
				});
			} catch {}

			if (damaged) {
				damagedCount++;
				s.dimension.spawnParticle("slasher:saw_burst_emitter", target.getAABB().center);
			}
		}

		addPendingDamage(s.player, damagedCount * DAMAGE_PER_HIT);

		if (damagedCount > 0) s.chargeState.registerHit(HitMove.Stab);

		if (s.isUsingItem && s.chargeState.chargedSegments > 0) {
			const sortOrigin = s.player.location;
			targets.sort(
				(a, b) =>
					vec3.distanceSq(a.location, sortOrigin) -
					vec3.distanceSq(b.location, sortOrigin),
			);

			const sawTarget = targets.find(isValidSawTarget);
			if (sawTarget) {
				s.sawTarget = sawTarget;
				return StateName.SawLoop;
			}

			return;
		}
	},
};
