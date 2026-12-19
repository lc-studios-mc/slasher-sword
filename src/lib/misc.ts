import * as mc from "@minecraft/server";
import { clamp } from "./number";
import * as vec3 from "./vec3";

const viewDir = vec3.create();
const faceFrontLoc = vec3.create();

export function getFaceFrontLocation(entity: mc.Entity, scale = 0.2): mc.Vector3 {
	vec3.copy(viewDir, entity.getViewDirection());
	vec3.multiplyScalar(viewDir, viewDir, scale);
	return vec3.add(faceFrontLoc, entity.getHeadLocation(), viewDir);
}

export function applyCameraShake(
	player: mc.Player,
	intensity: number,
	seconds: number,
	type: "positional" | "rotational",
): void {
	player.runCommand(`camerashake add @s ${intensity} ${seconds} ${type}`);
}

export function stopCameraShake(player: mc.Player) {
	player.runCommand(`camerashake stop @s`);
}

export function isCreativeOrSpectator(player: mc.Player): boolean {
	const gameMode = player.getGameMode();
	return gameMode === mc.GameMode.Creative || gameMode === mc.GameMode.Spectator;
}

export function sphereIntersectsAABB(center: mc.Vector3, radius: number, aabb: mc.AABB): boolean {
	const { center: c, extent: e } = aabb;
	const dx = center.x - clamp(center.x, c.x - e.x, c.x + e.x);
	const dy = center.y - clamp(center.y, c.y - e.y, c.y + e.y);
	const dz = center.z - clamp(center.z, c.z - e.z, c.z + e.z);

	return dx * dx + dy * dy + dz * dz <= radius * radius;
}

export function getClosestPointOnAABB(location: mc.Vector3, aabb: mc.AABB): mc.Vector3 {
	const { center: c, extent: e } = aabb;
	return {
		x: clamp(location.x, c.x - e.x, c.x + e.x),
		y: clamp(location.y, c.y - e.y, c.y + e.y),
		z: clamp(location.z, c.z - e.z, c.z + e.z),
	};
}

const toTarget = vec3.create();

export function getLookAtRotation(from: mc.Vector3, to: mc.Vector3): mc.Vector2 | undefined {
	vec3.subtract(toTarget, to, from);
	const horizontal = Math.hypot(toTarget.x, toTarget.z);
	if (horizontal === 0 && toTarget.y === 0) return undefined;

	const RAD_TO_DEG = 180 / Math.PI;
	return {
		x: -Math.atan2(toTarget.y, horizontal) * RAD_TO_DEG, // pitch: positive looks down
		y: Math.atan2(-toTarget.x, toTarget.z) * RAD_TO_DEG, // yaw: 0 faces +Z, positive turns towards -X
	};
}

export function getRotationToAABB(from: mc.Vector3, aabb: mc.AABB): mc.Vector2 | undefined {
	return getLookAtRotation(from, getClosestPointOnAABB(from, aabb));
}
