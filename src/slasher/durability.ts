import * as mc from "@minecraft/server";
import { SLASHER_TYPE_ID } from "./shared";

/**
 * Durability loss is deferred: writing the item stack back interrupts the player's item use,
 * so damage builds up as a debt on the player and is written to the held slasher when it's safe.
 * The debt lives on the player (not the item or session) so switching, dropping or moving the
 * item can't dodge it.
 */
const PENDING_PROP = "slasher:pending_durability_damage";

export const DAMAGE_PER_HIT = 1;
export const SAW_DAMAGE_PER_TICK = 1;
/** Idle ticks (not using the item) before pending damage is written to the item. */
export const FLUSH_IDLE_TICKS = 3;

export function getPendingDamage(player: mc.Player): number {
	const value = player.getDynamicProperty(PENDING_PROP);
	return typeof value === "number" ? value : 0;
}

export function addPendingDamage(player: mc.Player, amount: number): void {
	if (amount <= 0 || !player.isValid) return;
	if (player.getGameMode() === mc.GameMode.Creative) return;
	player.setDynamicProperty(PENDING_PROP, getPendingDamage(player) + amount);
}

function readSlotDurability(player: mc.Player, slotIndex: number) {
	const container = player.getComponent(mc.EntityComponentTypes.Inventory)?.container;
	if (!container) return;

	const item = container.getItem(slotIndex);
	if (item?.typeId !== SLASHER_TYPE_ID) return;

	const durability = item.getComponent(mc.ItemComponentTypes.Durability);
	if (!durability) return;

	return { container, item, durability };
}

/** True if the slasher in the slot has no durability left, counting pending damage. */
export function isBroken(player: mc.Player, slotIndex: number): boolean {
	const slot = readSlotDurability(player, slotIndex);
	if (!slot) return false;

	return slot.durability.damage + getPendingDamage(player) >= slot.durability.maxDurability;
}

/**
 * Writes the player's pending damage to the slasher in the given slot.
 * Interrupts item use, so only call this when the player isn't using the item.
 * @returns Whether the debt was settled. On failure it stays on the player.
 */
export function flushPendingDamage(player: mc.Player, slotIndex: number): boolean {
	try {
		const pending = getPendingDamage(player);
		if (pending <= 0) return true;

		const slot = readSlotDurability(player, slotIndex);
		if (!slot) return false;

		const { container, item, durability } = slot;
		durability.damage = Math.min(durability.maxDurability, durability.damage + pending);
		container.setItem(slotIndex, item);

		player.setDynamicProperty(PENDING_PROP, undefined);
		return true;
	} catch {
		return false;
	}
}
