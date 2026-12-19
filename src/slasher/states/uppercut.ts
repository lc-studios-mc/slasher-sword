import type { AttackScanConfig } from "../scan";
import type { SlasherSession } from "../session";
import type { SlasherState } from "../shared";
import { calculateReducedDamage } from "@/lib/damage";
import { applyCameraShake, getFaceFrontLocation } from "@/lib/misc";
import { randomFloat } from "@/lib/number";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";
import { shootUppercutBeam } from "../beam";
import { addPendingDamage, DAMAGE_PER_HIT } from "../durability";
import { scanForAttackTargets } from "../scan";
import { HitMove, StateName } from "../shared";

const UPPERCUT_DAMAGE = 8;
const WINDUP_DURATION = 0.2 * mc.TicksPerSecond;
const UPPERCUT_DURATION = 0.4 * mc.TicksPerSecond;
const LAUNCH_STRENGTH = 0.5;

const scanConfig: AttackScanConfig = {
	maxDistance: 8,
	sphereOffsets: Array.from({ length: 5 }, (_, i) => ({
		x: 0,
		y: 0,
		z: 0.5 + i * 0.75,
	})),
	sphereSize: 1.1,
};

export const UppercutWindupState: SlasherState = {
	name: StateName.UppercutWindup,

	onEnter({ s }) {
		s.player.startItemCooldown("slasher_uppercut_windup", 2);

		s.dimension.playSound("slasher.slasher.stab.windup", getFaceFrontLocation(s.player), {
			pitch: randomFloat(0.95, 1.0),
			volume: 1.5,
		});

		s.player.playAnimation("animation.slasher.slasher.player.uppercut.windup");
	},

	onTick({ s }) {
		if (s.fsm.currentTick >= WINDUP_DURATION) return StateName.Uppercut;
	},
};

export const UppercutState: SlasherState = {
	name: StateName.Uppercut,

	onEnter({ s }) {
		s.player.startItemCooldown("slasher_uppercut", 2);
		s.player.playAnimation("animation.slasher.slasher.player.uppercut");

		s.dimension.playSound("slasher.slasher.slash", getFaceFrontLocation(s.player), {
			pitch: randomFloat(0.82, 0.93),
			volume: 1.4,
		});

		applyCameraShake(s.player, 0.08, 0.15, "rotational");

		spawnTrail(s);
	},

	onTick({ s }) {
		if (s.fsm.currentTick === 0) {
			performUppercut(s);
		}

		if (s.fsm.currentTick >= UPPERCUT_DURATION) return StateName.Idle;
	},
};

function performUppercut(s: SlasherSession): void {
	const targets = scanForAttackTargets(s.player, scanConfig);

	if (targets.length > 0) {
		s.dimension.playSound("slasher.slasher.thud", getFaceFrontLocation(s.player), {
			pitch: randomFloat(0.93, 1.07),
			volume: 1.4,
		});

		s.dimension.spawnParticle("slasher:flash_particle", getFaceFrontLocation(s.player, 1.3));

		applyCameraShake(s.player, 0.1, 0.18, "rotational");
	}

	let damagedCount = 0;

	for (const target of targets) {
		try {
			const damaged = target.applyDamage(calculateReducedDamage(target, UPPERCUT_DAMAGE), {
				cause: mc.EntityDamageCause.override,
				damagingEntity: s.player,
			});

			if (damaged) {
				damagedCount++;
				target.applyKnockback({ x: 0, z: 0 }, LAUNCH_STRENGTH);
			}
		} catch {}
	}

	// Consume first, so the variety bonus survives even if consumeSlot discards partial progress
	if (s.chargeState.consumeSlot()) shootUppercutBeam(s.player);

	addPendingDamage(s.player, damagedCount * DAMAGE_PER_HIT);

	if (damagedCount > 0) s.chargeState.registerHit(HitMove.Uppercut);
}

const trailOffsetLocal: mc.Vector3[] = [{ x: 0, y: -0.1, z: 0.8 }];

const trailOffsetResolved: mc.Vector3[] = [];

export function spawnTrail(s: SlasherSession) {
	const rot = s.player.getRotation();

	vec3.resolveLocalOffsets(
		trailOffsetResolved,
		s.player.getHeadLocation(),
		rot,
		trailOffsetLocal,
	);

	const trail = s.dimension.spawnEntity("slasher:slash_trail", trailOffsetResolved[0]!);
	trail.setProperty("slasher:rot_x", rot.x);
	trail.setProperty("slasher:rot_y", rot.y);
	trail.setProperty("slasher:rot_z", -70);
	mc.system.run(() => trail.setProperty("slasher:visible", true));
}
