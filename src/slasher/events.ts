import * as mc from "@minecraft/server";

// handle fall damage during slam
mc.world.beforeEvents.entityHurt.subscribe(
	(ev) => {
		if (!(ev.hurtEntity instanceof mc.Player)) return;
		if (ev.damageSource.cause !== mc.EntityDamageCause.fall) return;
		if (!ev.hurtEntity.getItemCooldown("slasher_slam_fall")) return;

		ev.cancel = true;
		mc.system.run(() => ev.hurtEntity.applyImpulse({ x: 0, y: -0.5, z: 0 }));
	},
	{ entityFilter: { type: "minecraft:player" } },
);

// handle incoming damage during stab power lunge
mc.world.beforeEvents.entityHurt.subscribe(
	(ev) => {
		if (!(ev.hurtEntity instanceof mc.Player)) return;
		if (!ev.hurtEntity.getItemCooldown("slasher_stab_power_lunge")) return;

		if (ev.damageSource.cause === mc.EntityDamageCause.fall) {
			ev.cancel = true;
			return;
		}

		const attacker = ev.damageSource.damagingEntity;
		if (!attacker) return;
		if (attacker instanceof mc.Player) return; // take player attack for fairness

		ev.cancel = true;
	},
	{ entityFilter: { type: "minecraft:player" } },
);

// cancel incoming damage during saw
mc.world.beforeEvents.entityHurt.subscribe(
	(ev) => {
		if (!(ev.hurtEntity instanceof mc.Player)) return;
		if (!ev.hurtEntity.getItemCooldown("slasher_saw_damage")) return;

		ev.cancel = true;
	},
	{ entityFilter: { type: "minecraft:player" } },
);

// cancel vanilla attack damage of slasher
mc.world.beforeEvents.entityHurt.subscribe((ev) => {
	if (ev.damageSource.cause !== mc.EntityDamageCause.entityAttack) return;

	const attacker = ev.damageSource.damagingEntity;
	if (!attacker || !(attacker instanceof mc.Player)) return;

	const attackerItem = attacker
		?.getComponent(mc.EntityComponentTypes.Equippable)
		?.getEquipment(mc.EquipmentSlot.Mainhand);

	if (attackerItem?.typeId === "slasher:slasher") {
		ev.cancel = true;
	}
});
