import type { AttackScanConfig } from "../scan";
import type { SlasherSession } from "../session";
import type { SlasherState } from "../shared";
import { calculateReducedDamage } from "@/lib/damage";
import { applyCameraShake, getFaceFrontLocation } from "@/lib/misc";
import { randomFloat } from "@/lib/number";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";
import { addPendingDamage, DAMAGE_PER_HIT } from "../durability";
import { scanForAttackTargets } from "../scan";
import { HitMove, StateName } from "../shared";

const SLASH_DAMAGE = 6;
const SLASH_DURATION = 0.35 * mc.TicksPerSecond;

const scanConfig: AttackScanConfig = {
	maxDistance: 8,
	sphereOffsets: Array.from({ length: 5 }, (_, i) => ({
		x: 0,
		y: 0,
		z: 0.5 + i * 0.75,
	})),
	sphereSize: 1,
};

export const SlashState: SlasherState = {
	name: StateName.Idle,

	onEnter({ s }) {
		if (s.player.getItemCooldown("slasher_slash_alt")) {
			s.player.startItemCooldown("slasher_slash_2", 2);
			s.player.startItemCooldown("slasher_slash_alt", 0);
			s.player.playAnimation("animation.slasher.slasher.player.slash.2");
			mc.system.runTimeout(() => spawnSlashTrail(s, true), 1);
		} else {
			s.player.startItemCooldown("slasher_slash_1", 2);
			s.player.startItemCooldown("slasher_slash_alt", 40);
			s.player.playAnimation("animation.slasher.slasher.player.slash.1");
			mc.system.runTimeout(() => spawnSlashTrail(s), 1);
		}

		s.dimension.playSound("slasher.slasher.slash2", getFaceFrontLocation(s.player), {
			pitch: randomFloat(0.95, 1.05),
			volume: 1.2,
		});

		applyCameraShake(s.player, 0.06, 0.1, "rotational");
	},

	onTick({ s }) {
		if (s.fsm.currentTick === 2) {
			const targets = scanForAttackTargets(s.player, scanConfig);

			if (targets.length > 0) {
				s.dimension.playSound("slasher.slasher.slash_hit", getFaceFrontLocation(s.player), {
					volume: 1.2,
					pitch: randomFloat(1.0, 1.1),
				});

				s.player.startItemCooldown("slasher_slash_hitstop", 2);

				applyCameraShake(s.player, 0.1, 0.18, "rotational");

				attackTargets(s, targets);
			}
		}

		if (s.fsm.currentTick < SLASH_DURATION) return;

		return StateName.Idle;
	},
};

function attackTargets(s: SlasherSession, targets: mc.Entity[]): void {
	if (!s.player.isValid) return;

	let damagedCount = 0;

	for (const target of targets) {
		if (!target.isValid) continue;

		const lastYVel = target.getVelocity().y;

		let damaged = false;

		try {
			const damage = calculateReducedDamage(target, SLASH_DAMAGE);
			damaged = target.applyDamage(damage, {
				cause: mc.EntityDamageCause.override,
				damagingEntity: s.player,
			});

			target.applyKnockback({ x: 0, z: 0 }, 0);
			target.applyImpulse({ x: 0, y: lastYVel, z: 0 });
		} catch {}

		if (damaged) damagedCount++;
	}

	addPendingDamage(s.player, damagedCount * DAMAGE_PER_HIT);

	if (damagedCount >= 1) s.chargeState.gainSegment();
	if (damagedCount >= 2) s.chargeState.gainSegment();
	if (damagedCount >= 1) s.chargeState.registerHit(HitMove.Slash);
}

const slashTrailOffsetLocal: mc.Vector3[] = [{ x: 0, y: -0.15, z: 1.4 }];

const slashTrailOffsetResolved: mc.Vector3[] = [];

function spawnSlashTrail(s: SlasherSession, flip = false) {
	const rot = s.player.getRotation();

	vec3.resolveLocalOffsets(
		slashTrailOffsetResolved,
		s.player.getHeadLocation(),
		rot,
		slashTrailOffsetLocal,
	);

	const trail = s.dimension.spawnEntity("slasher:slash_trail", slashTrailOffsetResolved[0]!);
	trail.setProperty("slasher:flip", flip);
	trail.setProperty("slasher:rot_x", rot.x);
	trail.setProperty("slasher:rot_y", rot.y);
	mc.system.run(() => trail.setProperty("slasher:visible", true));
}
