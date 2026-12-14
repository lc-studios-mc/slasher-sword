import { calculateReducedDamage } from "@/lib/damage";
import { getFaceFrontLocation, isCreativeOrSpectator } from "@/lib/misc";
import * as vec3 from "@/lib/vec3";
import * as mc from "@minecraft/server";

const BEAM_TYPE_ID = "slasher:uppercut_beam";
const BEAM_DAMAGE = 10;
const BEAM_SPEED = 3.6;
const BEAM_LIFETIME = 2 * mc.TicksPerSecond;
/** Initial roll of the crescent in degrees, before it starts spinning. 0 is flat, -90 is fully upright. */
const BEAM_ROLL = -78;

type BeamInfo = {
	shooter: mc.Player;
	hitEntityIds: Set<string>;
};

const beamsById = new Map<string, BeamInfo>();

export function shootUppercutBeam(shooter: mc.Player): void {
	const rot = shooter.getRotation();
	const beam = shooter.dimension.spawnEntity(BEAM_TYPE_ID, getFaceFrontLocation(shooter, 0.6));
	const beamId = beam.id;

	beamsById.set(beamId, { shooter, hitEntityIds: new Set() });

	beam.setProperty("slasher:rot_x", rot.x);
	beam.setProperty("slasher:rot_y", rot.y);
	beam.setProperty("slasher:rot_z", BEAM_ROLL);

	const velocity = vec3.create();
	vec3.setLength(velocity, shooter.getViewDirection(), BEAM_SPEED);

	const projectile = beam.getComponent(mc.EntityComponentTypes.Projectile)!;
	projectile.owner = shooter;
	projectile.shoot(velocity);

	mc.system.run(() => {
		if (beam.isValid) beam.setProperty("slasher:visible", true);
	});

	mc.system.runTimeout(() => {
		if (!beam.isValid) return;

		// Got stuck right after being shot
		if (vec3.length(beam.getVelocity()) <= 0.1) {
			removeBeam(beam, "slasher:uppercut_beam_vanish");
		}
	}, 2);

	mc.system.runTimeout(() => {
		beamsById.delete(beamId);
		removeBeam(beam, "slasher:uppercut_beam_vanish");
	}, BEAM_LIFETIME);
}

function removeBeam(beam: mc.Entity, particleId: string): void {
	if (!beam.isValid) return;

	try {
		beam.dimension.spawnParticle(particleId, beam.location);
	} catch {
		// Location may be unloaded
	}

	beam.remove();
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
	if (!ev.projectile.isValid || !beamsById.has(ev.projectile.id)) return;

	beamsById.delete(ev.projectile.id);
	removeBeam(ev.projectile, "slasher:uppercut_beam_burst");
});

mc.world.afterEvents.projectileHitEntity.subscribe((ev) => {
	if (!ev.projectile.isValid) return;

	const info = beamsById.get(ev.projectile.id);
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
	info.shooter.playSound("slasher.slasher.hitmarker");
	ev.dimension.spawnParticle("slasher:uppercut_beam_burst", ev.location);
});
