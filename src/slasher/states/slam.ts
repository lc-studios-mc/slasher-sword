import type { SlasherSession } from "../session";
import type { SlasherState } from "../shared";
import { applyCameraShake, getFaceFrontLocation, isCreativeOrSpectator } from "@/lib/misc";
import { clamp, randomFloat } from "@/lib/number";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";
import { addPendingDamage, DAMAGE_PER_HIT } from "../durability";
import { HitMove, StateName } from "../shared";

export const SlamReadyState: SlasherState = {
	name: StateName.SlamReady,

	onEnter({ s }) {
		s.dimension.playSound("slasher.slasher.slam.ready", getFaceFrontLocation(s.player), {
			volume: 1.5,
			pitch: randomFloat(0.95, 1.05),
		});

		s.player.startItemCooldown("slasher_slam_ready", 2);
		s.player.startItemCooldown("slasher_slam_fall", 2);

		s.player.playAnimation("animation.slasher.slasher.player.slam.ready");

		s.highestSlamHeight = s.player.location.y;

		// unly a use press made during the fall should cancel the slam
		s.stabPending = false;
	},

	onTick({ s }) {
		s.player.startItemCooldown("slasher_slam_fall", 4);

		if (s.fsm.currentTick >= 8 && s.fsm.currentTick % 4 === 0) {
			s.player.playAnimation("animation.slasher.slasher.player.slam.fall");
		}

		if (s.player.location.y > s.highestSlamHeight) {
			s.highestSlamHeight = s.player.location.y;
		}

		const yVel = s.player.getVelocity().y;

		if (yVel > -3) {
			s.player.applyImpulse({ x: 0, y: -0.13, z: 0 });
		}

		const blockBelow = s.dimension.getBlockBelow(s.player.location, {
			maxDistance: clamp(-(yVel * 1.4), 1, 3.5),
			includePassableBlocks: false,
			includeLiquidBlocks: false,
		});

		if (s.player.isOnGround || blockBelow) {
			return StateName.SlamClash;
		}

		if (s.stabPending) return StateName.StabWindup;
	},
};

export const SlamClashState: SlasherState = {
	name: StateName.SlamClash,

	onEnter({ s }) {
		s.player.startItemCooldown("slasher_slam_clash", 2);
		s.player.applyImpulse({ x: 0, y: -0.8, z: 0 });

		s.player.playAnimation("animation.slasher.slasher.player.slam.clash");

		s.slamLocation = s.player.location;
		performClash(s);
	},

	onTick({ s }) {
		if (s.fsm.currentTick >= 10) return StateName.Idle;
	},
};

function performClash(s: SlasherSession) {
	const powerful = s.chargeState.consumeSlot();
	const heightDiff = s.highestSlamHeight - s.slamLocation.y;

	if (powerful) {
		s.dimension.playSound("slasher.slasher.slam.clash.strong", s.slamLocation, {
			volume: 1.5,
			pitch: randomFloat(0.95, 1.05) - Math.min(0.25, heightDiff / 30),
		});

		s.dimension.spawnEntity("slasher:slam_impact", s.slamLocation);

		applyCameraShake(s.player, 0.14, 0.3, "rotational");
	} else {
		s.dimension.playSound("slasher.slasher.thud", s.slamLocation, {
			volume: 1.5,
			pitch: randomFloat(0.95, 1.05),
		});

		s.dimension.playSound("mace.heavy_smash_ground", s.slamLocation, {
			volume: 1.2,
		});

		applyCameraShake(s.player, 0.1, 0.3, "rotational");
	}

	const targets = s.dimension.getEntities({
		location: s.slamLocation,
		maxDistance: powerful ? Math.min(10, 5.2 + heightDiff / 5) : 3.5,
		excludeTypes: [
			"minecraft:item",
			"minecraft:xp_orb",
			"slasher:slash_trail",
			"slasher:slam_impact",
		],
	});

	let damagedCount = 0;

	for (const target of targets) {
		if (target === s.player) continue;

		const isTargetPlayer = target instanceof mc.Player;

		if (isTargetPlayer) {
			if (!mc.world.gameRules.pvp) continue;
			if (isCreativeOrSpectator(target)) continue;
		}

		if (target.hasComponent(mc.EntityComponentTypes.Projectile)) continue;

		const dist = vec3.distance(target.location, s.player.location);
		const isCloseOrGrounded = target.isOnGround || dist < 2.8;

		if (isCloseOrGrounded) {
			try {
				const knockbackVec = vec3.create();
				vec3.subtract(knockbackVec, target.location, s.player.location);
				knockbackVec.y = 0;
				vec3.normalize(knockbackVec, knockbackVec);
				vec3.multiplyScalar(knockbackVec, knockbackVec, 1.1);
				target.applyKnockback(knockbackVec, 0.3);
			} catch {}
		}

		const baseDamage = powerful ? 10 + Math.floor(heightDiff * 1.5) : 5;
		const damage = isCloseOrGrounded ? baseDamage : Math.min(19, baseDamage / 1.5);

		let damaged = false;

		try {
			damaged = target.applyDamage(damage, {
				cause: mc.EntityDamageCause.maceSmash,
				damagingEntity: s.player,
			});

			if (damaged && powerful) {
				target.addEffect("slowness", isTargetPlayer ? 30 : 60, {
					amplifier: isTargetPlayer ? 1 : 2,
				});
			}
		} catch {}

		if (damaged) damagedCount++;
	}

	addPendingDamage(s.player, damagedCount * DAMAGE_PER_HIT);

	if (damagedCount > 0) s.chargeState.registerHit(HitMove.Slam);
}
