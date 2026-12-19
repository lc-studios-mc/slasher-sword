import { calculateReducedDamage } from "@/lib/damage";
import { getFaceFrontLocation, isCreativeOrSpectator } from "@/lib/misc";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";
import { addPendingDamage, DAMAGE_PER_HIT } from "./durability";

const BEAM_TYPE_ID = "slasher:uppercut_beam";
const BEAM_DAMAGE = 10;
const BEAM_SPEED = 3.6;
const BEAM_LIFETIME = 2 * mc.TicksPerSecond;
/** Initial roll of the crescent in degrees, before it starts spinning. 0 is flat, -90 is fully upright. */
const BEAM_ROLL = -78;

const BEAM_OFFSETS: readonly mc.Vector3[] = [
	{ x: 0, y: 0, z: 0 },
	{ x: 0.2, y: 0.5, z: 0 },
	{ x: -0.5, y: 0.2, z: 0 },
	{ x: -0.2, y: -0.5, z: 0 },
	{ x: 0.5, y: -0.2, z: 0 },
];

type BeamInfo = {
	shooter: mc.Player;
	mainId: string;
	projectilesById: Map<string, mc.Entity>;
	/** Shared by all projectiles, so that each target is only damaged once per beam. */
	hitEntityIds: Set<string>;
};

const beamsByProjectileId = new Map<string, BeamInfo>();

export function shootUppercutBeam(shooter: mc.Player): void {
	const rot = shooter.getRotation();
	const origin = getFaceFrontLocation(shooter, 0.6);
	const locations = vec3.resolveLocalOffsets([] as mc.Vector3[], origin, rot, BEAM_OFFSETS);
	const projectiles = locations.map((loc) => shooter.dimension.spawnEntity(BEAM_TYPE_ID, loc));
	const main = projectiles[0]!;

	const info: BeamInfo = {
		shooter,
		mainId: main.id,
		projectilesById: new Map(projectiles.map((projectile) => [projectile.id, projectile])),
		hitEntityIds: new Set(),
	};

	main.setProperty("slasher:rot_x", rot.x);
	main.setProperty("slasher:rot_y", rot.y);
	main.setProperty("slasher:rot_z", BEAM_ROLL);

	const velocity = vec3.create();
	vec3.setLength(velocity, shooter.getViewDirection(), BEAM_SPEED);

	for (const projectile of projectiles) {
		beamsByProjectileId.set(projectile.id, info);

		const component = projectile.getComponent(mc.EntityComponentTypes.Projectile)!;
		component.owner = shooter;
		component.shoot(velocity);
	}

	mc.system.run(() => {
		if (main.isValid) main.setProperty("slasher:visible", true);
	});

	mc.system.runTimeout(() => {
		for (const [id, projectile] of info.projectilesById) {
			// Got stuck right after being shot
			if (projectile.isValid && vec3.length(projectile.getVelocity()) <= 0.1) {
				stopProjectile(info, id, "slasher:uppercut_beam_vanish");
			}
		}
	}, 2);

	mc.system.runTimeout(() => {
		removeBeam(info, "slasher:uppercut_beam_vanish");
	}, BEAM_LIFETIME);
}

/** Ends the whole beam if the projectile is the main one, otherwise silently removes just that projectile. */
function stopProjectile(info: BeamInfo, projectileId: string, particleId: string): void {
	if (projectileId === info.mainId) removeBeam(info, particleId);
	else removeProjectile(info, projectileId);
}

function removeBeam(info: BeamInfo, particleId: string): void {
	const main = info.projectilesById.get(info.mainId);

	if (main?.isValid) {
		try {
			main.dimension.spawnParticle(particleId, main.location);
		} catch {
			// Location may be unloaded
		}
	}

	for (const id of info.projectilesById.keys()) removeProjectile(info, id);
}

function removeProjectile(info: BeamInfo, projectileId: string): void {
	const projectile = info.projectilesById.get(projectileId);

	beamsByProjectileId.delete(projectileId);
	info.projectilesById.delete(projectileId);

	if (projectile?.isValid) projectile.remove();
}

function canHitEntity(shooter: mc.Player, target: mc.Entity): boolean {
	if (target === shooter) return false;
	if (target.hasComponent(mc.EntityComponentTypes.Projectile)) return false;

	if (target instanceof mc.Player) {
		if (!mc.world.gameRules.pvp) return false;
		if (isCreativeOrSpectator(target)) return false;
	}

	return true;
}

mc.world.afterEvents.projectileHitBlock.subscribe((ev) => {
	if (!ev.projectile.isValid) return;

	const info = beamsByProjectileId.get(ev.projectile.id);
	if (info) stopProjectile(info, ev.projectile.id, "slasher:uppercut_beam_burst");
});

mc.world.afterEvents.projectileHitEntity.subscribe((ev) => {
	if (!ev.projectile.isValid) return;

	const info = beamsByProjectileId.get(ev.projectile.id);
	// The shooter may have left while the beam was in flight
	if (!info || !info.shooter.isValid) return;

	const target = ev.getEntityHit().entity;
	if (!target?.isValid) return;
	if (info.hitEntityIds.has(target.id)) return;
	if (!canHitEntity(info.shooter, target)) return;

	let damaged = false;

	try {
		damaged = target.applyDamage(calculateReducedDamage(target, BEAM_DAMAGE), {
			cause: mc.EntityDamageCause.override,
			damagingEntity: info.shooter,
		});
	} catch {}

	if (!damaged) return;

	info.hitEntityIds.add(target.id);
	addPendingDamage(info.shooter, DAMAGE_PER_HIT);
	info.shooter.playSound("slasher.slasher.hitmarker");
	ev.dimension.spawnParticle("slasher:uppercut_beam_burst", ev.location);
});
